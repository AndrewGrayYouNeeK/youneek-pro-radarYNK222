// "Rain starting in X minutes": pure detection + cooldown logic.
// No Capacitor, React, or storage imports, so the phone app, the Worker cron, and node --test all share it.
//
// Input is Apple WeatherKit's raw forecastNextHour block:
//   { minutes: [{ startTime, precipitationChance (0..1), precipitationIntensity (mm/hr) }, ...],
//     summary: [{ startTime, endTime, condition: "clear" | "rain" | "snow" | "sleet" | "hail" | "mixed" | "precipitation" }] }
// Missing, empty, or stale data never produces an alert.

export const RAIN_SOON_PREF_KEY = "pref_rainSoon";
export const RAIN_SOON_STATE_KEY = "rainSoonState_v1";
export const RAIN_SOON_PREF_EVENT = "ynk-prefs-changed";

/** Alert only when precipitation begins this many minutes from now (inclusive). */
export const MIN_LEAD_MINUTES = 1;
export const MAX_LEAD_MINUTES = 60;
/** It must be dry for the first minutes, otherwise it is already precipitating. */
export const DRY_LEAD_MINUTES = 2;
/** 0.1 mm/hr is the floor for measurable precipitation (drizzle and very light snow). */
export const MIN_INTENSITY_MM_HR = 0.1;
export const MIN_CHANCE_PERCENT = 50;
/** Light below this peak intensity (mm/hr); heavy at or above HEAVY. */
export const LIGHT_RAIN_MM_HR = 2.5;
export const HEAVY_RAIN_MM_HR = 7.6;
export const LIGHT_SNOW_MM_HR = 1;
/** The same incoming band keeps a predicted start within this many minutes between checks. */
export const SAME_BAND_TOLERANCE_MIN = 25;
/** Same band: stay quiet this long after a notification. */
export const BAND_COOLDOWN_MIN = 60;
/** Any band: never notify twice within this long at the same place. */
export const MIN_GAP_MIN = 45;

const MINUTE_MS = 60 * 1000;
const WET_RUN_FOR_INTENSITY = 10;

/** The pref is opt-in: only the literal string "true" (or boolean true) turns it on. */
export function isRainSoonEnabled(raw) {
  return raw === true || raw === "true";
}

export function readRainSoonEnabled(storage) {
  try {
    return isRainSoonEnabled(storage?.getItem(RAIN_SOON_PREF_KEY));
  } catch {
    return false;
  }
}

function chancePercent(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return null;
  return n <= 1 ? n * 100 : n;
}

function parseMinutes(forecastNextHour) {
  const list = forecastNextHour?.minutes;
  if (!Array.isArray(list)) return [];
  const rows = [];
  for (const minute of list) {
    const at = Date.parse(minute?.startTime ?? minute?.time);
    if (!Number.isFinite(at)) continue;
    const intensity = Number(minute?.precipitationIntensity ?? minute?.intensity);
    const chance = chancePercent(minute?.precipitationChance ?? minute?.chance);
    const rate = Number.isFinite(intensity) && intensity > 0 ? intensity : 0;
    const wet = rate >= MIN_INTENSITY_MM_HR && (chance === null || chance >= MIN_CHANCE_PERCENT);
    rows.push({ at, intensity: rate, chance, wet });
  }
  return rows.sort((a, b) => a.at - b.at);
}

const TYPES = new Set(["rain", "snow", "sleet", "hail", "mixed", "precipitation"]);

function normalizeType(value) {
  const type = String(value || "").toLowerCase();
  return TYPES.has(type) ? type : null;
}

function typeAt(forecastNextHour, at) {
  const summary = Array.isArray(forecastNextHour?.summary) ? forecastNextHour.summary : [];
  const wetPeriods = summary
    .map((period) => ({
      type: normalizeType(period?.condition),
      start: Date.parse(period?.startTime),
      end: Date.parse(period?.endTime),
    }))
    .filter((period) => period.type && Number.isFinite(period.start));
  const covering = wetPeriods.find((period) => at >= period.start - MINUTE_MS && (!Number.isFinite(period.end) || at < period.end));
  return (covering || wetPeriods.find((period) => period.start >= at - MINUTE_MS) || {}).type || "precipitation";
}

/** "Rain", "Light rain", "Heavy rain", "Snow", "Light snow", "Sleet", "Wintry mix", "Hail", "Precipitation". */
export function precipitationLabel(type, peakIntensity = 0) {
  switch (type) {
    case "rain":
      if (peakIntensity >= HEAVY_RAIN_MM_HR) return "Heavy rain";
      return peakIntensity < LIGHT_RAIN_MM_HR ? "Light rain" : "Rain";
    case "snow":
      return peakIntensity < LIGHT_SNOW_MM_HR ? "Light snow" : "Snow";
    case "sleet":
      return "Sleet";
    case "mixed":
      return "Wintry mix";
    case "hail":
      return "Hail";
    default:
      return "Precipitation";
  }
}

export function minutesText(minutes) {
  return minutes === 1 ? "1 min" : minutes + " min";
}

function noAlert(reason) {
  return { alert: false, reason };
}

/**
 * Is it dry now and measurably wet within the hour?
 * reason when alert is false: "no-data" | "stale" | "already-wet" | "dry" | "outside-window".
 */
export function detectRainStart({ forecastNextHour, now = Date.now(), placeName = "" } = {}) {
  const rows = parseMinutes(forecastNextHour);
  if (!rows.length) return noAlert("no-data");
  const ahead = rows.filter((row) => row.at >= now - MINUTE_MS);
  if (!ahead.length) return noAlert("stale");

  const dryUntil = now + DRY_LEAD_MINUTES * MINUTE_MS;
  const lead = ahead.filter((row) => row.at < dryUntil);
  // The first minutes must be present to prove it is dry now; otherwise stay quiet.
  if (!lead.length) return noAlert("no-data");
  if (lead.some((row) => row.wet)) return noAlert("already-wet");

  const index = ahead.findIndex((row, i) => {
    if (!row.wet || row.at < dryUntil) return false;
    // One wet minute followed by a dry one is noise. The last minute of the series counts on its own.
    return i === ahead.length - 1 || ahead[i + 1].wet;
  });
  if (index === -1) return noAlert("dry");

  const start = ahead[index];
  const minutes = Math.round((start.at - now) / MINUTE_MS);
  if (minutes < MIN_LEAD_MINUTES || minutes > MAX_LEAD_MINUTES) return noAlert("outside-window");

  let peak = 0;
  for (let i = index; i < ahead.length && ahead[i].wet && i < index + WET_RUN_FOR_INTENSITY; i += 1) {
    peak = Math.max(peak, ahead[i].intensity);
  }
  const type = typeAt(forecastNextHour, start.at);
  const label = precipitationLabel(type, peak);
  const place = String(placeName || "").trim();
  const headline = label + " starting in " + minutesText(minutes);
  return {
    alert: true,
    reason: "rain-soon",
    minutes,
    startsAt: start.at,
    type,
    label,
    peakIntensity: peak,
    title: headline,
    body: (place ? "Near " + place + ". " : "") + "Tap for the live radar.",
    message: place ? headline + " near " + place : headline,
  };
}

function validState(state) {
  return state && Number.isFinite(state.notifiedAt) && Number.isFinite(state.startsAt) ? state : null;
}

/**
 * Should this detection notify, given what was sent last at this place?
 * state: { notifiedAt, startsAt, cell } of the previous notification (or null).
 */
export function cooldownDecision(state, detection, { now = Date.now(), cell = null } = {}) {
  const previous = validState(state);
  if (!previous || !detection?.alert) return { send: Boolean(detection?.alert), reason: detection?.alert ? "first" : "no-alert" };
  if (previous.cell && cell && previous.cell !== cell) return { send: true, reason: "new-place" };
  const age = now - previous.notifiedAt;
  if (age < 0 || age >= BAND_COOLDOWN_MIN * MINUTE_MS) return { send: true, reason: "cooldown-over" };
  if (Math.abs(detection.startsAt - previous.startsAt) <= SAME_BAND_TOLERANCE_MIN * MINUTE_MS) {
    return { send: false, reason: "same-band" };
  }
  if (age < MIN_GAP_MIN * MINUTE_MS) return { send: false, reason: "min-gap" };
  return { send: true, reason: "new-band" };
}

export function rememberNotification(detection, { now = Date.now(), cell = null } = {}) {
  return { notifiedAt: now, startsAt: detection.startsAt, cell: cell || null };
}

export function parseState(raw) {
  try {
    const value = typeof raw === "string" ? JSON.parse(raw) : raw;
    return validState(value);
  } catch {
    return null;
  }
}

/**
 * One decision for one place: preference gate, detection, cooldown.
 * Returns { send, reason, detection, nextState }. nextState only changes when send is true.
 */
export function planRainNotification({ enabled = false, forecastNextHour, now = Date.now(), placeName = "", state = null, cell = null } = {}) {
  if (!enabled) return { send: false, reason: "disabled", detection: null, nextState: state };
  const detection = detectRainStart({ forecastNextHour, now, placeName });
  if (!detection.alert) return { send: false, reason: detection.reason, detection, nextState: state };
  const decision = cooldownDecision(state, detection, { now, cell });
  return {
    send: decision.send,
    reason: decision.reason,
    detection,
    nextState: decision.send ? rememberNotification(detection, { now, cell }) : state,
  };
}
