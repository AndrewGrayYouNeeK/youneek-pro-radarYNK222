import assert from "node:assert/strict";
import test from "node:test";
import { fetchWeatherKit, normalizeTimeZone } from "./weatherkit.js";

const ENV = {
  WEATHERKIT_TEAM_ID: "TEAM",
  WEATHERKIT_KEY_ID: "KEY",
  WEATHERKIT_SERVICE_ID: "service",
  WEATHERKIT_PRIVATE_KEY: "not-used",
};

function mockFetch({ openMeteoTimeZone } = {}) {
  const calls = [];
  const fetchImpl = async (url) => {
    const href = String(url);
    calls.push(href);
    if (href.includes("api.weather.gov/points")) {
      return { ok: true, json: async () => ({}) };
    }
    if (href.includes("api.open-meteo.com")) {
      if (!openMeteoTimeZone) return { ok: false, status: 500, json: async () => ({}) };
      return { ok: true, json: async () => ({ timezone: openMeteoTimeZone }) };
    }
    if (href.includes("/availability/")) {
      return { ok: true, json: async () => ["currentWeather", "forecastHourly", "forecastDaily"] };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true }), text: async () => "" };
  };
  return { fetchImpl, calls };
}

function weatherTimeZone(calls) {
  const href = calls.find((url) => url.includes("/api/v1/weather/"));
  return new URL(href).searchParams.get("timezone");
}

test("normalizeTimeZone accepts IANA names and rejects junk", () => {
  assert.equal(normalizeTimeZone("America/Chicago"), "America/Chicago");
  assert.equal(normalizeTimeZone(" America/Chicago "), "America/Chicago");
  assert.equal(normalizeTimeZone("Etc/UTC"), "Etc/UTC");
  assert.equal(normalizeTimeZone("auto"), "");
  assert.equal(normalizeTimeZone("Not/AZone"), "");
  assert.equal(normalizeTimeZone("<script>"), "");
  assert.equal(normalizeTimeZone(""), "");
  assert.equal(normalizeTimeZone(null), "");
  assert.equal(normalizeTimeZone("A".repeat(80)), "");
});

test("WeatherKit gets the location timezone from Open-Meteo for a US point", async () => {
  const { fetchImpl, calls } = mockFetch({ openMeteoTimeZone: "America/Chicago" });
  await fetchWeatherKit(ENV, 37.1, -85.31, { token: "t", fetchImpl, timezone: "America/New_York" });
  assert.equal(weatherTimeZone(calls), "America/Chicago");
});

test("WeatherKit falls back to the validated client timezone outside Open-Meteo coverage", async () => {
  const { fetchImpl, calls } = mockFetch({});
  await fetchWeatherKit(ENV, 51.5, -0.12, { token: "t", fetchImpl, timezone: "Europe/London", country: "GB" });
  assert.equal(weatherTimeZone(calls), "Europe/London");
});

test("WeatherKit uses Open-Meteo timezone when the location timezone is unavailable", async () => {
  const { fetchImpl, calls } = mockFetch({ openMeteoTimeZone: "Asia/Tokyo" });
  await fetchWeatherKit(ENV, 35.68, 139.69, { token: "t", fetchImpl, timezone: "auto", country: "JP" });
  assert.equal(weatherTimeZone(calls), "Asia/Tokyo");
});

test("an invalid client timezone is ignored", async () => {
  const { fetchImpl, calls } = mockFetch({ openMeteoTimeZone: "Europe/Paris" });
  await fetchWeatherKit(ENV, 48.85, 2.35, { token: "t", fetchImpl, timezone: "Mars/Base", country: "FR" });
  assert.equal(weatherTimeZone(calls), "Europe/Paris");
});
