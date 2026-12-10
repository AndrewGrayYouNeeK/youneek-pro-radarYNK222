import assert from "node:assert/strict";
import test from "node:test";
import {
  ROTATION_MAX_AGE_MS,
  ROTATION_URL,
  hasFlag,
  parseRotationCells,
  readRotationFixtureFlag,
  rotationFixture,
  rotationPopupHtml,
  rotationPopupRows,
} from "./rotation.js";

const NOW = Date.parse("2026-12-10T17:30:00Z");
const iso = (minutesAgo) => new Date(NOW - minutesAgo * 60000).toISOString().replace(/\.\d{3}Z$/, "Z");

// Field names and value shapes copied from the live IEM feed (tvs/meso are strings, "NONE" when absent).
function feature(over = {}, coords = [-155.557, 19.599]) {
  return {
    type: "Feature",
    id: 1,
    properties: {
      nexrad: "HKM", storm_id: "D0", azimuth: 159, range: 62, tvs: "NONE", meso: "NONE", posh: 0, poh: 0,
      max_size: 0, vil: 4, max_dbz: 49, max_dbz_height: 6.1, top: 8.5, drct: 110, sknt: 25, valid: iso(2),
      ...over,
    },
    geometry: { type: "Point", coordinates: coords },
  };
}

test("uses the documented IEM storm attributes endpoint", () => {
  assert.equal(ROTATION_URL, "https://mesonet.agron.iastate.edu/geojson/nexrad_attr.py");
  assert.equal(new URL(ROTATION_URL).search, "", "no query string, nothing about the user is sent");
});

test("hasFlag treats NONE and blanks as no flag", () => {
  for (const v of ["NONE", "none", " NONE ", "", null, undefined]) assert.equal(hasFlag(v), false, String(v));
  for (const v of ["TVS", "9", "1", 4]) assert.equal(hasFlag(v), true, String(v));
});

test("keeps only cells with a TVS or MESO flag", () => {
  const cells = parseRotationCells(
    { features: [feature(), feature({ meso: "5", storm_id: "A1" }), feature({ tvs: "TVS", meso: "6", storm_id: "B2" })] },
    NOW
  );
  assert.deepEqual(cells.map((c) => [c.stormId, c.kind]), [["A1", "MESO"], ["B2", "TVS"]]);
});

test("TVS wins when a cell has both flags, and is sorted last so it draws on top", () => {
  const [meso, tvs] = parseRotationCells(
    { features: [feature({ tvs: "TVS", meso: "6", storm_id: "T" }), feature({ meso: "2", storm_id: "M" })] },
    NOW
  );
  assert.equal(meso.kind, "MESO");
  assert.equal(tvs.kind, "TVS");
  assert.equal(tvs.meso, "6");
});

test("reads coordinates as [lon, lat] and the attribute fields", () => {
  const [cell] = parseRotationCells({ features: [feature({ tvs: "TVS", meso: "6" }, [-86.5, 38.2])] }, NOW);
  assert.equal(cell.lat, 38.2);
  assert.equal(cell.lon, -86.5);
  assert.equal(cell.site, "HKM");
  assert.equal(cell.maxDbz, 49);
  assert.equal(cell.top, 8.5);
  assert.equal(cell.direction, 110);
  assert.equal(cell.speedKt, 25);
});

test("drops cells older than 20 minutes and cells with a bad time", () => {
  assert.equal(ROTATION_MAX_AGE_MS, 20 * 60 * 1000);
  const cells = parseRotationCells(
    {
      features: [
        feature({ meso: "3", storm_id: "fresh", valid: iso(19) }),
        feature({ meso: "3", storm_id: "stale", valid: iso(21) }),
        feature({ meso: "3", storm_id: "junk", valid: "not a date" }),
        feature({ meso: "3", storm_id: "future", valid: iso(-30) }),
      ],
    },
    NOW
  );
  assert.deepEqual(cells.map((c) => c.stormId), ["fresh"]);
});

test("ignores malformed features and payloads without throwing", () => {
  for (const payload of [null, undefined, {}, { features: "no" }, { features: [null, {}, { properties: {} }] }]) {
    assert.deepEqual(parseRotationCells(payload, NOW), []);
  }
  const bad = parseRotationCells(
    { features: [feature({ meso: "3" }, [null, null]), feature({ meso: "3" }, [-200, 10]), feature({ meso: "3" }, ["x", "y"]), { properties: { meso: "3", valid: iso(1) } }] },
    NOW
  );
  assert.deepEqual(bad, []);
});

test("popup shows radar site, storm ID, time and the attribute values", () => {
  const [cell] = parseRotationCells({ features: [feature({ tvs: "TVS", meso: "6", max_dbz: 63, top: 41.5, drct: 235, sknt: 38 })] }, NOW);
  const rows = Object.fromEntries(rotationPopupRows(cell, NOW, () => "11:28 AM"));
  assert.equal(rows.Radar, "HKM");
  assert.equal(rows["Storm ID"], "D0");
  assert.equal(rows.Scan, "11:28 AM (2 min ago)");
  assert.equal(rows["Max dBZ"], "63");
  assert.equal(rows.Top, "41.5 kft");
  assert.equal(rows.Motion, "from 235° at 38 kt");
  assert.equal(rows.Signature, "Tornado vortex signature");
  assert.equal(rows["Meso rank"], "6");
});

test("popup leaves out attributes the feed does not provide and stationary motion", () => {
  const [cell] = parseRotationCells(
    { features: [feature({ meso: "4", max_dbz: null, top: undefined, sknt: 0 })] },
    NOW
  );
  const labels = rotationPopupRows(cell, NOW, () => "t").map(([label]) => label);
  assert.equal(labels.includes("Max dBZ"), false);
  assert.equal(labels.includes("Top"), false);
  assert.equal(labels.includes("Motion"), false);
  assert.equal(labels.includes("Speed"), false);
  assert.ok(labels.includes("Radar") && labels.includes("Storm ID") && labels.includes("Scan"));
});

test("popup HTML escapes feed values", () => {
  const [cell] = parseRotationCells({ features: [feature({ meso: "3", storm_id: "<img src=x onerror=alert(1)>" })] }, NOW);
  const html = rotationPopupHtml(cell, NOW, () => "t");
  assert.equal(html.includes("<img"), false);
  assert.match(html, /&lt;img/);
  assert.match(html, /data-kind="MESO"/);
});

test("dev fixture flag works only in dev builds", () => {
  assert.equal(readRotationFixtureFlag("?rotation=fixture", true), true);
  assert.equal(readRotationFixtureFlag("?rotation=fixture", false), false);
  assert.equal(readRotationFixtureFlag("?rotation=other", true), false);
  assert.equal(readRotationFixtureFlag("", true), false);
});

test("fixture parses into one TVS, two MESO, and drops its stale and unflagged cells", () => {
  const cells = parseRotationCells(rotationFixture([37.1, -85.3], NOW), NOW);
  assert.deepEqual(cells.map((c) => c.kind), ["MESO", "MESO", "TVS"]);
});
