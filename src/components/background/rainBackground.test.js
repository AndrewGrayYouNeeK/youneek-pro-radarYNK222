import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../../index.css", import.meta.url), "utf8");
const jsx = readFileSync(new URL("./WeatherBackground.jsx", import.meta.url), "utf8");

function block(source, start) {
  const i = source.indexOf(start);
  assert.notEqual(i, -1, `missing ${start}`);
  const open = source.indexOf("{", i);
  let depth = 0;
  for (let j = open; j < source.length; j++) {
    if (source[j] === "{") depth++;
    if (source[j] === "}") depth--;
    if (depth === 0) return source.slice(open + 1, j);
  }
  throw new Error("unbalanced");
}

test("rain falls across the full viewport height", () => {
  const kf = block(css, "@keyframes ynk-bg-rain-fall");
  assert.match(kf, /to\s*\{[^}]*11[05]vh/, "end keyframe must travel past the bottom of the viewport");
  const drop = block(css, ".ynk-bg-drop {");
  assert.match(drop, /animation-name:\s*ynk-bg-rain-fall/);
  assert.match(drop, /animation-iteration-count:\s*infinite/);
  assert.match(jsx, /animationDuration:/, "each drop needs a duration or the animation never runs");
});

test("reduced motion keeps rain and snow spread down the screen, not stuck at the top", () => {
  const rm = block(css, "@media (prefers-reduced-motion: reduce) {\n  .ynk-weather-bg *");
  assert.doesNotMatch(rm, /top:\s*auto/, "top:auto parks every absolute drop at the top edge");
  assert.match(rm, /\.ynk-bg-drop,[\s\S]*top:\s*var\(--ynk-static-top/);
  const uses = jsx.match(/"--ynk-static-top"/g) || [];
  assert.equal(uses.length, 2, "drops and flakes each get a static vertical position");
});
