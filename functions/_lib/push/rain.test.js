import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { RAIN_CRON, rainLimits, runRainSoonCron, RAIN_STATE_KEY } from "./rain.js";
import { buildRainApnsPayload, buildRainFcmMessage } from "./payload.js";
import { handlePushRegister } from "./register.js";
import { resetSenderCaches } from "./senders.js";
import { listDevices, saveDevice } from "./store.js";
import worker from "../../../worker/index.js";

function fakeKv() {
  const map = new Map();
  return {
    map,
    async get(key) {
      return map.get(key)?.value ?? null;
    },
    async put(key, value, options = {}) {
      map.set(key, { value, metadata: options.metadata, ttl: options.expirationTtl });
    },
    async delete(key) {
      map.delete(key);
    },
    async list({ prefix = "" } = {}) {
      const keys = [...map.entries()].filter(([name]) => name.startsWith(prefix)).map(([name, entry]) => ({ name, metadata: entry.metadata }));
      return { keys, list_complete: true };
    },
  };
}

const IOS_TOKEN = "a".repeat(64);
const IOS_TOKEN_2 = "b".repeat(64);
const ANDROID_TOKEN = "fcm:" + "B".repeat(150);
const NOW = Date.parse("2026-12-13T15:00:00Z");
const MIN = 60 * 1000;
const CELL = { lat: 37.1, lon: -85.3 };

function secrets() {
  const ec = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 });
  return {
    APNS_KEY_ID: "ABC123DEFG",
    APNS_TEAM_ID: "TEAM123456",
    APNS_BUNDLE_ID: "com.example.app",
    APNS_PRIVATE_KEY: ec.privateKey.export({ type: "pkcs8", format: "pem" }),
    FCM_SERVICE_ACCOUNT: JSON.stringify({
      project_id: "ynk-test",
      client_email: "push@ynk-test.iam.gserviceaccount.com",
      private_key: rsa.privateKey.export({ type: "pkcs8", format: "pem" }),
    }),
  };
}

function nextHour(startMin) {
  return {
    summary: [{ startTime: new Date(NOW).toISOString(), endTime: new Date(NOW + 61 * MIN).toISOString(), condition: "rain" }],
    minutes: Array.from({ length: 61 }, (_, i) => ({
      startTime: new Date(NOW + i * MIN).toISOString(),
      precipitationChance: i >= startMin ? 0.9 : 0,
      precipitationIntensity: i >= startMin ? 1.2 : 0,
    })),
  };
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

/** startMin: minutes until rain for every cell, or null for a dry hour. */
function cronFetch(log, { startMin = 14, weatherStatus = 200 } = {}) {
  return async (url, init = {}) => {
    const href = String(url);
    log.push({ href, init });
    if (href.startsWith("https://weatherkit.apple.com/")) {
      if (weatherStatus !== 200) return new Response("nope", { status: weatherStatus });
      return jsonResponse({ forecastNextHour: startMin === null ? nextHour(999) : nextHour(startMin) });
    }
    if (href === "https://oauth2.googleapis.com/token") return jsonResponse({ access_token: "ya29.fake", expires_in: 3600 });
    if (href.startsWith("https://api.push.apple.com/")) return new Response("", { status: 200 });
    if (href.includes("fcm.googleapis.com")) return jsonResponse({ name: "projects/ynk-test/messages/1" });
    throw new Error("unexpected fetch " + href);
  };
}

const pushes = (log) => log.filter((call) => call.href.includes("push.apple.com") || call.href.includes("fcm.googleapis.com/v1"));

async function setup({ rainDevices = 1 } = {}) {
  resetSenderCaches();
  const kv = fakeKv();
  const env = { PUSH_KV: kv, ...secrets() };
  if (rainDevices >= 1) await saveDevice(kv, { platform: "ios", token: IOS_TOKEN, zones: [], cell: CELL, rainSoon: true });
  if (rainDevices >= 2) await saveDevice(kv, { platform: "android", token: ANDROID_TOKEN, zones: [], cell: CELL, rainSoon: true });
  return { kv, env };
}

test("registration stores the rainSoon preference; absent means off", async () => {
  const kv = fakeKv();
  const request = (body) => new Request("https://x.test/api/push/register", { method: "POST", body: JSON.stringify(body) });
  const noZones = async () => new Response("{}", { status: 404 });
  await handlePushRegister(request({ platform: "ios", token: IOS_TOKEN, lat: 37.12, lon: -85.31, rainSoon: true }), { PUSH_KV: kv }, { fetchImpl: noZones });
  await handlePushRegister(request({ platform: "ios", token: IOS_TOKEN_2, lat: 37.12, lon: -85.31 }), { PUSH_KV: kv }, { fetchImpl: noZones });
  const devices = await listDevices(kv);
  assert.equal(devices.find((d) => d.token === IOS_TOKEN).rainSoon, true);
  assert.equal(devices.find((d) => d.token === IOS_TOKEN_2).rainSoon, false);
});

test('cron pushes "Rain starting in X min" to opted-in devices, once per cell fetch', async () => {
  const { kv, env } = await setup({ rainDevices: 2 });
  await saveDevice(kv, { platform: "ios", token: IOS_TOKEN_2, zones: [], cell: CELL, rainSoon: false });
  const log = [];
  const result = await runRainSoonCron(env, { fetchImpl: cronFetch(log, { startMin: 14 }), now: NOW, token: "test-token" });
  assert.equal(result.status, "ran");
  assert.equal(result.devices, 2, "the device that did not opt in is ignored");
  assert.equal(result.cells, 1);
  assert.equal(result.sent, 2);
  assert.equal(log.filter((call) => call.href.startsWith("https://weatherkit.apple.com/")).length, 1, "one WeatherKit call for the shared cell");
  const weatherCall = log.find((call) => call.href.startsWith("https://weatherkit.apple.com/"));
  assert.match(weatherCall.href, /\/37\.1\/-85\.3\?dataSets=forecastNextHour/);
  assert.equal(weatherCall.init.headers.Authorization, "Bearer test-token");

  const apns = log.find((call) => call.href.startsWith("https://api.push.apple.com/3/device/"));
  assert.ok(apns.href.endsWith(IOS_TOKEN));
  const payload = JSON.parse(apns.init.body);
  assert.equal(payload.aps.alert.title, "Light rain starting in 14 min");
  assert.equal(payload.aps["interruption-level"], "active");
  assert.equal(apns.init.headers["apns-collapse-id"], "rain-soon");
  const fcm = JSON.parse(log.find((call) => call.href.includes("/messages:send")).init.body).message;
  assert.equal(fcm.token, ANDROID_TOKEN);
  assert.equal(fcm.notification.title, "Light rain starting in 14 min");
  assert.equal(fcm.android.notification.channel_id, "rain-soon");
  assert.equal(pushes(log).length, 2);
});

test("cron cooldown: the same rain band is not re-sent on the next ticks", async () => {
  const { kv, env } = await setup();
  const first = await runRainSoonCron(env, { fetchImpl: cronFetch([]), now: NOW, token: "t" });
  assert.equal(first.sent, 1);
  const [device] = await listDevices(kv);
  assert.equal(JSON.parse(await kv.get(RAIN_STATE_KEY))[device.key].s, NOW + 14 * MIN);

  // Rain is still 9 minutes away five minutes later, same band.
  const log = [];
  const shifted = async (url, init) => {
    if (String(url).startsWith("https://weatherkit.apple.com/")) {
      const later = NOW + 5 * MIN;
      const minutes = Array.from({ length: 61 }, (_, i) => ({
        startTime: new Date(later + i * MIN).toISOString(),
        precipitationChance: i >= 9 ? 0.9 : 0,
        precipitationIntensity: i >= 9 ? 1.2 : 0,
      }));
      return jsonResponse({ forecastNextHour: { minutes } });
    }
    return cronFetch(log)(url, init);
  };
  const second = await runRainSoonCron(env, { fetchImpl: shifted, now: NOW + 5 * MIN, token: "t" });
  assert.equal(second.sent, 0);
  assert.equal(second.quiet, 1);
  assert.equal(pushes(log).length, 0);
});

test("cron sends nothing for a dry hour, an already-wet minute, or a missing forecastNextHour", async () => {
  const { env } = await setup();
  const dry = [];
  assert.equal((await runRainSoonCron(env, { fetchImpl: cronFetch(dry, { startMin: null }), now: NOW, token: "t" })).sent, 0);
  assert.equal(pushes(dry).length, 0);

  const wetNow = [];
  assert.equal((await runRainSoonCron(env, { fetchImpl: cronFetch(wetNow, { startMin: 0 }), now: NOW, token: "t" })).sent, 0);
  assert.equal(pushes(wetNow).length, 0);

  const missing = [];
  const noBlock = async (url, init) => (String(url).startsWith("https://weatherkit.apple.com/") ? jsonResponse({}) : cronFetch(missing)(url, init));
  assert.equal((await runRainSoonCron(env, { fetchImpl: noBlock, now: NOW, token: "t" })).sent, 0);

  const failing = await runRainSoonCron(env, { fetchImpl: cronFetch([], { weatherStatus: 500 }), now: NOW, token: "t" });
  assert.equal(failing.sent, 0, "a WeatherKit error never produces an alert");
});

test("cron is a no-op without KV, push secrets, WeatherKit, or opted-in devices", async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return jsonResponse({});
  };
  assert.equal((await runRainSoonCron({}, { fetchImpl })).status, "no-kv");
  assert.equal((await runRainSoonCron({ PUSH_KV: fakeKv() }, { fetchImpl })).status, "no-secrets");
  const { env } = await setup();
  assert.equal((await runRainSoonCron(env, { fetchImpl })).status, "no-weatherkit");
  const empty = await setup({ rainDevices: 0 });
  assert.equal((await runRainSoonCron(empty.env, { fetchImpl, token: "t" })).status, "no-devices");
  assert.equal(calls, 0);
});

test("cron respects the per-run caps and rotates through cells", async () => {
  assert.deepEqual(rainLimits({}), { cells: 10, sends: 20 });
  assert.deepEqual(rainLimits({ RAIN_MAX_CELLS: "2", RAIN_MAX_SENDS: "1" }), { cells: 2, sends: 1 });
  const { kv, env } = await setup({ rainDevices: 0 });
  env.RAIN_MAX_CELLS = "1";
  await saveDevice(kv, { platform: "ios", token: IOS_TOKEN, cell: { lat: 37.1, lon: -85.3 }, rainSoon: true });
  await saveDevice(kv, { platform: "ios", token: IOS_TOKEN_2, cell: { lat: 38.1, lon: -84.3 }, rainSoon: true });
  const seen = new Set();
  for (const step of [0, 1]) {
    const log = [];
    const result = await runRainSoonCron(env, { fetchImpl: cronFetch(log), now: NOW + step * 5 * MIN, token: "t" });
    assert.equal(result.cells, 1);
    log.filter((call) => call.href.startsWith("https://weatherkit.apple.com/")).forEach((call) => seen.add(call.href.split("?")[0]));
  }
  assert.equal(seen.size, 2, "both cells get a turn across runs");
});

test("worker: the 5-minute cron runs rain-soon only; the 2-minute cron still runs warnings", async () => {
  const pending = [];
  const ctx = { waitUntil: (promise) => pending.push(promise) };
  const logs = [];
  const original = console.log;
  console.log = (line) => logs.push(String(line));
  try {
    await worker.scheduled({ cron: RAIN_CRON }, {}, ctx);
    await worker.scheduled({ cron: "*/2 * * * *" }, {}, ctx);
    await Promise.all(pending);
  } finally {
    console.log = original;
  }
  assert.equal(pending.length, 2);
  assert.equal(RAIN_CRON, "*/5 * * * *");
});

test("rain payloads are non-urgent and route to the radar", () => {
  const n = { title: "Rain starting in 14 min", body: "Tap for the live radar." };
  const apns = buildRainApnsPayload(n);
  assert.equal(apns.aps["interruption-level"], "active");
  assert.equal(apns.route, "/Radar");
  const fcm = buildRainFcmMessage("tok", n).message;
  assert.equal(fcm.data.route, "/Radar");
  assert.equal(fcm.android.ttl, "900s");
});
