// When to-do items remind, in local time like "2026-12-31T09:00". Uses lunar.js.
const pad = (n) => String(n).padStart(2, "0");
const stamp = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const lunarOf = (d) => lunar(d.getFullYear(), d.getMonth() + 1, d.getDate());

// The next lunar { day, month } after `after` at `time`; without a month, in any month. In a month
// of 29 days the 30th is the last day. A leap month does not repeat a yearly day.
function nextLunar({ day, month }, time, after) {
  const [hours, minutes] = time.split(":").map(Number);
  const d = new Date(after.getFullYear(), after.getMonth(), after.getDate(), hours, minutes);
  for (let i = 0; i < 800; i++, d.setDate(d.getDate() + 1)) {
    if (d <= after) continue;
    const l = lunarOf(d);
    if (month && (l.month !== month || l.leap)) continue;
    if (l.day === day) return stamp(d);
    if (day === 30 && l.day === 29 && lunarOf(new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)).day === 1) return stamp(d);
  }
  return null;
}

// The to-do list after everything that is due by `now` was shown, and what to show.
// A repeated item is open again and waits for its next day.
function ring(tasks, now) {
  const due = tasks.filter((t) => t.at && !t.rung && (t.lunar || !t.done) && new Date(t.at) <= now);
  const after = tasks.map((t) => !due.includes(t) ? t
    : t.lunar ? { ...t, done: false, at: nextLunar(t.lunar, t.at.slice(11), now) }
    : { ...t, rung: true });
  return { due, tasks: after };
}

const lunarDay = (day) => day === 15 ? "Rằm" : day <= 10 ? `Mùng ${day}` : `Ngày ${day}`;

const DAYS = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
function whenText(at, now, between = " lúc ") {
  const d = new Date(at);
  const days = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 864e5);
  const date = { "-1": "Hôm qua", 0: "Hôm nay", 1: "Ngày mai" }[days] ?? `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
  return date + between + at.slice(11);
}

function reminderText({ at, lunar }, now) {
  if (!at) return "";
  if (!lunar) return whenText(at, now, " · ");
  const { day, month } = lunar;
  const repeat = month ? `${day}/${month} âm lịch hằng năm` : day === 15 ? "Rằm hằng tháng" : `${lunarDay(day)} âm lịch hằng tháng`;
  return `${repeat} · ${whenText(at, now)}`;
}
