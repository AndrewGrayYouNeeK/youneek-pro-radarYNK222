import assert from "node:assert/strict";
import test from "node:test";
import {
  filterUpcomingDays,
  filterUpcomingHours,
  forecastDayKey,
  forecastInstant,
  localDayKey,
  startOfCurrentHour,
} from "./days.js";
import {
  adaptWeatherKitCurrent,
  adaptWeatherKitDaily,
  adaptWeatherKitHourly,
} from "./weatherkit-adapters.js";
import { formatDayLabel } from "./conditions.js";
import { trimForecastWindow } from "./days.js";

// Mirrors bundleOpenMeteo / enrichWithWeatherKit in src/lib/api/unifiedWeather.js,
// which node cannot import directly because of the "@/" alias.
function openMeteoBundle(openMeteo) {
  const current = adaptOpenMeteoCurrent(openMeteo);
  return {
    source: "open-meteo",
    current,
    // Raw rows as the Open-Meteo adapter emits them before its own time filter.
    hourly: openMeteo.hourly.time.map((time, i) => ({ time, temperature: openMeteo.hourly.temperature_2m[i] })),
    daily: openMeteo.daily.time.map((date, i) => ({
      date,
      high: openMeteo.daily.temperature_2m_max[i],
      low: openMeteo.daily.temperature_2m_min[i],
    })),
    timezone: openMeteo.timezone,
  };
}

function mergeLikeApp(base, kitData) {
  const seenH = new Set();
  const hourly = [...kitData.forecastHourly.hours.map((h) => ({ time: h.forecastStart })), ...base.hourly].filter((row) => !seenH.has(row.time) && seenH.add(row.time));
  const seenD = new Set();
  const daily = [...kitData.forecastDaily.days.map((d) => ({ date: d.forecastStart })), ...base.daily].filter(
    (row) => !seenD.has(String(row.date).slice(0, 10)) && seenD.add(String(row.date).slice(0, 10))
  );
  return { source: "weatherkit", current: adaptWeatherKitCurrent(kitData), hourly, daily, timezone: base.timezone };
}
import { adaptOpenMeteoCurrent, adaptOpenMeteoDaily, adaptOpenMeteoHourly } from "./openmeteo-adapters.js";

const CHICAGO = "America/Chicago";
// 1:45 AM CST Sun Dec 13, 2026 = 07:45Z Dec 13
const LATE_NIGHT = new Date("2026-12-13T07:45:00Z");
// 8:00 PM CST Sat Dec 12, 2026 = 02:00Z Dec 13
const EVENING = new Date("2026-12-13T02:00:00Z");

function hourlyFrom(startIso, count) {
  const start = Date.parse(startIso);
  return Array.from({ length: count }, (_, i) => ({
    forecastStart: new Date(start + i * 3600000).toISOString().replace(".000Z", "Z"),
    temperature: 5,
    precipitationChance: 0.1,
    conditionCode: "Cloudy",
  }));
}

function dailyFrom(startIso, count) {
  const start = Date.parse(startIso);
  return Array.from({ length: count }, (_, i) => ({
    forecastStart: new Date(start + i * 86400000).toISOString().replace(".000Z", "Z"),
    temperatureMax: 10 + i,
    temperatureMin: i,
    precipitationChance: 0.2,
    conditionCode: "Rain",
  }));
}

// Live-shaped WeatherKit payload: hourly begins 4 PM CST the previous day,
// daily begins 2026-12-13T00:00:00Z.
function kitPayload(dailyStart = "2026-12-13T00:00:00Z") {
  return {
    currentWeather: { temperature: 8, metadata: { units: "m" } },
    forecastHourly: { hours: hourlyFrom("2026-12-12T22:00:00Z", 250) },
    forecastDaily: { days: dailyFrom(dailyStart, 10) },
  };
}

function openMeteoPayload(timezone = CHICAGO) {
  const hours = Array.from({ length: 72 }, (_, i) => {
    const day = 12 + Math.floor(i / 24);
    const hour = i % 24;
    return "2026-12-" + String(day).padStart(2, "0") + "T" + String(hour).padStart(2, "0") + ":00";
  });
  return {
    timezone,
    utc_offset_seconds: -21600,
    current: { temperature_2m: 45, weather_code: 3 },
    hourly: {
      time: hours,
      temperature_2m: hours.map((_, i) => 40 + (i % 10)),
      precipitation_probability: hours.map(() => 10),
      weather_code: hours.map(() => 3),
    },
    daily: {
      time: ["2026-12-12", "2026-12-13", "2026-12-14", "2026-12-15"],
      temperature_2m_max: [50, 57, 61, 55],
      temperature_2m_min: [40, 46, 52, 41],
      weather_code: [3, 61, 63, 51],
      precipitation_probability_max: [10, 90, 80, 30],
    },
  };
}

test("late-night Central: WeatherKit hourly starts at the current hour, not 4 PM yesterday", () => {
  const rows = adaptWeatherKitHourly(kitPayload(), { now: LATE_NIGHT, timeZone: CHICAGO });
  assert.equal(rows[0].time, "2026-12-13T07:00:00Z");
  assert.equal(rows.length, 48);
  assert.ok(rows.every((row) => Date.parse(row.time) >= Date.parse("2026-12-13T07:00:00Z")));
});

test("late-night Central: WeatherKit daily starts on Sun Dec 13 and Now uses today's high/low", () => {
  const kit = kitPayload();
  const days = adaptWeatherKitDaily(kit, { now: LATE_NIGHT, timeZone: CHICAGO });
  assert.equal(days[0].date, "2026-12-13T00:00:00Z");
  assert.equal(formatDayLabel(days[0].date), "Sun, Dec 13");
  const current = adaptWeatherKitCurrent(kit, { now: LATE_NIGHT, timeZone: CHICAGO });
  assert.equal(Math.round(current.daily.temperature_2m_max[0]), 50);
  assert.equal(Math.round(current.daily.temperature_2m_min[0]), 32);
});

test("late-night Central: a daily list that still includes yesterday drops it", () => {
  const kit = kitPayload("2026-12-12T00:00:00Z");
  const days = adaptWeatherKitDaily(kit, { now: LATE_NIGHT, timeZone: CHICAGO });
  assert.equal(days[0].date, "2026-12-13T00:00:00Z");
  assert.equal(formatDayLabel(days[0].date), "Sun, Dec 13");
  const current = adaptWeatherKitCurrent(kit, { now: LATE_NIGHT, timeZone: CHICAGO });
  // second row is Dec 13 (temperatureMax 11 C)
  assert.equal(Math.round(current.daily.temperature_2m_max[0]), 52);
});

test("evening Central (UTC already Dec 13): keeps Saturday Dec 12 as today", () => {
  const kit = kitPayload("2026-12-12T00:00:00Z");
  const days = adaptWeatherKitDaily(kit, { now: EVENING, timeZone: CHICAGO });
  assert.equal(days[0].date, "2026-12-12T00:00:00Z");
  assert.equal(formatDayLabel(days[0].date), "Sat, Dec 12");
  const hours = adaptWeatherKitHourly(kit, { now: EVENING, timeZone: CHICAGO });
  assert.equal(hours[0].time, "2026-12-13T02:00:00Z");
  const current = adaptWeatherKitCurrent(kit, { now: EVENING, timeZone: CHICAGO });
  assert.equal(Math.round(current.daily.temperature_2m_max[0]), 50);
});

test("day labels do not shift back a day west of UTC", () => {
  assert.equal(formatDayLabel("2026-12-13T00:00:00Z"), "Sun, Dec 13");
  assert.equal(formatDayLabel("2026-12-13"), "Sun, Dec 13");
  assert.equal(forecastDayKey("2026-12-13T00:00:00Z"), "2026-12-13");
  assert.equal(localDayKey(LATE_NIGHT, CHICAGO), "2026-12-13");
  assert.equal(localDayKey(EVENING, CHICAGO), "2026-12-12");
});

test("Open-Meteo fallback: hourly keeps the current hour after :30 and daily starts today", () => {
  const late = openMeteoBundle(openMeteoPayload());
  const trimmedLate = trimForecastWindow(late, LATE_NIGHT);
  assert.equal(trimmedLate.hourly[0].time, "2026-12-13T01:00");
  assert.equal(trimmedLate.daily[0].date, "2026-12-13");

  const evening = trimForecastWindow(openMeteoBundle(openMeteoPayload()), EVENING);
  assert.equal(evening.hourly[0].time, "2026-12-12T20:00");
  assert.equal(evening.daily[0].date, "2026-12-12");
  // Open-Meteo "today" for Now high/low uses the location day key.
  assert.equal(localDayKey(EVENING, CHICAGO), "2026-12-12");
});

test("merged WeatherKit + Open-Meteo bundle is trimmed to the current hour and today", () => {
  const merged = mergeLikeApp(openMeteoBundle(openMeteoPayload()), kitPayload("2026-12-12T00:00:00Z"));
  const late = trimForecastWindow(merged, LATE_NIGHT);
  assert.equal(late.source, "weatherkit");
  assert.equal(late.hourly[0].time, "2026-12-13T07:00:00Z");
  assert.equal(late.daily[0].date, "2026-12-13T00:00:00Z");

  const evening = trimForecastWindow(merged, EVENING);
  assert.equal(evening.hourly[0].time, "2026-12-13T02:00:00Z");
  assert.equal(evening.daily[0].date, "2026-12-12T00:00:00Z");
});

test("hour helpers handle offset-less local times and half-hour zones", () => {
  assert.equal(new Date(startOfCurrentHour(LATE_NIGHT, CHICAGO)).toISOString(), "2026-12-13T07:00:00.000Z");
  assert.equal(new Date(forecastInstant("2026-12-13T01:00", CHICAGO)).toISOString(), "2026-12-13T07:00:00.000Z");
  // India is UTC+5:30; 1:45 AM there is 20:15Z the previous day, hour began 20:00Z? 01:00 IST = 19:30Z
  const india = new Date("2026-12-12T20:15:00Z");
  assert.equal(new Date(startOfCurrentHour(india, "Asia/Kolkata")).toISOString(), "2026-12-12T19:30:00.000Z");
  const rows = filterUpcomingHours([{ time: "2026-12-13T00:00:00Z" }, { time: "2026-12-13T07:00:00Z" }], LATE_NIGHT, CHICAGO);
  assert.deepEqual(rows.map((r) => r.time), ["2026-12-13T07:00:00Z"]);
  assert.deepEqual(
    filterUpcomingDays([{ date: "2026-12-12" }, { date: "2026-12-13" }], EVENING, CHICAGO).map((d) => d.date),
    ["2026-12-12", "2026-12-13"]
  );
});
