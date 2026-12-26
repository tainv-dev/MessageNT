//! What the app costs right now: itself and all browser processes under it.

use serde::Serialize;
use std::{collections::HashMap, mem::size_of, time::Instant};
use tauri::{AppHandle, Emitter, Manager};
use windows::{
    core::{w, Owned, Result},
    Win32::{
        Foundation::{ERROR_SUCCESS, FILETIME},
        System::{
            Diagnostics::ToolHelp::{
                CreateToolhelp32Snapshot, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
            },
            Performance::{
                PdhAddEnglishCounterW, PdhCollectQueryData, PdhGetFormattedCounterArrayW, PdhOpenQueryW,
                PDH_FMT_COUNTERVALUE_ITEM_W, PDH_FMT_DOUBLE, PDH_HCOUNTER, PDH_HQUERY,
            },
            ProcessStatus::{K32GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS_EX2},
            Threading::{GetProcessTimes, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION},
        },
    },
};

#[derive(Clone, Serialize)]
struct Usage {
    /// Bytes, the same number as in Task Manager.
    ram: usize,
    /// Percent of the whole processor.
    cpu: f64,
    /// Percent of the busiest part of the graphics card; `None` if Windows does not count it.
    gpu: Option<f64>,
}

struct Process {
    started: u64,
    /// In units of 100 ns, over all cores.
    cpu: u64,
    ram: usize,
}

/// Tells the UI every two seconds, but only while somebody can see it.
pub fn watch(app: AppHandle) {
    std::thread::spawn(move || {
        let gpu = Gpu::open();
        let cores = std::thread::available_parallelism().map_or(1, usize::from) as f64;
        let mut before: Option<(Instant, HashMap<u32, Process>)> = None;
        loop {
            std::thread::sleep(std::time::Duration::from_secs(2));
            let seen = app.get_window("main").is_some_and(|w| {
                w.is_visible().unwrap_or(false) && !w.is_minimized().unwrap_or(false)
            });
            let Some(now) = seen.then(processes).and_then(Result::ok) else {
                before = None;
                continue;
            };
            let time = Instant::now();
            let gpu = gpu.as_ref().and_then(|g| g.used(&now));
            if let Some((then, old)) = before {
                let spent = |(id, p): (&u32, &Process)| p.cpu.saturating_sub(old.get(id).map_or(p.cpu, |o| o.cpu));
                let cpu = now.iter().map(spent).sum::<u64>() as f64 / 1e7;
                let usage = Usage {
                    ram: now.values().map(|p| p.ram).sum(),
                    cpu: 100.0 * cpu / time.duration_since(then).as_secs_f64() / cores,
                    gpu,
                };
                let _ = app.emit_to("ui", "usage", usage);
            }
            before = Some((time, now));
        }
    });
}

/// This process and everything it started, directly or not.
fn processes() -> Result<HashMap<u32, Process>> {
    let mut all = Vec::new();
    unsafe {
        let snapshot = Owned::new(CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0)?);
        let mut entry = PROCESSENTRY32W { dwSize: size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
        while Process32NextW(*snapshot, &mut entry).is_ok() {
            all.push((entry.th32ProcessID, entry.th32ParentProcessID));
        }
    }
    let own = std::process::id();
    let mut found = HashMap::from([(own, process(own)?)]);
    let mut parents = vec![own];
    while let Some(parent) = parents.pop() {
        for &(id, _) in all.iter().filter(|(_, p)| *p == parent) {
            // Windows reuses ids: an older process is the child of somebody long gone.
            let Some(p) = process(id).ok().filter(|p| p.started >= found[&parent].started) else {
                continue;
            };
            if found.insert(id, p).is_none() {
                parents.push(id);
            }
        }
    }
    Ok(found)
}

fn process(id: u32) -> Result<Process> {
    let number = |t: FILETIME| u64::from(t.dwHighDateTime) << 32 | u64::from(t.dwLowDateTime);
    unsafe {
        let handle = Owned::new(OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, id)?);
        let [mut started, mut ended, mut kernel, mut user] = [FILETIME::default(); 4];
        GetProcessTimes(*handle, &mut started, &mut ended, &mut kernel, &mut user)?;
        let mut memory = PROCESS_MEMORY_COUNTERS_EX2::default();
        let size = size_of::<PROCESS_MEMORY_COUNTERS_EX2>() as u32;
        K32GetProcessMemoryInfo(*handle, (&raw mut memory).cast(), size).ok()?;
        Ok(Process {
            started: number(started),
            cpu: number(kernel) + number(user),
            ram: memory.PrivateWorkingSetSize,
        })
    }
}

struct Gpu {
    query: PDH_HQUERY,
    counter: PDH_HCOUNTER,
}

impl Gpu {
    fn open() -> Option<Self> {
        let (mut query, mut counter) = Default::default();
        let path = w!("\\GPU Engine(*)\\Utilization Percentage");
        unsafe {
            (PdhOpenQueryW(None, 0, &mut query) == ERROR_SUCCESS.0
                && PdhAddEnglishCounterW(query, path, 0, &mut counter) == ERROR_SUCCESS.0)
                .then_some(Self { query, counter })
        }
    }

    fn used(&self, ours: &HashMap<u32, Process>) -> Option<f64> {
        unsafe {
            if PdhCollectQueryData(self.query) != ERROR_SUCCESS.0 {
                return None;
            }
            let (mut bytes, mut count) = (0, 0);
            PdhGetFormattedCounterArrayW(self.counter, PDH_FMT_DOUBLE, &mut bytes, &mut count, None);
            // The names lie behind the items in the same buffer.
            let size = size_of::<PDH_FMT_COUNTERVALUE_ITEM_W>();
            let mut buffer = vec![PDH_FMT_COUNTERVALUE_ITEM_W::default(); (bytes as usize).div_ceil(size)];
            let items = Some(buffer.as_mut_ptr());
            if PdhGetFormattedCounterArrayW(self.counter, PDH_FMT_DOUBLE, &mut bytes, &mut count, items) != ERROR_SUCCESS.0 {
                return None;
            }
            let engines = buffer[..count as usize]
                .iter()
                .filter_map(|item| Some((item.szName.to_string().ok()?, item.FmtValue.Anonymous.doubleValue)));
            Some(busiest(engines, |id| ours.contains_key(&id)))
        }
    }
}

/// Names look like "pid_123_luid_0x0_0x1_phys_0_eng_3_engtype_3D". The parts of a card work side
/// by side, so like Task Manager this takes the busiest one instead of the sum.
fn busiest(engines: impl Iterator<Item = (String, f64)>, ours: impl Fn(u32) -> bool) -> f64 {
    let mut sums = HashMap::<String, f64>::new();
    for (name, used) in engines {
        let Some((id, engine)) = name.strip_prefix("pid_").and_then(|n| n.split_once('_')) else {
            continue;
        };
        if id.parse().is_ok_and(&ours) {
            *sums.entry(engine.into()).or_default() += used;
        }
    }
    sums.into_values().fold(0.0, f64::max).min(100.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gpu_use_is_that_of_our_busiest_engine() {
        let engines = [
            ("pid_7_luid_0_phys_0_eng_0_engtype_3D", 5.0),
            ("pid_8_luid_0_phys_0_eng_0_engtype_3D", 4.0),
            ("pid_8_luid_0_phys_0_eng_1_engtype_VideoDecode", 6.0),
            ("pid_9_luid_0_phys_0_eng_0_engtype_3D", 80.0),
        ];
        let engines = engines.map(|(name, used)| (name.to_string(), used));
        assert_eq!(busiest(engines.into_iter(), |id| id != 9), 9.0);
    }

    #[test]
    fn finds_itself_and_its_children() {
        let mut child = std::process::Command::new("ping").args(["-n", "3", "127.0.0.1"]).stdout(std::process::Stdio::null()).spawn().unwrap();
        let found = processes().unwrap();
        child.kill().unwrap();
        assert!(found[&std::process::id()].ram > 0);
        assert!(found.contains_key(&child.id()));
    }
}
