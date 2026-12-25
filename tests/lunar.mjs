// node tests/lunar.mjs
import assert from "node:assert";
import { readFileSync } from "node:fs";
const lunar = new Function(readFileSync(new URL("../ui/lunar.js", import.meta.url), "utf8") + "; return lunar;")();
const show = (...date) => { const l = lunar(...date); return `${l.day}/${l.month}${l.leap ? " nhuận" : ""} ${l.name}`; };

// First days of the year. In 1985, 2007 and 2030 Vietnam is not on the same day as China.
for (const [date, name] of [
  [[1985, 1, 21], "Ất Sửu"], [[2007, 2, 17], "Đinh Hợi"], [[2024, 2, 10], "Giáp Thìn"], [[2025, 1, 29], "Ất Tỵ"],
  [[2026, 2, 17], "Bính Ngọ"], [[2027, 2, 6], "Đinh Mùi"], [[2030, 2, 2], "Canh Tuất"],
]) assert.equal(show(...date), `1/1 ${name}`);
assert.equal(show(2026, 2, 16), "29/12 Ất Tỵ");
assert.equal(show(2023, 3, 22), "1/2 nhuận Quý Mão");
assert.equal(show(2023, 4, 20), "1/3 Quý Mão");
assert.equal(show(2025, 7, 25), "1/6 nhuận Ất Tỵ");
assert.equal(show(2026, 9, 25), "15/8 Bính Ngọ");
console.log("ok, today is", show(new Date().getFullYear(), new Date().getMonth() + 1, new Date().getDate()));
