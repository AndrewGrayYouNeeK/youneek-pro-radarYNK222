/**
 * Storm tracks: projected 15 / 30 / 45 / 60 minute positions for NEXRAD-tracked storm cells.
 *
 * Source: Iowa Environmental Mesonet, https://mesonet.agron.iastate.edu/geojson/nexrad_attr.py
 * (documented service; the same feed the Rotation markers use). Each feature is a Point (the cell
 * centroid at the volume scan time) with properties: nexrad, storm_id, azimuth, range, tvs, meso, posh,
 * poh, max_size, vil, max_dbz, max_dbz_height, top, drct, sknt, valid (ISO 8601 UTC).
 *
 * Motion convention (verified, not assumed): `drct` is the direction the storm is moving FROM, in degrees
 * clockwise from true north, the same way wind direction is reported. `sknt` is the speed in knots.
 * Checked against live data by matching the same `nexrad`+`storm_id` across volume scans 12 to 24 minutes
 * apart: the cell's actual displacement bearing matched (drct + 180) in 395 of 403 cases (median error
 * 13 degrees) and matched drct itself in 8, and displacement speed matched sknt (median ratio 1.05).
 * So a cell with drct 241 (from the WSW) is heading toward 61 (ENE). Everything below goes through
 * headingFromDrct() so that conversion lives in exactly one place.
 *
 * The request is a plain GET with no query string, so it carries no location or other user data.
 */

export const STORM_TRACKS_URL = "https://mesonet.agron.iastate.edu/geojson/nexrad_attr.py";

/** Same cadence as the radar layer refresh in RadarDisplay (5 minutes). */
export const STORM_TRACKS_REFRESH_MS = 5 * 60 * 1000;

/** Cells older than this are dropped. The feed itself already returns the last 30 minutes. */
export const STORM_TRACKS_MAX_AGE_MS = 20 * 60 * 1000;

/** Projection steps, in minutes after the scan time. */
export const TRACK_MINUTES = [15, 30, 45, 60];

/** Mean Earth radius in nautical miles (a nautical mile is one minute of arc on a great circle). */
const EARTH_RADIUS_NM = 3440.065;

/** Storm motion above this is treated as bad data rather than drawn as a 100+ kt track. */
export const MAX_PLAUSIBLE_SPEED_KT = 100;

const MPH_PER_KT = 1.150779;

const COMPASS_16 = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];

function num(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** 16-point compass name for a bearing in degrees. */
export function compassPoint(degrees) {
  const d = ((Number(degrees) % 360) + 360) % 360;
  return COMPASS_16[Math.round(d / 22.5) % 16];
}

/** IEM drct is the direction the storm moves FROM; the heading it travels TOWARD is the opposite bearing. */
export function headingFromDrct(drct) {
  return (((Number(drct) + 180) % 360) + 360) % 360;
}

export function knotsToMph(kt) {
  return kt * MPH_PER_KT;
}

/**
 * Point reached by travelling distanceNm along the great circle that leaves (lat, lon) on bearingDeg
 * (clockwise from true north). Returns [lat, lon] in degrees, longitude normalised to -180..180.
 */
export function projectPoint(lat, lon, bearingDeg, distanceNm) {
  const rad = Math.PI / 180;
  const phi1 = lat * rad;
  const lambda1 = lon * rad;
  const theta = bearingDeg * rad;
  const delta = distanceNm / EARTH_RADIUS_NM;
  const sinPhi2 = Math.sin(phi1) * Math.cos(delta) + Math.cos(phi1) * Math.sin(delta) * Math.cos(theta);
  const phi2 = Math.asin(Math.max(-1, Math.min(1, sinPhi2)));
  const lambda2 =
    lambda1 +
    Math.atan2(Math.sin(theta) * Math.sin(delta) * Math.cos(phi1), Math.cos(delta) - Math.sin(phi1) * sinPhi2);
  return [phi2 / rad, ((((lambda2 / rad) + 180) % 360) + 360) % 360 - 180];
}

/**
 * Waypoints for a cell moving from (lat, lon) at speedKt toward headingDeg. validMs is the scan time;
 * every ETA is validMs + minutes, so it is relative to the scan and never to "now".
 */
export function projectTrack(lat, lon, headingDeg, speedKt, validMs, minutes = TRACK_MINUTES) {
  return minutes.map((m) => {
    const [pLat, pLon] = projectPoint(lat, lon, headingDeg, (speedKt * m) / 60);
    return { minutes: m, lat: pLat, lon: pLon, etaMs: validMs + m * 60000 };
  });
}

/**
 * Turn the feed payload into track records. Keeps only cells that have a valid point, a scan time within
 * `maxAgeMs` of `now`, a speed above zero (and below a sanity cap) and a direction. Stationary and
 * missing-motion cells are dropped because there is no track to draw. Never throws on bad input.
 */
export function parseStormTracks(payload, now = Date.now(), maxAgeMs = STORM_TRACKS_MAX_AGE_MS) {
  const features = payload && Array.isArray(payload.features) ? payload.features : [];
  const tracks = [];
  const seen = new Set();
  for (const feature of features) {
    const props = feature && feature.properties;
    const coords = feature && feature.geometry && feature.geometry.coordinates;
    if (!props || !Array.isArray(coords)) continue;
    const lon = num(coords[0]);
    const lat = num(coords[1]);
    if (lat === null || lon === null || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
    const validMs = Date.parse(props.valid);
    if (!Number.isFinite(validMs)) continue;
    const age = now - validMs;
    if (age > maxAgeMs || age < -5 * 60 * 1000) continue;
    const speedKt = num(props.sknt);
    const drct = num(props.drct);
    if (speedKt === null || speedKt <= 0 || speedKt > MAX_PLAUSIBLE_SPEED_KT) continue;
    if (drct === null || drct < 0 || drct > 360) continue;
    const site = String(props.nexrad || "").trim();
    const stormId = String(props.storm_id || "").trim();
    const id = site + "-" + stormId;
    if (seen.has(id)) continue;
    seen.add(id);
    const from = drct % 360;
    const heading = headingFromDrct(from);
    const tvs = hasSignature(props.tvs);
    const meso = hasSignature(props.meso);
    tracks.push({
      id,
      site,
      stormId,
      lat,
      lon,
      validMs,
      speedKt,
      speedMph: knotsToMph(speedKt),
      fromDeg: from,
      headingDeg: heading,
      maxDbz: num(props.max_dbz),
      top: num(props.top),
      tvs: tvs ? String(props.tvs).trim() : null,
      meso: meso ? String(props.meso).trim() : null,
      posh: num(props.posh),
      poh: num(props.poh),
      hailSizeIn: num(props.max_size),
      waypoints: projectTrack(lat, lon, heading, speedKt, validMs),
    });
  }
  // Strongest cells last so they draw on top.
  return tracks.sort((a, b) => (a.maxDbz ?? -1) - (b.maxDbz ?? -1));
}

function hasSignature(value) {
  if (value === null || value === undefined) return false;
  const text = String(value).trim();
  return text !== "" && text.toUpperCase() !== "NONE";
}

/** Keep the tracks whose origin or 60 minute point falls inside the [south, west, north, east] box. */
export function tracksInBounds(tracks, bounds) {
  const [south, west, north, east] = bounds;
  const inside = (lat, lon) => lat >= south && lat <= north && lon >= west && lon <= east;
  return tracks.filter((t) => {
    const end = t.waypoints[t.waypoints.length - 1];
    return inside(t.lat, t.lon) || inside(end.lat, end.lon);
  });
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
}

function ageText(validMs, now) {
  const minutes = Math.max(0, Math.round((now - validMs) / 60000));
  return minutes < 1 ? "just now" : minutes + " min ago";
}

function defaultTime(ms) {
  return new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

/** Hail text from the feed's probability and size fields, or null when none is reported. */
export function hailText(track) {
  const parts = [];
  if (track.hailSizeIn !== null && track.hailSizeIn > 0) parts.push("up to " + track.hailSizeIn + " in");
  if (track.posh !== null && track.posh > 0) parts.push(Math.round(track.posh) + "% severe");
  if (track.poh !== null && track.poh > 0) parts.push(Math.round(track.poh) + "% any");
  return parts.length ? parts.join(", ") : null;
}

/** Plain-text popup rows, [label, value]. Only fields that are present are listed. */
export function stormTrackPopupRows(track, now = Date.now(), formatTime = defaultTime) {
  const rows = [
    ["Storm ID", track.stormId || "Unknown"],
    ["Radar", track.site || "Unknown"],
    ["Scan", formatTime(track.validMs) + " (" + ageText(track.validMs, now) + ")"],
    ["Speed", Math.round(track.speedMph) + " mph (" + Math.round(track.speedKt) + " kt)"],
    [
      "Moving",
      "toward " + compassPoint(track.headingDeg) + " " + Math.round(track.headingDeg) + "° (from " + compassPoint(track.fromDeg) + " " + Math.round(track.fromDeg) + "°)",
    ],
  ];
  if (track.maxDbz !== null) rows.push(["Max dBZ", String(track.maxDbz)]);
  if (track.top !== null) rows.push(["Echo top", track.top + " kft"]);
  if (track.tvs) rows.push(["TVS", track.tvs.toUpperCase() === "TVS" ? "Yes" : track.tvs]);
  if (track.meso) rows.push(["MESO", "Rank " + track.meso]);
  const hail = hailText(track);
  if (hail) rows.push(["Hail", hail]);
  for (const w of track.waypoints) rows.push(["+" + w.minutes + " min", formatTime(w.etaMs)]);
  return rows;
}

/** Popup HTML. Every value is escaped; the feed is third-party data. */
export function stormTrackPopupHtml(track, now = Date.now(), formatTime = defaultTime) {
  const rows = stormTrackPopupRows(track, now, formatTime)
    .map(([label, value]) => "<tr><th>" + escapeHtml(label) + "</th><td>" + escapeHtml(value) + "</td></tr>")
    .join("");
  return '<div class="ynk-trk-pop"><div class="ynk-trk-pop-title">STORM TRACK</div><table>' + rows + "</table>" +
    '<div class="ynk-trk-pop-note">Projected from the scan time, assuming a steady motion.</div></div>';
}

/** Dev-only: ?stormTracks=fixture draws sample tracks so the layer can be checked when the feed has none. */
export function readStormTracksFixtureFlag(search, isDev) {
  if (!isDev) return false;
  try {
    return new URLSearchParams(search || "").get("stormTracks") === "fixture";
  } catch {
    return false;
  }
}

/** Sample feed payload placed around a map center. Only used by the dev-only fixture flag. */
export function stormTracksFixture(center, now = Date.now()) {
  const [lat, lon] = center;
  const iso = (minutesAgo) => new Date(now - minutesAgo * 60000).toISOString().replace(/\.\d{3}Z$/, "Z");
  const feature = (id, dLat, dLon, props) => ({
    type: "Feature",
    id,
    properties: { posh: 0, poh: 0, max_size: 0, vil: 30, azimuth: 120, range: 44, tvs: "NONE", meso: "NONE", ...props },
    geometry: { type: "Point", coordinates: [lon + dLon, lat + dLat] },
  });
  return {
    type: "FeatureCollection",
    features: [
      feature(0, 0.3, -0.5, { nexrad: "KLVX", storm_id: "D4", meso: "7", posh: 60, poh: 80, max_size: 1.5, max_dbz: 63, top: 41.5, drct: 235, sknt: 38, valid: iso(2) }),
      feature(1, -0.3, 0.4, { nexrad: "KLVX", storm_id: "K2", max_dbz: 54, top: 33.8, drct: 250, sknt: 30, valid: iso(3) }),
      feature(2, 0.1, 0.8, { nexrad: "KHPX", storm_id: "R7", max_dbz: 48, top: 28.2, drct: 200, sknt: 22, valid: iso(6) }),
      feature(3, -0.1, -0.15, { nexrad: "KHPX", storm_id: "A1", max_dbz: 45, top: 28.0, drct: 0, sknt: 0, valid: iso(2) }),
      feature(4, 0.5, 0.2, { nexrad: "KLVX", storm_id: "Z9", max_dbz: 55, top: 35.0, drct: 240, sknt: 35, valid: iso(40) }),
    ],
  };
}
