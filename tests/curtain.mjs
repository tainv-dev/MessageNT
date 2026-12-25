// node tests/curtain.mjs
import assert from "node:assert";
import { readFileSync } from "node:fs";
const curtain = new Function(readFileSync(new URL("../ui/curtain.js", import.meta.url), "utf8") + "; return curtain;")();

const covers = (path, x, y) => {
  const points = path.slice(8, -1).split(", ").map((p) => p.split(" ").map(parseFloat));
  return points.reduce((inside, [ax, ay], i) => {
    const [bx, by] = points.at(i - 1);
    return (ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !inside : inside;
  }, false);
};
for (const [w, h] of [[1280, 830], [500, 900], [2560, 1400]]) {
  const spots = [0, 0.25, 0.5, 0.75, 1].flatMap((x) => [0, 0.5, 1].map((y) => [1 + x * (w - 2), 1 + y * (h - 2)]));
  for (let i = 0; i < 300; i++) {
    const paths = curtain(w, h);
    assert(!spots.some(([x, y]) => covers(paths[0], x, y)), "something is covered at the start");
    assert(spots.every(([x, y]) => covers(paths.at(-1), x, y)), "something is left open at the end");
  }
}
assert.notEqual(curtain(1280, 830)[15], curtain(1280, 830)[15], "two curtains look the same");
console.log("ok");
