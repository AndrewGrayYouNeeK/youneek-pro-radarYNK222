import assert from "node:assert/strict";
import test from "node:test";
import { backgroundScene, readForcedBackground } from "./backgroundScene.js";

test("falls back to starry night with no data or no location", () => {
  assert.equal(backgroundScene(null), "clear-night");
  assert.equal(backgroundScene({ weather_code: 0, daylight: true }, { hasLocation: false }), "clear-night");
  assert.equal(backgroundScene({}), "clear-night");
});

test("clear day vs clear night", () => {
  assert.equal(backgroundScene({ weather_code: 0, daylight: true }), "clear-day");
  assert.equal(backgroundScene({ weather_code: 0, daylight: false }), "clear-night");
  assert.equal(backgroundScene({ condition_code: "Clear", daylight: false }), "clear-night");
});

test("clouds, rain, storm, snow, fog", () => {
  assert.equal(backgroundScene({ weather_code: 2, daylight: true }), "cloudy");
  assert.equal(backgroundScene({ weather_code: 3, daylight: true }), "cloudy");
  assert.equal(backgroundScene({ condition_code: "PartlyCloudy", daylight: false }), "cloudy");
  assert.equal(backgroundScene({ weather_code: 51, daylight: true }), "rain");
  assert.equal(backgroundScene({ condition_code: "HeavyRain", daylight: false }), "rain");
  assert.equal(backgroundScene({ weather_code: 95, daylight: true }), "storm");
  assert.equal(backgroundScene({ condition_code: "Thunderstorms" }), "storm");
  assert.equal(backgroundScene({ weather_code: 73 }), "snow");
  assert.equal(backgroundScene({ condition_code: "Blizzard" }), "snow");
  assert.equal(backgroundScene({ weather_code: 45 }), "fog");
});

test("dev override only applies in dev and only for known scenes", () => {
  assert.equal(readForcedBackground("?bg=snow", true), "snow");
  assert.equal(readForcedBackground("?bg=snow", false), "");
  assert.equal(readForcedBackground("?bg=lava", true), "");
  assert.equal(backgroundScene(null, { forced: "rain" }), "rain");
});
