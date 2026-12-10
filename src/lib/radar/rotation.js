/**
 * Rotation markers: NEXRAD storm-attribute cells that carry a mesocyclone (MESO) or tornado vortex
 * signature (TVS) flag.
 *
 * Source: Iowa Environmental Mesonet, https://mesonet.agron.iastate.edu/geojson/nexrad_attr.py
 * (documented service; the same data is also served at /geojson/nexrad_attr.geojson).
 * Each feature is a Point with properties: nexrad, storm_id, azimuth, range, tvs, meso, posh, poh,
 * max_size, vil, max_dbz, max_dbz_height, top, drct, sknt, valid (ISO 8601 UTC).
 * `tvs` and `meso` are strings: "NONE" when there is no flag, otherwise the flag (`tvs` is "TVS";
 * `meso` is a strength rank such as "4").
 *
 * The request is a plain GET with no query string, so it carries no location or other user data.
 */

export const ROTATION_URL = "https://mesonet.agron.iastate.edu/geojson/nexrad_attr.py";

/** Same cadence as the radar layer refresh in RadarDisplay (5 minutes). */
export const ROTATION_REFRESH_MS = 5 * 60 * 1000;

/** Cells older than this are dropped. The feed itself already returns the last 30 minutes. */
export const ROTATION_MAX_AGE_MS = 20 * 60 * 1000;

/** True when a tvs/meso field carries a real flag rather than "NONE". */
export function hasFlag(value) {
  if (value === null || value === undefined) return false;
  const text = String(value).trim();
  return text !== "" && text.toUpperCase() !== "NONE";
}

function num(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * Turn the feed payload into marker records. Keeps only cells with a TVS or MESO flag, a valid point,
 * and a scan time within `maxAgeMs` of `now`. Never throws on bad input.
 * @returns {Array<{id:string,kind:"TVS"|"MESO",tvs:string|null,meso:string|null,lat:number,lon:number,site:string,stormId:string,validMs:number,maxDbz:number|null,maxDbzHeight:number|null,top:number|null,direction:number|null,speedKt:number|null,range:number|null,azimuth:number|null}>}
 */
export function parseRotationCells(payload, now = Date.now(), maxAgeMs = ROTATION_MAX_AGE_MS) {
  const features = payload && Array.isArray(payload.features) ? payload.features : [];
  const cells = [];
  for (const feature of features) {
    const props = feature && feature.properties;
    const coords = feature && feature.geometry && feature.geometry.coordinates;
    if (!props || !Array.isArray(coords)) continue;
    const tvs = hasFlag(props.tvs);
    const meso = hasFlag(props.meso);
    if (!tvs && !meso) continue;
    const lon = num(coords[0]);
    const lat = num(coords[1]);
    if (lat === null || lon === null || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
    const validMs = Date.parse(props.valid);
    if (!Number.isFinite(validMs)) continue;
    const age = now - validMs;
    if (age > maxAgeMs || age < -5 * 60 * 1000) continue;
    const site = String(props.nexrad || "").trim();
    const stormId = String(props.storm_id || "").trim();
    cells.push({
      id: `${site}-${stormId}-${validMs}`,
      kind: tvs ? "TVS" : "MESO",
      tvs: tvs ? String(props.tvs).trim() : null,
      meso: meso ? String(props.meso).trim() : null,
      lat,
      lon,
      site,
      stormId,
      validMs,
      maxDbz: num(props.max_dbz),
      maxDbzHeight: num(props.max_dbz_height),
      top: num(props.top),
      direction: num(props.drct),
      speedKt: num(props.sknt),
      range: num(props.range),
      azimuth: num(props.azimuth),
    });
  }
  // TVS last so the stronger marker is drawn on top.
  return cells.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "TVS" ? 1 : -1));
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
}

function ageText(validMs, now) {
  const minutes = Math.max(0, Math.round((now - validMs) / 60000));
  return minutes < 1 ? "just now" : `${minutes} min ago`;
}

/** Plain-text popup rows, [label, value]. Only fields that are present are listed. */
export function rotationPopupRows(cell, now = Date.now(), formatTime = defaultTime) {
  const rows = [
    ["Signature", cell.kind === "TVS" ? `Tornado vortex signature${cell.tvs && cell.tvs.toUpperCase() !== "TVS" ? ` (${cell.tvs})` : ""}` : "Mesocyclone"],
  ];
  if (cell.meso) rows.push(["Meso rank", cell.meso]);
  rows.push(["Radar", cell.site || "Unknown"]);
  rows.push(["Storm ID", cell.stormId || "Unknown"]);
  rows.push(["Scan", `${formatTime(cell.validMs)} (${ageText(cell.validMs, now)})`]);
  if (cell.maxDbz !== null) rows.push(["Max dBZ", String(cell.maxDbz)]);
  if (cell.top !== null) rows.push(["Top", `${cell.top} kft`]);
  if (cell.speedKt !== null && cell.speedKt > 0 && cell.direction !== null) {
    rows.push(["Motion", `from ${Math.round(cell.direction)}° at ${Math.round(cell.speedKt)} kt`]);
  } else if (cell.speedKt !== null && cell.speedKt > 0) {
    rows.push(["Speed", `${Math.round(cell.speedKt)} kt`]);
  }
  return rows;
}

function defaultTime(ms) {
  return new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

/** Popup HTML. Every value is escaped; the feed is third-party data. */
export function rotationPopupHtml(cell, now = Date.now(), formatTime = defaultTime) {
  const rows = rotationPopupRows(cell, now, formatTime)
    .map(([label, value]) => `<tr><th>${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>`)
    .join("");
  const title = cell.kind === "TVS" ? "TVS" : "MESO";
  return `<div class="ynk-rot-pop" data-kind="${cell.kind}"><div class="ynk-rot-pop-title">${title}</div><table>${rows}</table></div>`;
}

/** Dev-only: ?rotation=fixture draws sample markers so the layer can be checked when the feed has none. */
export function readRotationFixtureFlag(search, isDev) {
  if (!isDev) return false;
  try {
    return new URLSearchParams(search || "").get("rotation") === "fixture";
  } catch {
    return false;
  }
}

/** Sample feed payload placed around a map center. Only used by the dev-only fixture flag. */
export function rotationFixture(center, now = Date.now()) {
  const [lat, lon] = center;
  const iso = (minutesAgo) => new Date(now - minutesAgo * 60000).toISOString().replace(/\.\d{3}Z$/, "Z");
  const feature = (id, dLat, dLon, props) => ({
    type: "Feature",
    id,
    properties: { posh: 0, poh: 0, max_size: 0, vil: 30, azimuth: 120, range: 44, drct: 235, sknt: 38, ...props },
    geometry: { type: "Point", coordinates: [lon + dLon, lat + dLat] },
  });
  return {
    type: "FeatureCollection",
    features: [
      feature(0, 0.35, -0.5, { nexrad: "KLVX", storm_id: "D4", tvs: "TVS", meso: "9", max_dbz: 63, max_dbz_height: 18.2, top: 41.5, valid: iso(2) }),
      feature(1, -0.3, 0.45, { nexrad: "KLVX", storm_id: "K2", tvs: "NONE", meso: "6", max_dbz: 57, max_dbz_height: 14.1, top: 36.8, valid: iso(3) }),
      feature(2, 0.1, 0.8, { nexrad: "KHPX", storm_id: "R7", tvs: "NONE", meso: "3", max_dbz: 52, max_dbz_height: 11.4, top: 33.2, valid: iso(6) }),
      feature(3, -0.1, -0.15, { nexrad: "KHPX", storm_id: "A1", tvs: "NONE", meso: "NONE", max_dbz: 45, top: 28.0, valid: iso(2) }),
      feature(4, 0.55, 0.2, { nexrad: "KLVX", storm_id: "Z9", tvs: "NONE", meso: "5", max_dbz: 55, top: 35.0, valid: iso(40) }),
    ],
  };
}
