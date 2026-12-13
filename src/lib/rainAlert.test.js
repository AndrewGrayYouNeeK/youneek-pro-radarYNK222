import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  BAND_COOLDOWN_MIN,
  MIN_GAP_MIN,
  RAIN_SOON_PREF_KEY,
  cooldownDecision,
  detectRainStart,
  isRainSoonEnabled,
  minutesText,
  parseState,
  planRainNotification,
  precipitationLabel,
  readRainSoonEnabled,
} from "./rainAlert.js";

const NOW = Date.parse("2026-12-13T15:00:00Z");
const MIN = 60 * 1000;

/** 61 minute rows starting at NOW. wet(i) -> intensity mm/hr (or [intensity, chance]) for minute i. */
function nextHour(wet = () => 0, summary = [{ startTime: new Date(NOW).toISOString(), endTime: new Date(NOW + 61 * MIN).toISOString(), condition: "rain" }]) {
  const minutes = Array.from({ length: 61 }, (_, i) => {
    const value = wet(i);
    const [intensity, chance] = Array.isArray(value) ? value : [value, value > 0 ? 0.9 : 0.05];
    return {
      startTime: new Date(NOW + i * MIN).toISOString(),
      precipitationChance: chance,
      precipitationIntensity: intensity,
    };
  });
  return { minutes, ...(summary ? { summary } : {}) };
}

const rainFrom = (start, intensity = 1.2) => (i) => (i >= start ? intensity : 0);

test("dry now, rain in 14 minutes: alerts with the exact minute count", () => {
  const result = detectRainStart({ forecastNextHour: nextHour(rainFrom(14)), now: NOW, placeName: "Columbia, KY" });
  assert.equal(result.alert, true);
  assert.equal(result.minutes, 14);
  assert.equal(result.startsAt, NOW + 14 * MIN);
  assert.equal(result.title, "Light rain starting in 14 min");
  assert.equal(result.message, "Light rain starting in 14 min near Columbia, KY");
  assert.equal(result.body, "Near Columbia, KY. Tap for the live radar.");
});

test("moderate rain is labelled Rain, heavy rain Heavy rain", () => {
  const moderate = detectRainStart({ forecastNextHour: nextHour(rainFrom(20, 4)), now: NOW });
  assert.equal(moderate.title, "Rain starting in 20 min");
  assert.equal(moderate.body, "Tap for the live radar.");
  assert.equal(detectRainStart({ forecastNextHour: nextHour(rainFrom(20, 12)), now: NOW }).label, "Heavy rain");
});

test("light rain at the measurable floor still alerts; below it does not", () => {
  const light = detectRainStart({ forecastNextHour: nextHour(rainFrom(8, 0.15)), now: NOW });
  assert.equal(light.alert, true);
  assert.equal(light.title, "Light rain starting in 8 min");
  assert.equal(detectRainStart({ forecastNextHour: nextHour(rainFrom(8, 0.05)), now: NOW }).reason, "dry");
});

test("already raining: no alert", () => {
  assert.deepEqual(
    detectRainStart({ forecastNextHour: nextHour(() => 1.5), now: NOW }),
    { alert: false, reason: "already-wet" }
  );
  // Rain that begins inside the 2-minute dry window counts as already raining.
  assert.equal(detectRainStart({ forecastNextHour: nextHour(rainFrom(1)), now: NOW }).reason, "already-wet");
});

test("without a summary the type is unknown, so the label stays generic instead of guessing rain", () => {
  const result = detectRainStart({ forecastNextHour: nextHour(rainFrom(9), null), now: NOW });
  assert.equal(result.alert, true);
  assert.equal(result.title, "Precipitation starting in 9 min");
});

test("a dry hour never alerts", () => {
  assert.deepEqual(detectRainStart({ forecastNextHour: nextHour(), now: NOW }), { alert: false, reason: "dry" });
});

test("low chance, or a single wet blip, is not an alert", () => {
  assert.equal(detectRainStart({ forecastNextHour: nextHour((i) => (i >= 10 ? [2, 0.2] : 0)), now: NOW }).alert, false);
  assert.equal(detectRainStart({ forecastNextHour: nextHour((i) => (i === 10 ? 2 : 0)), now: NOW }).alert, false);
});

test("snow, sleet, and mixed precipitation use the right label from the summary", () => {
  const summary = (condition) => [
    { startTime: new Date(NOW).toISOString(), endTime: new Date(NOW + 10 * MIN).toISOString(), condition: "clear" },
    { startTime: new Date(NOW + 10 * MIN).toISOString(), endTime: new Date(NOW + 61 * MIN).toISOString(), condition },
  ];
  const at = (condition, intensity) => detectRainStart({ forecastNextHour: nextHour(rainFrom(12, intensity), summary(condition)), now: NOW });
  assert.equal(at("snow", 1.6).title, "Snow starting in 12 min");
  assert.equal(at("snow", 0.4).title, "Light snow starting in 12 min");
  assert.equal(at("sleet", 1).title, "Sleet starting in 12 min");
  assert.equal(at("mixed", 1).title, "Wintry mix starting in 12 min");
  assert.equal(at("hail", 3).title, "Hail starting in 12 min");
  assert.equal(at("precipitation", 1).title, "Precipitation starting in 12 min");
  assert.equal(precipitationLabel("rain", 0.5), "Light rain");
});

test("rain starting in 60 minutes counts; the window is 1 to 60 minutes", () => {
  assert.equal(detectRainStart({ forecastNextHour: nextHour(rainFrom(60)), now: NOW }).minutes, 60);
  const late = detectRainStart({ forecastNextHour: nextHour(rainFrom(60)), now: NOW + 30 * 1000 });
  assert.equal(late.alert, true);
  assert.equal(detectRainStart({ forecastNextHour: nextHour(rainFrom(3)), now: NOW }).minutes, 3);
  const text = detectRainStart({ forecastNextHour: nextHour(rainFrom(3)), now: NOW + MIN }).message;
  assert.equal(text, "Light rain starting in 2 min");
  // Rain one minute away is inside the 2-minute dry window: that is "already starting", not an alert.
  const imminent = detectRainStart({ forecastNextHour: nextHour(rainFrom(3)), now: NOW + 2 * MIN });
  assert.deepEqual(imminent, { alert: false, reason: "already-wet" });
  assert.equal(minutesText(1), "1 min");
});

test("missing, empty, malformed, or stale forecastNextHour never alerts", () => {
  for (const value of [undefined, null, {}, { minutes: [] }, { minutes: "x" }, { minutes: [{ startTime: "nope" }] }]) {
    const result = detectRainStart({ forecastNextHour: value, now: NOW });
    assert.equal(result.alert, false);
    assert.equal(result.reason, "no-data");
  }
  const stale = detectRainStart({ forecastNextHour: nextHour(rainFrom(14)), now: NOW + 3 * 60 * MIN });
  assert.deepEqual(stale, { alert: false, reason: "stale" });
  // First row is 10 minutes ahead: we cannot prove it is dry right now.
  const gap = { minutes: nextHour(rainFrom(14)).minutes.slice(10) };
  assert.equal(detectRainStart({ forecastNextHour: gap, now: NOW }).reason, "no-data");
  assert.equal(detectRainStart({ now: NOW }).alert, false);
});

test("cooldown: the same incoming band is not announced again", () => {
  const first = planRainNotification({ enabled: true, forecastNextHour: nextHour(rainFrom(30)), now: NOW, cell: "37.1,-85.3" });
  assert.equal(first.send, true);
  assert.equal(first.reason, "first");
  assert.deepEqual(first.nextState, { notifiedAt: NOW, startsAt: NOW + 30 * MIN, cell: "37.1,-85.3" });

  // Five minutes later the forecast drifted by two minutes: still the same band.
  const later = NOW + 5 * MIN;
  const refresh = nextHour(rainFrom(30)).minutes.map((m, i) => ({ ...m, startTime: new Date(later + i * MIN).toISOString() }));
  const again = planRainNotification({ enabled: true, forecastNextHour: { minutes: refresh }, now: later, state: first.nextState, cell: "37.1,-85.3" });
  assert.equal(again.send, false);
  assert.equal(again.reason, "same-band");
  assert.deepEqual(again.nextState, first.nextState, "state untouched when nothing was sent");
});

test("cooldown rules: minimum gap, new band after the gap, new place, cooldown over", () => {
  const state = { notifiedAt: NOW, startsAt: NOW + 20 * MIN, cell: "a" };
  const detection = (startsInMin) => ({ alert: true, startsAt: NOW + startsInMin * MIN });
  const at = (ageMin, startsAtMin) => cooldownDecision(state, detection(startsAtMin), { now: NOW + ageMin * MIN, cell: "a" });
  assert.equal(MIN_GAP_MIN, 45);
  assert.equal(BAND_COOLDOWN_MIN, 60);
  assert.deepEqual(at(10, 90), { send: false, reason: "min-gap" }, "a different band right away is still held back");
  assert.deepEqual(at(50, 120), { send: true, reason: "new-band" });
  assert.deepEqual(at(50, 25), { send: false, reason: "same-band" });
  assert.deepEqual(at(61, 25), { send: true, reason: "cooldown-over" });
  assert.deepEqual(cooldownDecision(state, detection(25), { now: NOW + 5 * MIN, cell: "b" }), { send: true, reason: "new-place" });
  assert.deepEqual(cooldownDecision(null, detection(25), { now: NOW }), { send: true, reason: "first" });
  assert.deepEqual(cooldownDecision(state, { alert: false }, { now: NOW }), { send: false, reason: "no-alert" });
  assert.equal(parseState("not json"), null);
  assert.deepEqual(parseState(JSON.stringify(state)), state);
});

test("preference gating: off by default, nothing is planned or notified when off", () => {
  assert.equal(isRainSoonEnabled(null), false);
  assert.equal(isRainSoonEnabled(undefined), false);
  assert.equal(isRainSoonEnabled("false"), false);
  assert.equal(isRainSoonEnabled("true"), true);
  const store = new Map();
  const storage = { getItem: (key) => (store.has(key) ? store.get(key) : null) };
  assert.equal(readRainSoonEnabled(storage), false);
  store.set(RAIN_SOON_PREF_KEY, "true");
  assert.equal(readRainSoonEnabled(storage), true);
  assert.equal(readRainSoonEnabled(null), false);
  assert.equal(readRainSoonEnabled({ getItem() { throw new Error("blocked"); } }), false);

  const off = planRainNotification({ enabled: false, forecastNextHour: nextHour(rainFrom(14)), now: NOW });
  assert.deepEqual(off, { send: false, reason: "disabled", detection: null, nextState: null });
});

test("Settings toggle: opt-in, asks the OS only from the toggle, and the app never prompts on its own", () => {
  const settings = readFileSync(new URL("../pages/Settings.jsx", import.meta.url), "utf8");
  assert.match(settings, /label="Rain starting soon"/);
  assert.match(settings, /Notify when rain or snow is about to start within the hour/);
  assert.match(settings, /onCheckedChange=\{handleRainSoon\}/);
  assert.match(settings, /await setRainSoon\(value\)/);

  const notify = readFileSync(new URL("./native/rainNotify.js", import.meta.url), "utf8");
  // Exactly one place requests permission: setRainSoon(true).
  assert.equal(notify.match(/requestNotifyPermission\(\)|Notification\.requestPermission\(/g).length, 2);
  const beforeEnable = notify.slice(0, notify.indexOf("export async function setRainSoon"));
  assert.doesNotMatch(beforeEnable, /requestNotifyPermission\(|requestPermission\(/);
  const afterEnable = notify.slice(notify.indexOf("export async function notifyRainSoonLocally"));
  assert.doesNotMatch(afterEnable, /requestNotifyPermission\(|requestPermission\(/);
  assert.match(afterEnable, /enabled: rainSoonEnabled\(\)/);

  const notifier = readFileSync(new URL("../components/notifications/RainSoonNotifier.jsx", import.meta.url), "utf8");
  assert.doesNotMatch(notifier, /requestPermission|requestNotifyPermission/);
});
