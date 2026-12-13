import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_PLAUSIBLE_SPEED_KT,
  STORM_TRACKS_MAX_AGE_MS,
  STORM_TRACKS_URL,
  TRACK_MINUTES,
  compassPoint,
  hailText,
  headingFromDrct,
  knotsToMph,
  parseStormTracks,
  projectPoint,
  projectTrack,
  readStormTracksFixtureFlag,
  stormTrackPopupHtml,
  stormTrackPopupRows,
  stormTracksFixture,
  tracksInBounds,
} from "./stormTracks.js";

const NOW = Date.parse("2026-12-13T15:30:00Z");
const iso = (minutesAgo) => new Date(NOW - minutesAgo * 60000).toISOString().replace(/\.\d{3}Z$/, "Z");

// Field names and value shapes copied from the live IEM feed.
function feature(over = {}, coords = [-77.40380202073591, 43.489921501485064]) {
  return {
    type: "Feature",
    id: 1,
    properties: {
      nexrad: "BUF", storm_id: "U2", azimuth: 61, range: 124, tvs: "NONE", meso: "NONE", posh: 0, poh: 0,
      max_size: 0.0, vil: 2, max_dbz: 40, max_dbz_height: 5.8, top: 7.1, drct: 241, sknt: 49, valid: iso(2),
      ...over,
    },
    geometry: { type: "Point", coordinates: coords },
  };
}
const parse = (features, now = NOW) => parseStormTracks({ features }, now);

test("uses the documented IEM storm attributes endpoint with no query string", () => {
  assert.equal(STORM_TRACKS_URL, "https://mesonet.agron.iastate.edu/geojson/nexrad_attr.py");
  assert.equal(new URL(STORM_TRACKS_URL).search, "", "nothing about the user is sent");
  assert.deepEqual(TRACK_MINUTES, [15, 30, 45, 60]);
});

test("drct is the direction the storm moves FROM, so the heading is the opposite bearing", () => {
  assert.equal(headingFromDrct(241), 61); // from the WSW, moving toward the ENE
  assert.equal(headingFromDrct(270), 90); // west wind, storm moves east
  assert.equal(headingFromDrct(0), 180);
  assert.equal(headingFromDrct(180), 0);
  assert.equal(headingFromDrct(360), 180);
  assert.equal(headingFromDrct(90), 270);
});

test("a storm from the west projects east, from the north projects south", () => {
  const [track] = parse([feature({ drct: 270, sknt: 40 }, [-95, 40])]);
  for (const w of track.waypoints) {
    assert.ok(w.lon > -95, "moves east");
    assert.ok(Math.abs(w.lat - 40) < 0.01, "stays on its latitude");
  }
  const [south] = parse([feature({ drct: 0, sknt: 40 }, [-95, 40])]);
  for (const w of south.waypoints) {
    assert.ok(w.lat < 40, "moves south");
    assert.ok(Math.abs(w.lon + 95) < 0.01);
  }
});

test("projectPoint travels the requested great-circle distance", () => {
  const [lat, lon] = projectPoint(37, -85, 0, 60); // 60 nm north is one degree of latitude
  assert.ok(Math.abs(lat - 37.9993) < 0.001, String(lat));
  assert.ok(Math.abs(lon + 85) < 1e-9);
  const [eLat, eLon] = projectPoint(37, -85, 90, 60);
  assert.ok(Math.abs(eLon - (-85 + 60 / 60 / Math.cos((37 * Math.PI) / 180))) < 0.01, String(eLon)); // about 1.25 deg of longitude
  assert.ok(Math.abs(eLat - 37) < 0.01);
  assert.deepEqual(projectPoint(10, 20, 123, 0), [10, 20]);
});

test("projectPoint wraps longitude across the antimeridian", () => {
  const [, lon] = projectPoint(0, 179.5, 90, 120);
  assert.ok(lon < -177 && lon > -180, String(lon));
});

test("waypoints land at 15, 30, 45 and 60 minutes with distance proportional to speed", () => {
  const waypoints = projectTrack(40, -95, 90, 40, NOW);
  assert.deepEqual(waypoints.map((w) => w.minutes), [15, 30, 45, 60]);
  assert.deepEqual(waypoints.map((w) => w.etaMs), [15, 30, 45, 60].map((m) => NOW + m * 60000));
  const nm = (w) => {
    const dLat = ((w.lat - 40) * Math.PI) / 180;
    const dLon = ((w.lon + 95) * Math.PI) / 180;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos((40 * Math.PI) / 180) * Math.cos((w.lat * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
    return 2 * 3440.065 * Math.asin(Math.sqrt(a));
  };
  assert.ok(Math.abs(nm(waypoints[0]) - 10) < 0.01, "40 kt for 15 min is 10 nm");
  assert.ok(Math.abs(nm(waypoints[3]) - 40) < 0.01, "40 kt for 60 min is 40 nm");
  assert.ok(Math.abs(nm(waypoints[1]) * 2 - nm(waypoints[3])) < 0.01);
});

test("parses sknt and drct into speed, from-direction and heading", () => {
  const [track] = parse([feature()]);
  assert.equal(track.speedKt, 49);
  assert.ok(Math.abs(track.speedMph - 56.39) < 0.01);
  assert.equal(track.fromDeg, 241);
  assert.equal(track.headingDeg, 61);
  assert.equal(track.id, "BUF-U2");
  assert.equal(track.stormId, "U2");
  assert.equal(track.site, "BUF");
  assert.equal(track.maxDbz, 40);
  assert.equal(track.top, 7.1);
  assert.equal(track.validMs, NOW - 2 * 60000);
  assert.equal(track.waypoints.length, 4);
  assert.ok(Math.abs(knotsToMph(100) - 115.0779) < 0.001);
});

test("accepts string numbers and a drct of 360 (north)", () => {
  const [track] = parse([feature({ drct: "360", sknt: "30" })]);
  assert.equal(track.fromDeg, 0);
  assert.equal(track.headingDeg, 180);
  assert.equal(track.speedKt, 30);
});

test("drops stationary and missing-motion cells", () => {
  const tracks = parse([
    feature({ sknt: 0, storm_id: "A1" }),
    feature({ sknt: -3, storm_id: "A2" }),
    feature({ sknt: null, storm_id: "A3" }),
    feature({ drct: null, storm_id: "A4" }),
    feature({ drct: "", storm_id: "A5" }),
    feature({ sknt: undefined, storm_id: "A6" }),
    feature({ drct: -10, storm_id: "A7" }),
    feature({ drct: 400, storm_id: "A8" }),
    feature({ sknt: "fast", storm_id: "A9" }),
    feature({ sknt: MAX_PLAUSIBLE_SPEED_KT + 1, storm_id: "B1" }),
    feature({ sknt: 1, storm_id: "OK" }),
  ]);
  assert.deepEqual(tracks.map((t) => t.stormId), ["OK"]);
});

test("drops stale scans (older than 20 minutes) and keeps fresh ones", () => {
  assert.equal(STORM_TRACKS_MAX_AGE_MS, 20 * 60 * 1000);
  const tracks = parse([
    feature({ valid: iso(0), storm_id: "N0" }),
    feature({ valid: iso(20), storm_id: "N20" }),
    feature({ valid: iso(20.5), storm_id: "OLD" }),
    feature({ valid: iso(29), storm_id: "OLD2" }),
    feature({ valid: iso(-2), storm_id: "SOON" }), // slight clock skew is tolerated
    feature({ valid: iso(-30), storm_id: "FUTURE" }),
    feature({ valid: "not a date", storm_id: "BAD" }),
    feature({ valid: undefined, storm_id: "NONE" }),
  ]);
  assert.deepEqual(tracks.map((t) => t.stormId).sort(), ["N0", "N20", "SOON"]);
  assert.equal(parseStormTracks({ features: [feature()] }, NOW, 60000).length, 0, "custom max age");
});

test("drops malformed features and never throws on bad payloads", () => {
  for (const payload of [null, undefined, {}, [], "x", 5, { features: null }, { features: "x" }]) {
    assert.deepEqual(parseStormTracks(payload, NOW), []);
  }
  const tracks = parse([
    null,
    {},
    { properties: {} },
    { properties: feature().properties },
    { properties: feature().properties, geometry: { coordinates: "no" } },
    feature({}, [200, 40]),
    feature({}, [-95, 95]),
    feature({}, [null, 40]),
    feature({}, ["x", "y"]),
    feature({ storm_id: "GOOD" }),
  ]);
  assert.deepEqual(tracks.map((t) => t.stormId), ["GOOD"]);
});

test("dedupes the same radar and storm id and sorts the strongest cell last", () => {
  const tracks = parse([
    feature({ storm_id: "S1", max_dbz: 60 }),
    feature({ storm_id: "S1", max_dbz: 20 }),
    feature({ storm_id: "S2", max_dbz: 35 }),
    feature({ storm_id: "S3", max_dbz: null }),
    feature({ nexrad: "LVX", storm_id: "S1", max_dbz: 50 }),
  ]);
  assert.deepEqual(tracks.map((t) => t.id), ["BUF-S3", "BUF-S2", "LVX-S1", "BUF-S1"]);
  assert.equal(tracks.find((t) => t.id === "BUF-S1").maxDbz, 60);
});

test("carries TVS, MESO and hail fields only when present", () => {
  const [plain] = parse([feature()]);
  assert.equal(plain.tvs, null);
  assert.equal(plain.meso, null);
  assert.equal(hailText(plain), null);
  const [hot] = parse([feature({ tvs: "TVS", meso: "7", posh: 60, poh: 80, max_size: 1.5 })]);
  assert.equal(hot.tvs, "TVS");
  assert.equal(hot.meso, "7");
  assert.equal(hailText(hot), "up to 1.5 in, 60% severe, 80% any");
});

test("compass points cover all 16 directions", () => {
  assert.equal(compassPoint(0), "N");
  assert.equal(compassPoint(360), "N");
  assert.equal(compassPoint(11), "N");
  assert.equal(compassPoint(12), "NNE");
  assert.equal(compassPoint(61), "ENE");
  assert.equal(compassPoint(90), "E");
  assert.equal(compassPoint(180), "S");
  assert.equal(compassPoint(241), "WSW");
  assert.equal(compassPoint(270), "W");
  assert.equal(compassPoint(340), "NNW");
  assert.equal(compassPoint(-90), "W");
});

test("popup lists id, radar, scan, speed, direction, dBZ, top and the four ETAs", () => {
  const [track] = parse([feature()]);
  const time = (ms) => "T" + (ms - NOW) / 60000;
  const rows = stormTrackPopupRows(track, NOW, time);
  const get = (label) => rows.find(([l]) => l === label)?.[1];
  assert.equal(get("Storm ID"), "U2");
  assert.equal(get("Radar"), "BUF");
  assert.equal(get("Scan"), "T-2 (2 min ago)");
  assert.equal(get("Speed"), "56 mph (49 kt)");
  assert.equal(get("Moving"), "toward ENE 61° (from WSW 241°)");
  assert.equal(get("Max dBZ"), "40");
  assert.equal(get("Echo top"), "7.1 kft");
  assert.equal(get("TVS"), undefined);
  assert.equal(get("MESO"), undefined);
  assert.equal(get("Hail"), undefined);
  assert.deepEqual(rows.slice(-4), [["+15 min", "T13"], ["+30 min", "T28"], ["+45 min", "T43"], ["+60 min", "T58"]]);
});

test("popup shows TVS, MESO and hail when the cell has them", () => {
  const [track] = parse([feature({ tvs: "TVS", meso: "9", posh: 40, max_size: 1 })]);
  const rows = stormTrackPopupRows(track, NOW, () => "t");
  assert.deepEqual(rows.find(([l]) => l === "TVS"), ["TVS", "Yes"]);
  assert.deepEqual(rows.find(([l]) => l === "MESO"), ["MESO", "Rank 9"]);
  assert.deepEqual(rows.find(([l]) => l === "Hail"), ["Hail", "up to 1 in, 40% severe"]);
});

test("popup HTML escapes third-party values", () => {
  const [track] = parse([feature({ storm_id: '<img src=x onerror="alert(1)">', nexrad: "A&B" })]);
  const html = stormTrackPopupHtml(track, NOW, () => "t");
  assert.equal(html.includes("<img"), false);
  assert.match(html, /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/);
  assert.match(html, /A&amp;B/);
  assert.match(html, /class="ynk-trk-pop"/);
});

test("tracksInBounds keeps tracks whose origin or 60 minute point is in view", () => {
  const tracks = parse([
    feature({ storm_id: "IN" }, [-95, 40]),
    feature({ storm_id: "OUT" }, [-120, 30]),
    feature({ storm_id: "ENTERING", drct: 270, sknt: 60 }, [-96.4, 40]), // origin just west of the box, track runs into it
  ]);
  const box = [39, -96, 41, -94];
  assert.deepEqual(tracksInBounds(tracks, box).map((t) => t.stormId).sort(), ["ENTERING", "IN"]);
});

test("dev fixture flag is off unless dev and ?stormTracks=fixture", () => {
  assert.equal(readStormTracksFixtureFlag("?stormTracks=fixture", true), true);
  assert.equal(readStormTracksFixtureFlag("?stormTracks=fixture", false), false);
  assert.equal(readStormTracksFixtureFlag("?stormTracks=other", true), false);
  assert.equal(readStormTracksFixtureFlag("", true), false);
});

test("fixture exercises the filters: stationary and stale cells are dropped", () => {
  const tracks = parseStormTracks(stormTracksFixture([38, -85], NOW), NOW);
  assert.deepEqual(tracks.map((t) => t.stormId).sort(), ["D4", "K2", "R7"]);
});
