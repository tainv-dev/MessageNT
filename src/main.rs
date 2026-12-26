#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod native;
mod usage;

use serde::{Deserialize, Serialize};
use std::{collections::HashMap, fs, path::PathBuf, sync::Mutex, time::{Duration, SystemTime, UNIX_EPOCH}};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    webview::{NewWindowResponse, PermissionKind, PermissionResponse, WebviewBuilder},
    window::WindowBuilder,
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Rect, State, Theme, Url, WebviewUrl,
    Window, WindowEvent,
};

// Must match the sizes in ui/style.css.
const SIDEBAR: f64 = 256.0;
/// The left column folded down to the pictures.
const SLIM: f64 = 80.0;
const TOPBAR: f64 = 44.0;
/// Around the pages, and between the two of a split view.
const GAP: f64 = 10.0;
/// The narrowest side of a split view.
const MIN_PANE: f64 = 270.0;
const RADIUS: f64 = 12.0;
/// The corners of our dialog.
const HOLE_RADIUS: f64 = 20.0;
/// How often `keep_time` looks at the pages. Fast in a test build, so a test need not wait.
const TICK: Duration = Duration::from_secs(if cfg!(debug_assertions) { 2 } else { 60 });
/// Ticks out of sight after which a website is paused.
const SLEEP_AFTER: u32 = 15;
/// Ticks out of sight after which a page gives memory back. Late: Windows then takes nearly all of it, and the page
/// is slow when it is opened again.
const LOW_AFTER: u32 = 30;
/// The old chat page stays on the screen this long, until the new one is drawn. Else the empty window flashes in between.
/// shortcut: a fixed time, wait for the page itself if a slow PC still flashes.
const SETTLE: Duration = Duration::from_millis(40);

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Service {
    Zalo,
    Telegram,
    Facebook,
    /// Any website; its address is in the account.
    Web,
}

#[derive(Clone, Serialize, Deserialize)]
struct Account {
    /// 32 hex digits: the webview label and the name of its browser profile.
    id: String,
    service: Service,
    name: String,
    /// One of the names in `colors` in ui/main.js.
    #[serde(default)]
    color: Option<String>,
    /// A 64x64 picture as a data URL, or one of the names in `glyphs` in ui/main.js.
    #[serde(default)]
    avatar: Option<String>,
    /// Off: no page is open, so it uses no memory and gets no messages. The login stays.
    #[serde(default = "on")]
    on: bool,
    /// The address of a website, checked by `web_url`.
    #[serde(default)]
    url: Option<String>,
    /// The website's own icon as a data URL.
    #[serde(default)]
    icon: Option<String>,
    /// Opens when it is first looked at, and is paused after `SLEEP_AFTER` out of sight.
    #[serde(default)]
    sleeps: bool,
    /// Shows no notifications of its own and is not heard while out of sight.
    #[serde(default)]
    mute: bool,
}

impl Account {
    fn url(&self) -> &str {
        match self.service {
            Service::Zalo => "https://chat.zalo.me/",
            Service::Telegram => "https://web.telegram.org/a/",
            Service::Facebook => "https://www.facebook.com/messages/",
            Service::Web => self.url.as_deref().unwrap_or_default(),
        }
    }

    /// Whether a page of this host belongs to the account's app or website.
    fn owns(&self, host: &str) -> bool {
        let within = |domain: &str| host == domain || host.ends_with(&format!(".{domain}"));
        match self.service {
            Service::Zalo => within("zalo.me"),
            Service::Telegram => within("telegram.org"),
            Service::Facebook => within("facebook.com") || within("messenger.com"),
            Service::Web => Url::parse(self.url())
                .is_ok_and(|url| url.host_str().is_some_and(|h| within(h.trim_start_matches("www.")))),
        }
    }
}

/// A page of our own that takes the place of the chats.
#[derive(Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Page {
    Home,
    Accounts,
}

/// Where the weather is shown for.
#[derive(Clone, Serialize, Deserialize)]
struct City {
    name: String,
    latitude: f64,
    longitude: f64,
}

#[derive(Clone, Serialize, Deserialize)]
struct Task {
    id: String,
    text: String,
    done: bool,
    /// When to remind, in local time like "2026-12-31T09:00". Worked out and watched by ui/remind.js.
    #[serde(default)]
    at: Option<String>,
    /// Reminds again on this lunar day.
    #[serde(default)]
    lunar: Option<LunarDay>,
    /// The reminder for `at` was shown.
    #[serde(default)]
    rung: bool,
}

#[derive(Clone, Serialize, Deserialize)]
struct LunarDay {
    day: u8,
    /// `None`: every month.
    month: Option<u8>,
}

/// The daily hours without notifications, in minutes since midnight.
#[derive(Clone, Copy, Serialize, Deserialize)]
struct Quiet {
    from: u16,
    to: u16,
}

impl Quiet {
    fn covers(self, minute: u16) -> bool {
        if self.from <= self.to {
            (self.from..self.to).contains(&minute)
        } else {
            minute >= self.from || minute < self.to
        }
    }
}

/// A notification of an account. Never written to disk: it holds what people wrote.
#[derive(Clone, Serialize)]
struct News {
    key: u32,
    /// The account.
    id: String,
    title: String,
    body: String,
    /// Milliseconds since 1970.
    at: u64,
    /// How many came from the same chat; only the newest is kept.
    count: u32,
}

/// Puts the newest first.
fn add_news(all: &mut Vec<News>, mut new: News) {
    if let Some(i) = all.iter().position(|n| n.id == new.id && n.title == new.title) {
        new.count += all.remove(i).count;
    }
    all.insert(0, new);
    all.truncate(30);
}

fn on() -> bool {
    true
}

#[derive(Clone, Default, Serialize, Deserialize)]
struct Data {
    accounts: Vec<Account>,
    active: Option<String>,
    /// The account kept open on the right in split view.
    #[serde(default)]
    split: Option<String>,
    /// How much of the width the left side gets; half if never changed.
    #[serde(default)]
    ratio: Option<f64>,
    /// The left column is folded.
    #[serde(default)]
    slim: bool,
    /// The account that was open before `active`.
    #[serde(skip)]
    previous: Option<String>,
    /// Only missing in files saved before this setting existed.
    #[serde(default)]
    theme: Option<Theme>,
    /// The name of the background pictures, from `scenes` in ui/main.js.
    #[serde(default)]
    scene: Option<String>,
    #[serde(default)]
    city: Option<City>,
    #[serde(default)]
    tasks: Vec<Task>,
    #[serde(default)]
    quiet: Option<Quiet>,
    /// The folder for downloads. Only missing before the first start and if Windows has no Downloads folder.
    #[serde(default)]
    downloads: Option<String>,
    #[serde(skip_deserializing)]
    unread: HashMap<String, u32>,
    /// The chat pages would cover this, so they are hidden meanwhile.
    #[serde(skip_deserializing)]
    page: Option<Page>,
    /// Where our own dialog is, as x, y, width and height in the window. The chat pages leave it free.
    #[serde(skip)]
    hole: Option<[f64; 4]>,
}

impl Data {
    fn quiet_now(&self) -> bool {
        self.quiet.is_some_and(|q| q.covers(native::minute_of_day()))
    }

    /// Whether the account may not disturb now.
    fn silent(&self, id: &str) -> bool {
        self.quiet_now() || self.accounts.iter().any(|a| a.id == id && a.mute)
    }

    fn has(&self, id: &str) -> bool {
        self.accounts.iter().any(|a| a.id == id)
    }

    fn open(&mut self, id: Option<String>) {
        if id != self.active {
            self.previous = std::mem::replace(&mut self.active, id);
        }
    }

    /// Keeps an account open on the right. The left side needs another one: the account
    /// opened before this one, or else the first that is left.
    fn pin(&mut self, id: &str) {
        if !self.has(id) {
            return;
        }
        if self.active.as_deref() == Some(id) {
            let previous = self.previous.take().filter(|p| p != id && self.has(p));
            let first = || self.accounts.iter().map(|a| &a.id).find(|a| *a != id).cloned();
            self.active = previous.or_else(first);
        }
        self.split = Some(id.into());
        self.slim = true; // two pages need the room
    }

    fn move_to(&mut self, id: &str, place: usize) {
        if let Some(i) = self.accounts.iter().position(|a| a.id == id) {
            let account = self.accounts.remove(i);
            self.accounts.insert(place.min(self.accounts.len()), account);
        }
    }

    /// If the removed account was open, its nearest neighbour in the same app opens.
    fn remove(&mut self, id: &str) {
        let Some(i) = self.accounts.iter().position(|a| a.id == id) else {
            return;
        };
        let gone = self.accounts.remove(i);
        self.unread.remove(id);
        if self.split.as_deref() == Some(id) {
            self.split = None;
        }
        if self.active.as_deref() == Some(id) {
            let (before, after) = self.accounts.split_at(i);
            self.active = before
                .iter()
                .rev()
                .chain(after)
                .find(|a| a.service == gone.service && self.split.as_ref() != Some(&a.id))
                .map(|a| a.id.clone());
        }
    }
}

struct Store {
    file: PathBuf,
    data: Mutex<Data>,
    news: Mutex<Vec<News>>,
}

impl Store {
    /// Changes the data, tells the UI, then writes it to disk.
    fn update(&self, app: &AppHandle, change: impl FnOnce(&mut Data)) -> Result<()> {
        let mut data = self.data.lock().unwrap();
        change(&mut data);
        // The UI first: it must not wait for the disk.
        let told = app.emit_to("ui", "state", &*data);
        let tmp = self.file.with_extension("tmp");
        fs::write(&tmp, serde_json::to_vec_pretty(&*data)?)?;
        fs::rename(&tmp, &self.file)?;
        Ok(told?)
    }

    fn change_news(&self, app: &AppHandle, change: impl FnOnce(&mut Vec<News>)) {
        let mut news = self.news.lock().unwrap();
        change(&mut news);
        let _ = app.emit_to("ui", "news", &*news);
    }
}

fn profile(id: &str) -> Result<[u8; 16]> {
    if id.len() != 32 {
        return Err("bad account id".into());
    }
    Ok(u128::from_str_radix(id, 16)?.to_be_bytes())
}

/// The address the user typed, with https:// added if there is none.
fn web_url(text: &str) -> Result<String> {
    let text = text.trim();
    let start = text.to_ascii_lowercase();
    let full = if start.starts_with("https://") || start.starts_with("http://") {
        text.into()
    } else {
        format!("https://{text}")
    };
    let url = Url::parse(&full).ok();
    let url = url.filter(|u| u.host_str().is_some_and(|h| h == "localhost" || h.contains('.')));
    Ok(url.ok_or("Địa chỉ không đúng. Ví dụ: trello.com")?.into())
}

/// Unread count from titles like "(3) Messenger" or "Zalo (3)". Other websites put years and
/// the like in brackets, so there only a number at the very start counts.
fn unread(service: Service, title: &str) -> u32 {
    if service == Service::Web && !title.starts_with('(') {
        return 0;
    }
    title
        .split('(')
        .skip(1)
        .filter_map(|part| part.split(')').next())
        .find_map(|n| n.trim_end_matches('+').parse().ok())
        .unwrap_or(0)
}

#[derive(Debug, PartialEq)]
enum Popup {
    InApp,
    Browser,
    Block,
}

/// Calls and login popups stay in the app; links people send open in the real browser.
/// `sized`: the page asked for a window of a certain size. Websites do so for "Log in with ...".
fn popup(account: &Account, url: &Url, sized: bool) -> Popup {
    if url.as_str() == "about:blank" {
        return Popup::InApp;
    }
    if !matches!(url.scheme(), "http" | "https") {
        return Popup::Block;
    }
    let host = url.host_str().unwrap_or_default();
    // Facebook wraps outside links in this redirect host.
    let redirect = matches!(host, "l.facebook.com" | "lm.facebook.com");
    let login = sized && account.service == Service::Web;
    if (account.owns(host) || login) && !redirect {
        Popup::InApp
    } else {
        Popup::Browser
    }
}

fn open_account(window: &Window, account: &Account) -> Result<()> {
    let service = account.service;
    let id = account.id.clone();
    let opener = account.clone();
    let builder = WebviewBuilder::new(&account.id, WebviewUrl::External(account.url().parse()?))
        .profile_identifier(profile(&account.id)?)
        .on_permission_request(move |_, kind| match kind {
            PermissionKind::Notifications if service != Service::Web => PermissionResponse::Allow,
            _ => PermissionResponse::Default,
        })
        .on_new_window(move |url, features| match popup(&opener, &url, features.size().is_some()) {
            Popup::InApp => NewWindowResponse::Allow,
            Popup::Browser => {
                native::open_in_browser(&url);
                NewWindowResponse::Deny
            }
            Popup::Block => NewWindowResponse::Deny,
        })
        .on_document_title_changed(move |webview, title| {
            let app = webview.app_handle();
            let store = app.state::<Store>();
            let mut data = store.data.lock().unwrap();
            let count = unread(service, &title);
            if data.unread.insert(id.clone(), count) != Some(count) {
                #[cfg(debug_assertions)]
                eprintln!("[unread] {service:?} {} -> {count}", &id[..4]);
                let _ = app.emit_to("ui", "state", &*data);
            }
        });
    // Created off screen, so a hidden account does not flash over the visible one.
    let webview = window.add_child(
        builder,
        LogicalPosition::new(-20000.0, 0.0),
        LogicalSize::new(1000.0, 700.0),
    )?;
    let app = window.app_handle().clone();
    let downloads = app.state::<Store>().data.lock().unwrap().downloads.clone();
    let account = account.clone();
    webview.with_webview(move |w| {
        if let Err(e) = native::trim_context_menu(&w.controller(), service == Service::Web) {
            eprintln!("cannot change the right-click menu: {e}");
        }
        if let Err(e) = native::hook_tasks(&w.controller(), app.clone()) {
            eprintln!("cannot add messages to the to-do list: {e}");
        }
        if let Some(Err(e)) = downloads.map(|folder| native::set_download_folder(&w.controller(), &folder)) {
            eprintln!("cannot change the download folder: {e}");
        }
        if service == Service::Web {
            if let Err(e) = native::watch_icon(&w.controller(), app.clone(), account.clone()) {
                eprintln!("no website icon: {e}");
            }
        }
        if let Err(e) = native::hook_notifications(&w.controller(), app, account) {
            eprintln!("notifications unavailable: {e}");
        }
    })?;
    Ok(())
}

/// Keeps the icon of a website; `own` is false if it came from another site, like a login page.
fn set_icon(app: &AppHandle, id: &str, icon: String, own: bool) {
    let store = app.state::<Store>();
    let old = store.data.lock().unwrap().accounts.iter().find(|a| a.id == id).map(|a| a.icon.clone());
    // The whole file is written on every change, so a huge icon must not get in.
    if old.is_none_or(|old| old.is_some() && (!own || old.as_ref() == Some(&icon))) || icon.len() > 64 * 1024 {
        return;
    }
    let saved = store.update(app, |data| {
        if let Some(account) = data.accounts.iter_mut().find(|a| a.id == id) {
            account.icon = Some(icon);
        }
    });
    if let Err(e) = saved {
        eprintln!("cannot save the icon: {e}");
    }
}

/// Opens a page that was left closed at the start, then puts it in its place. In a thread of its
/// own: creating a webview from an event of the window deadlocks on Windows.
fn open_late(app: &AppHandle, id: String) {
    static TURN: Mutex<()> = Mutex::new(());
    let app = app.clone();
    std::thread::spawn(move || {
        let run = || -> Result<()> {
            let _turn = TURN.lock().unwrap();
            let data = app.state::<Store>().data.lock().unwrap().clone();
            let account = data.accounts.iter().find(|a| a.id == id && a.on);
            let (Some(account), None) = (account, app.get_webview(&id)) else {
                return Ok(());
            };
            let window = app.get_window("main").ok_or("no window")?;
            open_account(&window, account)?;
            raise_resize_edges(&window)?;
            layout(&app)
        };
        if let Err(e) = run() {
            eprintln!("cannot open the page: {e}");
        }
    });
}

/// New pages open on top of the thin strips that resize a window without a title bar.
/// Attaching the strips again puts them back on top.
fn raise_resize_edges(window: &Window) -> tauri::Result<()> {
    window.set_resizable(false)?;
    window.set_resizable(true)
}

/// A narrow window always folds the left column, so two pages still fit. Same sum as `slim` in ui/main.js.
fn sidebar(slim: bool, width: f64) -> f64 {
    if slim || width < SIDEBAR + 2.0 * MIN_PANE + 2.0 * GAP {
        SLIM
    } else {
        SIDEBAR
    }
}

/// Width of the left side and where the right side starts. Same sum as `body.split` in style.css.
fn split_at(width: f64, ratio: f64) -> (f64, f64) {
    let most = (width - GAP - MIN_PANE).max(MIN_PANE);
    let left = ((width - GAP) * ratio).clamp(MIN_PANE, most);
    (left, left + GAP)
}

/// News of an account is read once the account is on the screen. Also called before leaving it:
/// something may have come in meanwhile.
fn drop_read_news(app: &AppHandle) {
    let store = app.state::<Store>();
    let data = store.data.lock().unwrap().clone();
    let window = app.get_window("main");
    let chats = data.page.is_none() && window.is_some_and(|w| w.is_visible().unwrap_or(false));
    let read = |n: &News| {
        let id = Some(&n.id);
        !data.has(&n.id) || (chats && (data.active.as_ref() == id || data.split.as_ref() == id))
    };
    if store.news.lock().unwrap().iter().any(read) {
        store.change_news(app, |news| news.retain(|n| !read(n)));
    }
}

/// Shows the active account below the top bar, and the split one beside it. Hides the others.
/// Hidden pages keep running, so they still receive messages.
fn layout(app: &AppHandle) -> Result<()> {
    arrange(app, true)
}

/// `hide`: false leaves the pages that have to go on the screen for now, see `SETTLE`.
fn arrange(app: &AppHandle, hide: bool) -> Result<()> {
    let window = app.get_window("main").ok_or("no window")?;
    let scale = window.scale_factor()?;
    let size = window.inner_size()?.to_logical::<f64>(scale);
    let data = app.state::<Store>().data.lock().unwrap().clone();
    let window_visible = window.is_visible()? && data.page.is_none();
    let sidebar = sidebar(data.slim, size.width);
    let width = size.width - sidebar - GAP;
    let height = (size.height - TOPBAR - GAP).max(1.0);
    let (left, right) = split_at(width, data.ratio.unwrap_or(0.5));
    let quiet = data.quiet_now();
    drop_read_news(app);
    for account in &data.accounts {
        let id = Some(&account.id);
        let place = if data.split.as_ref() == id {
            Some((right, width - right))
        } else if data.active.as_ref() == id {
            Some((0.0, if data.split.is_some() { left } else { width }))
        } else {
            None
        };
        let visible = window_visible && place.is_some();
        let Some(webview) = app.get_webview(&account.id) else {
            if visible && account.on {
                open_late(app, account.id.clone());
            }
            continue;
        };
        if let (true, Some((x, width))) = (window_visible, place) {
            let size = LogicalSize::new(width.max(1.0), height);
            webview.set_bounds(Rect {
                position: LogicalPosition::new(sidebar + x, TOPBAR).into(),
                size: size.into(),
            })?;
            let size = size.to_physical::<i32>(scale);
            let px = |n: f64| (n * scale).round() as i32;
            let radius = px(RADIUS);
            let hole = data.hole.map(|[left, top, w, h]| {
                let (left, top) = (left - sidebar - x, top - TOPBAR);
                ([px(left), px(top), px(left + w), px(top + h)], px(HOLE_RADIUS))
            });
            webview.with_webview(move |w| {
                let _ = native::shape(&w.controller(), (size.width, size.height), radius, hole);
            })?;
            webview.show()?;
        } else if hide {
            webview.hide()?;
        } else {
            continue;
        }
        let muted = !visible && (quiet || account.mute);
        webview.with_webview(move |w| {
            if visible {
                let _ = native::set_low_memory(&w.controller(), false);
            }
            let _ = native::set_muted(&w.controller(), muted);
        })?;
    }
    Ok(())
}

#[derive(Debug, PartialEq)]
enum Rest {
    /// Stops the page, so it gets no messages.
    Pause,
    LessMemory,
}

/// What to do with a page that was out of sight for so many ticks.
fn rest(sleeps: bool, ticks: u32) -> Option<Rest> {
    if sleeps && ticks >= SLEEP_AFTER {
        Some(Rest::Pause)
    } else {
        // Only once: a chat needs some of it back to receive messages.
        (ticks == LOW_AFTER).then_some(Rest::LessMemory)
    }
}

/// Starts and ends the quiet hours. Pauses websites nobody has looked at for a while. They wake up by themselves when they are shown,
/// with everything still in place, even half-written text.
fn keep_time(app: AppHandle) {
    let mut unseen: HashMap<String, u32> = HashMap::new();
    let mut quiet = false;
    loop {
        std::thread::sleep(TICK);
        let Some(window) = app.get_window("main") else { continue };
        let data = app.state::<Store>().data.lock().unwrap().clone();
        if data.quiet_now() != quiet {
            quiet = !quiet;
            let _ = layout(&app); // turns the sound of the pages off or on
        }
        let chats = data.page.is_none() && window.is_visible().unwrap_or(true);
        for account in &data.accounts {
            let id = Some(&account.id);
            let ticks = unseen.entry(account.id.clone()).or_default();
            *ticks = if chats && (data.active.as_ref() == id || data.split.as_ref() == id) { 0 } else { *ticks + 1 };
            if let (Some(rest), Some(webview)) = (rest(account.sleeps, *ticks), app.get_webview(&account.id)) {
                let _ = webview.with_webview(move |w| {
                    let done = match rest {
                        Rest::Pause => native::pause(&w.controller()),
                        Rest::LessMemory => native::set_low_memory(&w.controller(), true),
                    };
                    if let Err(e) = done {
                        eprintln!("cannot let the page rest: {e}");
                    }
                });
            }
        }
    }
}

fn show_window(app: &AppHandle) {
    if let Some(window) = app.get_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
        let _ = layout(app);
    }
}

/// `None` shows our own "no account yet" page instead of an account.
fn activate(app: &AppHandle, id: Option<&str>) -> Result<()> {
    drop_read_news(app);
    let store = app.state::<Store>();
    // Already open on the right: go there instead of showing it twice.
    if id.is_some() && store.data.lock().unwrap().split.as_deref() == id {
        store.update(app, |data| data.page = None)?;
        layout(app)?;
        if let Some(webview) = id.and_then(|id| app.get_webview(id)) {
            webview.set_focus()?;
        }
        return Ok(());
    }
    store.update(app, |data| {
        data.page = None;
        if id.is_none_or(|id| data.has(id)) {
            data.open(id.map(Into::into));
        }
    })?;
    arrange(app, false)?;
    std::thread::sleep(SETTLE);
    layout(app)
}

#[tauri::command]
fn state(store: State<Store>) -> Data {
    store.data.lock().unwrap().clone()
}

#[tauri::command]
async fn select(app: AppHandle, id: Option<String>) -> std::result::Result<(), String> {
    activate(&app, id.as_deref()).map_err(|e| e.to_string())
}

// Async on purpose: creating a webview from a sync command deadlocks on Windows.
#[tauri::command]
async fn add(app: AppHandle, mut account: Account) -> std::result::Result<(), String> {
    let mut run = || -> Result<()> {
        profile(&account.id)?;
        account.url = match account.service {
            Service::Web => Some(web_url(account.url.as_deref().unwrap_or_default())?),
            _ => None,
        };
        if app.get_webview(&account.id).is_some() {
            return Err("account already exists".into());
        }
        let window = app.get_window("main").ok_or("no window")?;
        open_account(&window, &account)?;
        raise_resize_edges(&window)?;
        let id = account.id.clone();
        app.state::<Store>()
            .update(&app, |data| data.accounts.push(account.clone()))?;
        activate(&app, Some(&id))
    };
    run().map_err(|e| e.to_string())
}

/// Also switches the pages inside, for the services that follow the system theme.
#[tauri::command]
async fn set_theme(app: AppHandle, theme: Theme) -> std::result::Result<(), String> {
    app.set_theme(Some(theme));
    app.state::<Store>()
        .update(&app, |data| data.theme = Some(theme))
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn set_scene(app: AppHandle, scene: String) -> std::result::Result<(), String> {
    app.state::<Store>()
        .update(&app, |data| data.scene = Some(scene))
        .map_err(|e| e.to_string())
}

/// `None` goes back to the chats.
#[tauri::command]
async fn show_page(app: AppHandle, page: Option<Page>) -> std::result::Result<(), String> {
    drop_read_news(&app);
    app.state::<Store>()
        .update(&app, |data| data.page = page)
        .and_then(|_| layout(&app))
        .map_err(|e| e.to_string())
}

// Not async on purpose: these run one after the other, so two quick changes are saved in order.
#[tauri::command]
fn set_tasks(app: AppHandle, tasks: Vec<Task>) -> std::result::Result<(), String> {
    app.state::<Store>()
        .update(&app, |data| data.tasks = tasks)
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn set_quiet(app: AppHandle, quiet: Option<Quiet>) -> std::result::Result<(), String> {
    app.state::<Store>()
        .update(&app, |data| data.quiet = quiet)
        .and_then(|_| layout(&app))
        .map_err(|e| e.to_string())
}

/// Asks for the folder that downloads go to.
#[tauri::command]
async fn pick_downloads(app: AppHandle) -> std::result::Result<(), String> {
    let run = || -> Result<()> {
        let owner = app.get_window("main").ok_or("no window")?.hwnd()?.0 as isize;
        let picked = std::thread::spawn(move || native::pick_folder(owner)).join();
        let Some(folder) = picked.map_err(|_| "the folder dialog crashed")?? else {
            return Ok(());
        };
        let store = app.state::<Store>();
        store.update(&app, |data| data.downloads = Some(folder.clone()))?;
        let accounts = store.data.lock().unwrap().accounts.clone();
        for webview in accounts.iter().filter_map(|a| app.get_webview(&a.id)) {
            let folder = folder.clone();
            webview.with_webview(move |w| {
                if let Err(e) = native::set_download_folder(&w.controller(), &folder) {
                    eprintln!("cannot change the download folder: {e}");
                }
            })?;
        }
        Ok(())
    };
    run().map_err(|e| e.to_string())
}

#[tauri::command]
async fn set_flags(app: AppHandle, id: String, mute: bool, sleeps: bool) -> std::result::Result<(), String> {
    app.state::<Store>()
        .update(&app, |data| {
            if let Some(account) = data.accounts.iter_mut().find(|a| a.id == id) {
                account.mute = mute;
                account.sleeps = sleeps;
            }
        })
        .and_then(|_| layout(&app))
        .map_err(|e| e.to_string())?;
    if !sleeps {
        open_late(&app, id); // it may not have been looked at yet, but is to bring news from now on
    }
    Ok(())
}

#[tauri::command]
fn news(store: State<Store>) -> Vec<News> {
    store.news.lock().unwrap().clone()
}

#[tauri::command]
fn clear_news(app: AppHandle) {
    app.state::<Store>().change_news(&app, Vec::clear);
}

/// Opens the account and the chat the notification is about.
#[tauri::command]
fn open_news(app: AppHandle, id: String, key: u32) {
    native::open_notification(&app, id, key);
}

/// Shows a reminder of the to-do list. A click on it opens the home page.
#[tauri::command]
fn remind(app: AppHandle, text: String, when: String) -> std::result::Result<(), String> {
    native::toast(&text, &when, "Việc cần làm", true, move || open_home(&app)).map_err(|e| e.to_string())
}

fn open_home(app: &AppHandle) {
    let inner = app.clone();
    let _ = app.run_on_main_thread(move || {
        let _ = inner.state::<Store>().update(&inner, |data| data.page = Some(Page::Home));
        show_window(&inner);
    });
}

/// Text marked in a page, as one line. The whole file is written on every change, so a long text is cut.
fn task_text(marked: &str) -> Option<String> {
    let line = marked.split_whitespace().collect::<Vec<_>>().join(" ");
    let short: String = line.chars().take(500).collect();
    let end = if short.len() < line.len() { "…" } else { "" };
    (!line.is_empty()).then(|| short + end)
}

/// Adds text marked in a page to the to-do list and says so: the list itself is not on the screen.
fn add_task(app: &AppHandle, marked: &str) {
    let (title, body) = match task_text(marked) {
        None => ("Chưa bôi đen chữ nào".into(), "Bôi đen tin nhắn trước, rồi bấm lại Ctrl+Shift+A"),
        Some(text) => {
            let id = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |t| t.as_nanos()).to_string();
            let task = Task { id, text: text.clone(), done: false, at: None, lunar: None, rung: false };
            match app.state::<Store>().update(app, |data| data.tasks.insert(0, task)) {
                Ok(()) => (text, "Đã thêm. Bấm vào đây để đặt giờ nhắc"),
                Err(e) => {
                    eprintln!("cannot save the to-do list: {e}");
                    (text, "Chưa lưu được xuống ổ đĩa")
                }
            }
        }
    };
    let handle = app.clone();
    if let Err(e) = native::toast(&title, body, "Việc cần làm", false, move || open_home(&handle)) {
        eprintln!("cannot show a notification: {e}");
    }
}

#[tauri::command]
fn set_city(app: AppHandle, city: City) -> std::result::Result<(), String> {
    app.state::<Store>()
        .update(&app, |data| data.city = Some(city))
        .map_err(|e| e.to_string())
}

/// Called when our dialog opens, moves or closes.
#[tauri::command]
async fn set_hole(app: AppHandle, hole: Option<[f64; 4]>) -> std::result::Result<(), String> {
    app.state::<Store>().data.lock().unwrap().hole = hole;
    layout(&app).map_err(|e| e.to_string())
}

/// Folds or unfolds the left column.
#[tauri::command]
async fn set_slim(app: AppHandle, slim: bool) -> std::result::Result<(), String> {
    app.state::<Store>()
        .update(&app, |data| data.slim = slim)
        .and_then(|_| layout(&app))
        .map_err(|e| e.to_string())
}

/// `None` ends split view.
#[tauri::command]
async fn pin(app: AppHandle, id: Option<String>) -> std::result::Result<(), String> {
    let run = || -> Result<()> {
        app.state::<Store>().update(&app, |data| match &id {
            Some(id) => data.pin(id),
            None => {
                data.split = None;
                data.slim = false;
            }
        })?;
        layout(&app)?;
        match id.and_then(|id| app.get_webview(&id)) {
            Some(webview) => slide_in(&app, &webview),
            None => Ok(()),
        }
    };
    run().map_err(|e| e.to_string())
}

/// Moves the page the last few pixels to its place. It keeps its size, so it is not laid out again.
fn slide_in(app: &AppHandle, webview: &tauri::Webview) -> Result<()> {
    let window = app.get_window("main").ok_or("no window")?;
    let end = webview.position()?.to_logical::<f64>(window.scale_factor()?);
    for step in 0..=10 {
        let left = 1.0 - f64::from(step) / 10.0;
        webview.set_position(LogicalPosition::new(end.x + 40.0 * left.powi(3), end.y))?;
        std::thread::sleep(Duration::from_millis(16));
    }
    layout(app) // the window or the divider may have moved meanwhile
}

/// Called for every step of a drag; only the last step is saved.
#[tauri::command]
async fn set_ratio(app: AppHandle, ratio: f64, save: bool) -> std::result::Result<(), String> {
    let store = app.state::<Store>();
    let ratio = Some(ratio.clamp(0.0, 1.0));
    let saved = if save {
        store.update(&app, |data| data.ratio = ratio)
    } else {
        store.data.lock().unwrap().ratio = ratio;
        Ok(())
    };
    saved.and_then(|_| layout(&app)).map_err(|e| e.to_string())
}

#[tauri::command]
async fn set_on(app: AppHandle, id: String, on: bool) -> std::result::Result<(), String> {
    let run = || -> Result<()> {
        let store = app.state::<Store>();
        let account = store.data.lock().unwrap().accounts.iter().find(|a| a.id == id).cloned();
        let account = account.ok_or("no such account")?;
        let webview = app.get_webview(&id);
        if on && webview.is_none() && !account.sleeps {
            let window = app.get_window("main").ok_or("no window")?;
            open_account(&window, &account)?;
            raise_resize_edges(&window)?;
        }
        store.update(&app, |data| {
            if let Some(account) = data.accounts.iter_mut().find(|a| a.id == id) {
                account.on = on;
            }
            if !on {
                data.unread.remove(&id);
            }
        })?;
        layout(&app)?;
        if let (false, Some(webview)) = (on, webview) {
            webview.close()?;
        }
        Ok(())
    };
    run().map_err(|e| e.to_string())
}

#[tauri::command]
async fn move_account(app: AppHandle, id: String, place: usize) -> std::result::Result<(), String> {
    app.state::<Store>()
        .update(&app, |data| data.move_to(&id, place))
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn customize(
    app: AppHandle,
    id: String,
    name: String,
    color: Option<String>,
    avatar: Option<String>,
) -> std::result::Result<(), String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("Tên không được để trống".into());
    }
    // The whole file is written on every change, so a full-size photo must not get in.
    if avatar.as_ref().is_some_and(|a| a.len() > 64 * 1024) {
        return Err("Ảnh quá lớn".into());
    }
    app.state::<Store>()
        .update(&app, |data| {
            if let Some(account) = data.accounts.iter_mut().find(|a| a.id == id) {
                account.name = name.into();
                account.color = color;
                account.avatar = avatar;
            }
        })
        .map_err(|e| e.to_string())
}

/// Removes the account and everything its pages stored on this computer.
#[tauri::command]
async fn remove(app: AppHandle, id: String) -> std::result::Result<(), String> {
    let profile = profile(&id).map_err(|e| e.to_string())?;
    app.state::<Store>()
        .update(&app, |data| data.remove(&id))
        .and_then(|_| layout(&app))
        .map_err(|e| e.to_string())?;
    if let Some(webview) = app.get_webview(&id) {
        webview.close().map_err(|e| e.to_string())?;
    }
    // WebView2 lets go of the files a moment after the page closes.
    let mut result = app.remove_profile(profile).await;
    for _ in 0..20 {
        if result.is_ok() {
            break;
        }
        let wait = || std::thread::sleep(Duration::from_millis(250));
        let _ = tauri::async_runtime::spawn_blocking(wait).await;
        result = app.remove_profile(profile).await;
    }
    result.map_err(|e| {
        format!("Đã bỏ tài khoản khỏi danh sách, nhưng dữ liệu đăng nhập vẫn còn trên máy: {e}")
    })
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            show_window(app)
        }))
        .invoke_handler(tauri::generate_handler![
            state, select, add, customize, move_account, remove, set_on, set_theme, set_scene, set_slim, pin,
            set_ratio, show_page, set_tasks, set_city, set_hole, set_quiet, set_flags, pick_downloads,
            news, clear_news, open_news, remind
        ])
        .setup(|app| {
            let dir = app.path().app_local_data_dir()?;
            fs::create_dir_all(&dir)?;
            let file = dir.join("accounts.json");
            // A damaged file stops the start instead of being overwritten with an empty list.
            let mut data: Data = match fs::read(&file) {
                Ok(bytes) => serde_json::from_slice(&bytes)?,
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => Data::default(),
                Err(e) => return Err(e.into()),
            };
            // WebView2 creates the folder with the first download.
            if let (None, Ok(folder)) = (&data.downloads, app.path().download_dir()) {
                data.downloads = Some(folder.join("MessageNT").to_string_lossy().into());
            }
            let accounts = data.accounts.clone();
            app.handle().set_theme(Some(*data.theme.get_or_insert(Theme::Light)));
            app.manage(Store {
                file,
                data: Mutex::new(data),
                news: Mutex::default(),
            });
            native::register_app_id()?;

            let window = WindowBuilder::new(app, "main")
                .title("MessageNT")
                .inner_size(1280.0, 800.0)
                .min_inner_size(SLIM + 2.0 * (MIN_PANE + GAP), 480.0)
                .build()?;
            let ui = window.add_child(
                WebviewBuilder::new("ui", WebviewUrl::App("index.html".into())).auto_resize(),
                LogicalPosition::new(0.0, 0.0),
                window.inner_size()?,
            )?;
            ui.with_webview(|w| {
                let _ = native::trim_context_menu(&w.controller(), false);
            })?;
            for account in accounts.iter().filter(|a| a.on && !a.sleeps) {
                open_account(&window, account)?;
            }
            // Only now: the resize strips must be created after the pages, see raise_resize_edges.
            window.set_decorations(false)?;
            layout(app.handle())?;
            usage::watch(app.handle().clone());
            let handle = app.handle().clone();
            std::thread::spawn(move || keep_time(handle));

            let menu = Menu::with_items(
                app,
                &[
                    &MenuItem::with_id(app, "open", "Mở MessageNT", true, None::<&str>)?,
                    &MenuItem::with_id(app, "quit", "Thoát", true, None::<&str>)?,
                ],
            )?;
            TrayIconBuilder::new()
                .icon(app.default_window_icon().ok_or("no icon")?.clone())
                .tooltip("MessageNT")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open" => show_window(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_window(tray.app_handle());
                    }
                })
                .build(app)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() != "main" {
                return;
            }
            match event {
                WindowEvent::CloseRequested { api, .. } => {
                    api.prevent_close();
                    let _ = window.hide();
                    let _ = layout(window.app_handle());
                }
                // A minimized window reports 0x0.
                WindowEvent::Resized(size) if size.width > 0 => {
                    let _ = layout(window.app_handle());
                }
                WindowEvent::ScaleFactorChanged { .. } => {
                    let _ = layout(window.app_handle());
                }
                _ => {}
            }
        })
        .run(tauri::generate_context!())
        .expect("cannot start MessageNT");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unread_count_from_title() {
        assert_eq!(unread(Service::Zalo, "(3) Messenger | Facebook"), 3);
        assert_eq!(unread(Service::Zalo, "Zalo (12)"), 12);
        assert_eq!(unread(Service::Zalo, "(99+) Messenger"), 99);
        assert_eq!(unread(Service::Zalo, "Zalo Web"), 0);
        assert_eq!(unread(Service::Zalo, "An (work) (2)"), 2);
        assert_eq!(unread(Service::Web, "(4) YouTube"), 4);
        assert_eq!(unread(Service::Web, "Mai (2024)"), 0);
    }

    fn account(id: &str, service: Service) -> Account {
        Account {
            id: id.into(),
            service,
            name: id.into(),
            color: None,
            avatar: None,
            on: true,
            url: None,
            icon: None,
            sleeps: false,
            mute: false,
        }
    }

    #[test]
    fn split_view_never_shows_one_account_twice() {
        let mut data = Data {
            accounts: vec![
                account("z1", Service::Zalo),
                account("z2", Service::Zalo),
                account("f1", Service::Facebook),
            ],
            ..Default::default()
        };
        data.open(Some("z2".into()));
        data.open(Some("f1".into()));
        data.pin("f1"); // Facebook goes right, the Zalo opened before it comes back
        assert_eq!((data.active.as_deref(), data.split.as_deref()), (Some("z2"), Some("f1")));
        data.pin("z2"); // nothing was opened before: take another account
        assert_eq!((data.active.as_deref(), data.split.as_deref()), (Some("z1"), Some("z2")));
        data.remove("z1"); // its only neighbour is already on the right
        assert_eq!((data.active.as_deref(), data.split.as_deref()), (None, Some("z2")));
        data.remove("z2");
        assert_eq!(data.split, None);
    }

    #[test]
    fn both_sides_stay_wide_enough() {
        assert_eq!(split_at(1190.0, 0.5), (590.0, 600.0));
        assert_eq!(split_at(1190.0, 0.0), (270.0, 280.0));
        assert_eq!(split_at(1190.0, 1.0), (910.0, 920.0));
        // The narrowest window, and the narrowest one with an unfolded column.
        for (slim, window) in [(true, 640.0), (false, 816.0)] {
            let width = window - sidebar(slim, window) - GAP;
            assert_eq!(split_at(width, 0.9), (270.0, 280.0));
            assert_eq!(width, 550.0);
        }
        assert_eq!(sidebar(false, 815.0), SLIM);
    }

    #[test]
    fn removing_the_open_account_opens_its_neighbour() {
        let mut data = Data {
            accounts: vec![
                account("z1", Service::Zalo),
                account("f1", Service::Facebook),
                account("z2", Service::Zalo),
                account("z3", Service::Zalo),
            ],
            active: Some("z2".into()),
            ..Default::default()
        };
        data.remove("z2");
        assert_eq!(data.active.as_deref(), Some("z1"));
        data.remove("z3"); // not open, so nothing else opens
        assert_eq!(data.active.as_deref(), Some("z1"));
        data.remove("z1"); // the last Zalo: show the empty page, not Facebook
        assert_eq!(data.active, None);
        assert_eq!(data.accounts.len(), 1);
    }

    #[test]
    fn accounts_move_to_the_place_where_they_are_dropped() {
        let mut data = Data {
            accounts: ["a", "b", "c"].map(|id| account(id, Service::Zalo)).into(),
            ..Default::default()
        };
        let mut go = |id, place| {
            data.move_to(id, place);
            data.accounts.iter().map(|a| a.id.as_str()).collect::<String>()
        };
        assert_eq!(go("a", 2), "bca");
        assert_eq!(go("a", 0), "abc");
        assert_eq!(go("b", 9), "acb");
        assert_eq!(go("gone", 0), "acb");
    }

    #[test]
    fn quiet_hours_may_run_past_midnight() {
        let night = Quiet { from: 22 * 60, to: 7 * 60 };
        assert_eq!([1319, 1320, 0, 419, 420].map(|m| night.covers(m)), [false, true, true, true, false]);
        let noon = Quiet { from: 720, to: 780 };
        assert_eq!([719, 720, 779, 780].map(|m| noon.covers(m)), [false, true, true, false]);
    }

    #[test]
    fn news_of_one_chat_stays_one_entry() {
        let new = |key, title: &str| News {
            key,
            id: "a".into(),
            title: title.into(),
            body: key.to_string(),
            at: 0,
            count: 1,
        };
        let mut all = Vec::new();
        for (key, title) in [(1, "An"), (2, "Mai"), (3, "An")] {
            add_news(&mut all, new(key, title));
        }
        let seen: Vec<_> = all.iter().map(|n| (n.key, n.count)).collect();
        assert_eq!(seen, [(3, 2), (2, 1)]);
        (10..90).for_each(|key| add_news(&mut all, new(key, &key.to_string())));
        assert_eq!((all.len(), all[0].key), (30, 89));
    }

    #[test]
    fn accounts_saved_before_the_switch_existed_are_on() {
        let read = |json| serde_json::from_str::<Account>(json).unwrap().on;
        assert!(read(r#"{"id":"1","service":"zalo","name":"A"}"#));
        assert!(!read(r#"{"id":"1","service":"zalo","name":"A","on":false}"#));
    }

    #[test]
    fn popups_go_to_the_right_place() {
        let go = |s, u: &str| popup(&account("1", s), &u.parse().unwrap(), false);
        use Service::*;
        assert_eq!(go(Facebook, "https://www.facebook.com/groupcall/x"), Popup::InApp);
        assert_eq!(go(Facebook, "https://l.facebook.com/l.php?u=x"), Popup::Browser);
        assert_eq!(go(Zalo, "https://notzalo.me/"), Popup::Browser);
        assert_eq!(go(Telegram, "https://example.com/"), Popup::Browser);
        assert_eq!(go(Telegram, "file:///C:/Windows/System32/calc.exe"), Popup::Block);
        assert_eq!(go(Zalo, "about:blank"), Popup::InApp);

        let site = Account { url: Some("https://www.trello.com/".into()), ..account("1", Web) };
        let go = |u: &str, sized| popup(&site, &u.parse().unwrap(), sized);
        assert_eq!(go("https://id.trello.com/x", false), Popup::InApp);
        assert_eq!(go("https://nottrello.com/", false), Popup::Browser);
        assert_eq!(go("https://accounts.google.com/login", true), Popup::InApp);
        assert_eq!(go("https://accounts.google.com/login", false), Popup::Browser);
        assert_eq!(go("file:///C:/Windows/System32/calc.exe", true), Popup::Block);
    }

    #[test]
    fn only_pages_that_may_sleep_are_paused() {
        assert!((0..10_000).all(|ticks| rest(false, ticks) != Some(Rest::Pause)));
        assert_eq!((0..10_000).filter(|&ticks| rest(false, ticks).is_some()).count(), 1);
        assert_eq!((rest(true, SLEEP_AFTER - 1), rest(true, SLEEP_AFTER)), (None, Some(Rest::Pause)));
    }

    #[test]
    fn marked_text_becomes_one_short_line() {
        assert_eq!(task_text(" Mai 9h\n họp\u{a0}nhé ").as_deref(), Some("Mai 9h họp nhé"));
        assert_eq!(task_text(" \n "), None);
        assert_eq!(task_text(&"ệ".repeat(500)).unwrap().chars().count(), 500);
        assert!(task_text(&"ệ".repeat(501)).unwrap().ends_with("ệ…"));
    }

    #[test]
    fn typed_addresses_become_web_addresses() {
        let go = |text| web_url(text).ok();
        assert_eq!(go(" trello.com ").as_deref(), Some("https://trello.com/"));
        assert_eq!(go("HTTP://a.vn/x?y=https://b.vn").as_deref(), Some("http://a.vn/x?y=https://b.vn"));
        assert_eq!(go("localhost:3000").as_deref(), Some("https://localhost:3000/"));
        for bad in ["", "trello", "javascript:alert(1)", "file:///C:/Windows", "a b.com"] {
            assert_eq!(go(bad), None, "{bad}");
        }
    }

    #[test]
    fn account_ids_are_32_hex_digits() {
        assert!(profile("00112233445566778899aabbccddeeff").is_ok());
        assert!(profile("../../x").is_err());
        assert!(profile("zz112233445566778899aabbccddeeff").is_err());
    }
}
