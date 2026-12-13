// Calendar-day and hour helpers for forecasts.
//
// WeatherKit timestamps are UTC instants. Its daily rows are stamped at
// 00:00:00Z of the forecast's calendar day (even when the day was rolled up in
// a local timezone), so 2026-12-13T00:00:00Z means "Sunday, Dec 13" even though
// that instant is Saturday evening in US timezones. Open-Meteo (timezone=auto)
// returns plain local dates ("2026-12-13") and local wall-clock hours
// ("2026-12-13T05:00") with no offset.

export function isValidTimeZone(timeZone) {
  if (typeof timeZone !== "string" || !timeZone || timeZone.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

export function deviceTimeZone() {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return isValidTimeZone(zone) ? zone : undefined;
  } catch {
    return undefined;
  }
}

function pad(value) {
  return String(value).padStart(2, "0");
}

function zonedParts(date, timeZone) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date);
  const out = {};
  for (const part of parts) out[part.type] = part.value;
  if (out.hour === "24") out.hour = "00";
  return out;
}

/** Calendar day (YYYY-MM-DD) of an instant in a timezone (device zone by default). */
export function localDayKey(now = new Date(), timeZone) {
  const date = now instanceof Date ? now : new Date(now);
  const zone = isValidTimeZone(timeZone) ? timeZone : undefined;
  if (!zone) {
    return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate());
  }
  const parts = zonedParts(date, zone);
  return parts.year + "-" + parts.month + "-" + parts.day;
}

function utcDayKey(date) {
  return date.getUTCFullYear() + "-" + pad(date.getUTCMonth() + 1) + "-" + pad(date.getUTCDate());
}

function isUtcMidnight(text) {
  return /T00:00(?::00(?:\.0+)?)?(?:Z|\+00:?00)$/i.test(text);
}

/**
 * Calendar day a forecast row belongs to.
 * - "YYYY-MM-DD" (Open-Meteo) is already a local calendar day.
 * - WeatherKit daily rows stamped at UTC midnight carry their calendar day in the UTC date.
 * - Anything else keeps the leading date, as before.
 */
export function forecastDayKey(value) {
  const text = String(value || "").trim();
  if (!text) return "";
  const match = text.match(/^(\d{4}-\d{2}-\d{2})/);
  if (!match) return "";
  if (isUtcMidnight(text)) {
    const stamp = Date.parse(text);
    if (Number.isFinite(stamp)) return utcDayKey(new Date(stamp));
  }
  return match[1];
}

export function filterUpcomingDays(days = [], now = new Date(), timeZone) {
  const today = localDayKey(now, timeZone);
  return (days || []).filter((day) => {
    const key = forecastDayKey(day?.date || day?.forecastStart);
    return Boolean(key) && key >= today;
  });
}

/** Index of today's row (first row on/after today), or 0 when none match. */
export function todayIndex(days = [], getValue = (day) => day?.date ?? day?.forecastStart, now = new Date(), timeZone) {
  const today = localDayKey(now, timeZone);
  const index = (days || []).findIndex((day) => {
    const key = forecastDayKey(getValue(day));
    return Boolean(key) && key >= today;
  });
  return index >= 0 ? index : 0;
}

/** Instant (ms) when the current hour began, in the given (or device) timezone. */
export function startOfCurrentHour(now = new Date(), timeZone) {
  const date = now instanceof Date ? now : new Date(now);
  const ms = date.getTime();
  if (isValidTimeZone(timeZone)) {
    const parts = zonedParts(date, timeZone);
    return ms - (Number(parts.minute) * 60 + Number(parts.second)) * 1000 - date.getMilliseconds();
  }
  const start = new Date(ms);
  start.setMinutes(0, 0, 0);
  return start.getTime();
}

function zoneOffsetMs(utcMs, timeZone) {
  const parts = zonedParts(new Date(utcMs), timeZone);
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second)
  );
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

/** Parse a forecast hour. Offset-less wall-clock times are read in timeZone when given. */
export function forecastInstant(value, timeZone) {
  const text = String(value || "").trim();
  if (!text) return NaN;
  if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(text)) return Date.parse(text);
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (match && isValidTimeZone(timeZone)) {
    const wall = Date.UTC(+match[1], +match[2] - 1, +match[3], +match[4], +match[5], +(match[6] || 0));
    let utc = wall - zoneOffsetMs(wall, timeZone);
    utc = wall - zoneOffsetMs(utc, timeZone);
    return utc;
  }
  return Date.parse(text);
}

/** Drop hours that began before the current hour, keeping the current hour. */
export function filterUpcomingHours(rows = [], now = new Date(), timeZone, limit = Infinity) {
  const start = startOfCurrentHour(now, timeZone);
  return (rows || [])
    .filter((row) => {
      const stamp = forecastInstant(row?.time ?? row?.forecastStart, timeZone);
      return Number.isFinite(stamp) && stamp >= start;
    })
    .slice(0, limit);
}

// Final guard for every source and for cached snapshots: hourly starts at the
// current hour and daily starts today in the location's timezone.
export function trimForecastWindow(bundle, now = new Date()) {
  if (!bundle) return bundle;
  const timeZone = isValidTimeZone(bundle.timezone) ? bundle.timezone : deviceTimeZone();
  return {
    ...bundle,
    timezone: timeZone,
    hourly: filterUpcomingHours(bundle.hourly || [], now, timeZone),
    daily: filterUpcomingDays(bundle.daily || [], now, timeZone),
  };
}
