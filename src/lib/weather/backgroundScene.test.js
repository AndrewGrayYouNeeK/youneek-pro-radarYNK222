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

import { backgroundIsNight, backgroundIsFrozen, readForcedFlag } from "./backgroundScene.js";

test("night flag follows the daylight flag for every condition", () => {
  assert.equal(backgroundIsNight({ weather_code: 3, daylight: false }), true);
  assert.equal(backgroundIsNight({ weather_code: 3, daylight: true }), false);
  assert.equal(backgroundIsNight({ weather_code: 61, is_day: 0 }), true);
  assert.equal(backgroundIsNight({ weather_code: 61, is_day: 1 }), false);
  assert.equal(backgroundIsNight({ weather_code: 3 }), false);
});

test("night flag: no data or no location is the starry-night fallback", () => {
  assert.equal(backgroundIsNight(null), true);
  assert.equal(backgroundIsNight({ daylight: true }, { hasLocation: false }), true);
});

test("night override only applies when forced", () => {
  assert.equal(backgroundIsNight({ daylight: true }, { forced: "1" }), true);
  assert.equal(backgroundIsNight({ daylight: false }, { forced: "0" }), false);
});

test("frozen when actual temperature is below 32 F", () => {
  assert.equal(backgroundIsFrozen({ temperature_2m: 31.9 }), true);
  assert.equal(backgroundIsFrozen({ temperature_2m: 32 }), false);
  assert.equal(backgroundIsFrozen({ temperature_2m: -5 }), true);
});

test("feels-like only used when actual temperature is missing", () => {
  // Columbia case: actual 38 F, feels like 28.7 F -> not frozen
  assert.equal(backgroundIsFrozen({ temperature_2m: 38, apparent_temperature: 28.7 }), false);
  assert.equal(backgroundIsFrozen({ temperature_2m: null, apparent_temperature: 28.7 }), true);
  assert.equal(backgroundIsFrozen({ apparent_temperature: 40 }), false);
  assert.equal(backgroundIsFrozen({}), false);
  assert.equal(backgroundIsFrozen(null), false);
});

test("dev flag overrides", () => {
  assert.equal(readForcedFlag("?night=1", "night", true), "1");
  assert.equal(readForcedFlag("?night=0", "night", true), "0");
  assert.equal(readForcedFlag("?frozen=1", "frozen", true), "1");
  assert.equal(readForcedFlag("?frozen=1", "frozen", false), "");
  assert.equal(backgroundIsFrozen({ temperature_2m: 50 }, { forced: "1" }), true);
  assert.equal(backgroundIsFrozen({ temperature_2m: 10 }, { forced: "0" }), false);
});
