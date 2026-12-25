// node tests/remind.mjs
import assert from "node:assert";
import { readFileSync } from "node:fs";
const read = (name) => readFileSync(new URL(`../ui/${name}`, import.meta.url), "utf8");
const { nextLunar, ring, reminderText } = new Function(`${read("lunar.js")}${read("remind.js")}; return { nextLunar, ring, reminderText };`)();

// Tết 2027 is on 6 February, after a month of 30 days; the month before has 29.
const now = new Date(2026, 11, 25, 12, 0); // 17/11 lunar
assert.equal(nextLunar({ day: 1 }, "07:00", now), "2027-01-08T07:00");
assert.equal(nextLunar({ day: 17 }, "18:00", now), "2026-12-25T18:00"); // later today
assert.equal(nextLunar({ day: 17 }, "12:00", now), "2027-01-24T12:00"); // now is too late
assert.equal(nextLunar({ day: 1, month: 1 }, "07:00", now), "2027-02-06T07:00");
assert.equal(nextLunar({ day: 10, month: 3 }, "07:00", now), "2027-04-16T07:00");
// The 30th in every month: always the day before a first.
let day = now;
for (let i = 0; i < 14; i++) {
  day = new Date(nextLunar({ day: 30 }, "08:00", day));
  assert.equal(new Date(nextLunar({ day: 1 }, "08:00", day)) - day, 864e5, String(day));
}
// 2025 has a second sixth month, from 25 July. A yearly day comes once.
assert.equal(nextLunar({ day: 1, month: 6 }, "08:00", new Date(2025, 5, 1)), "2025-06-25T08:00");
assert.equal(nextLunar({ day: 1, month: 6 }, "08:00", new Date(2025, 5, 26)), "2026-07-14T08:00");

const once = { id: "1", text: "a", done: false, at: "2026-12-25T11:00" };
const first = ring([once, { ...once, done: true }, { ...once, at: "2026-12-25T12:01" }, { id: "2", text: "b", done: false }], now);
assert.deepEqual(first.due, [once]);
assert.deepEqual(ring(first.tasks, now).due, []); // shown only once
// Missed for months: shown once, then waits for the next one.
const monthly = { id: "3", text: "Rằm", done: true, lunar: { day: 15, month: null }, at: "2026-09-25T07:00" };
const missed = ring([monthly], now);
assert.equal(missed.due.length, 1);
assert.deepEqual(missed.tasks[0], { ...monthly, done: false, at: "2027-01-22T07:00" });

assert.equal(reminderText(once, now), "Hôm nay lúc 11:00");
assert.equal(reminderText(missed.tasks[0], now), "Rằm hằng tháng (âm lịch), lần tới T6, 22/1/2027 lúc 07:00");
console.log("ok");
