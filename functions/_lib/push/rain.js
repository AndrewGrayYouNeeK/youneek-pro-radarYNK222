import { planRainNotification } from "../../../src/lib/rainAlert.js";
import { createWeatherKitToken, isWeatherKitConfigured } from "../weatherkit.js";
import { pushConfig, sendRainSoonToDevice } from "./senders.js";
import { listDevices } from "./store.js";

// Remote "Rain starting in X min" pushes. Runs on its own cron (RAIN_CRON) so it has its own
// subrequest budget and never competes with the 2-minute warning cron.
export const RAIN_CRON = "*/5 * * * *";
export const RAIN_STATE_KEY = "rain-state";
const RAIN_STATE_TTL_SECONDS = 3 * 60 * 60;
const STATE_KEEP_MS = 2 * 60 * 60 * 1000;
const WEATHERKIT_BASE = "https://weatherkit.apple.com/api/v1/weather/en";
// Workers Free allows 50 subrequests per run: 1 KV list + 1 read + 1 write + cells + sends must fit.
const DEFAULT_MAX_CELLS = 10;
const DEFAULT_MAX_SENDS = 20;

function limit(value, fallback, max) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 1 ? Math.min(Math.floor(n), max) : fallback;
}

export function rainLimits(env = {}) {
  return { cells: limit(env.RAIN_MAX_CELLS, DEFAULT_MAX_CELLS, 200), sends: limit(env.RAIN_MAX_SENDS, DEFAULT_MAX_SENDS, 900) };
}

export function cellKey(cell) {
  return Number(cell.lat).toFixed(1) + "," + Number(cell.lon).toFixed(1);
}

async function readState(kv) {
  try {
    const value = JSON.parse((await kv.get(RAIN_STATE_KEY)) || "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

// Only the next-hour dataset, one request per ~11 km cell. The token is created once per run.
async function fetchNextHour(cell, token, fetchImpl) {
  const url = WEATHERKIT_BASE + "/" + cell.lat + "/" + cell.lon + "?dataSets=forecastNextHour&timezone=auto";
  const response = await fetchImpl(url, { headers: { Authorization: "Bearer " + token, Accept: "application/json" } });
  if (!response.ok) throw new Error("WeatherKit " + response.status);
  return (await response.json())?.forecastNextHour || null;
}

/**
 * One rain-soon tick. Safe with no KV, no WeatherKit, or no push secrets: sends nothing.
 * Only devices that switched on "Rain starting soon" are looked at. Cooldown per device is kept in KV.
 */
export async function runRainSoonCron(env = {}, { fetchImpl = fetch, now = Date.now(), log = () => {}, token = null } = {}) {
  const kv = env.PUSH_KV;
  const config = pushConfig(env);
  if (!kv) return { status: "no-kv", sent: 0 };
  if (!config.apns && !config.fcm) return { status: "no-secrets", sent: 0 };
  if (!token && !isWeatherKitConfigured(env)) return { status: "no-weatherkit", sent: 0 };

  const devices = (await listDevices(kv)).filter((device) => device.rainSoon && device.cell);
  if (!devices.length) return { status: "no-devices", sent: 0 };

  const byCell = new Map();
  for (const device of devices) {
    const key = cellKey(device.cell);
    if (!byCell.has(key)) byCell.set(key, { cell: device.cell, devices: [] });
    byCell.get(key).devices.push(device);
  }
  const limits = rainLimits(env);
  const all = [...byCell.entries()];
  // Rotate the start so cells past the cap still get their turn on later runs.
  const offset = Math.floor(now / (5 * 60 * 1000)) % all.length;
  const picked = [...all.slice(offset), ...all.slice(0, offset)].slice(0, limits.cells);

  const bearer = token || (await createWeatherKitToken(env));
  const state = await readState(kv);
  const forecasts = await Promise.all(
    picked.map(async ([key, group]) => {
      try {
        return [key, await fetchNextHour(group.cell, bearer, fetchImpl)];
      } catch {
        return [key, undefined];
      }
    })
  );

  const jobs = [];
  let skipped = 0;
  for (const [key, forecastNextHour] of forecasts) {
    if (forecastNextHour === undefined) continue;
    for (const device of byCell.get(key).devices) {
      const entry = state[device.key];
      const plan = planRainNotification({
        enabled: true,
        forecastNextHour,
        now,
        state: entry ? { notifiedAt: entry.at, startsAt: entry.s, cell: entry.c } : null,
        cell: key,
      });
      if (plan.send) jobs.push({ device, plan, key });
      else skipped += 1;
    }
  }

  let sent = 0;
  let failed = 0;
  const gone = new Set();
  const queue = jobs.slice(0, limits.sends);
  await Promise.all(
    queue.map(async ({ device, plan, key }) => {
      const result = await sendRainSoonToDevice(env, config, device, plan.detection, { fetchImpl, now });
      if (result.ok) {
        sent += 1;
        state[device.key] = { at: now, s: plan.nextState.startsAt, c: key };
      } else if (!result.skipped) failed += 1;
      if (result.gone) gone.add(device.key);
    })
  );
  for (const key of gone) {
    await kv.delete(key);
    delete state[key];
  }

  const live = new Set(devices.map((device) => device.key));
  let changed = sent > 0 || gone.size > 0;
  for (const key of Object.keys(state)) {
    if (!live.has(key) || now - Number(state[key]?.at) > STATE_KEEP_MS) {
      delete state[key];
      changed = true;
    }
  }
  if (changed) await kv.put(RAIN_STATE_KEY, JSON.stringify(state), { expirationTtl: RAIN_STATE_TTL_SECONDS });

  log("rain-soon: " + devices.length + " devices, " + picked.length + " cells, " + sent + " sent, " + failed + " failed, " + skipped + " no alert/cooldown");
  return { status: "ran", devices: devices.length, cells: picked.length, sent, failed, removed: gone.size, quiet: skipped, carriedOver: jobs.length - queue.length };
}
