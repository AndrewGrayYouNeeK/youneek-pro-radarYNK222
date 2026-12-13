import assert from "node:assert/strict";
import test from "node:test";
import {
  GET_APP_URL,
  PREMIUM_LAYER_KEYS,
  CHASE_PACK_LAYER_KEYS,
  PREMIUM_UNLOCKED,
  hasChasePack,
  isChasePackFeature,
  isFreeFloodFeature,
  isLayerLocked,
  isOwnersEditionBuild,
  isPathFree,
  isPremiumUnlocked,
  isProductLocked,
  radarProductFor,
} from "./premium.js";

test("only the native app unlocks premium", () => {
  assert.equal(isPremiumUnlocked(true), true);
  assert.equal(isPremiumUnlocked(false), false);
  assert.equal(isPremiumUnlocked(undefined), false);
  // node is not a Capacitor native platform
  assert.equal(PREMIUM_UNLOCKED, false);
  assert.equal(GET_APP_URL, "https://youneekproradar.com");
});

test("web preview is reflectivity only; the app keeps velocity products", () => {
  assert.equal(radarProductFor("velocity", false), "reflectivity");
  assert.equal(radarProductFor("stormRelative", false), "reflectivity");
  assert.equal(radarProductFor("reflectivity", false), "reflectivity");
  assert.equal(radarProductFor(undefined, false), "reflectivity");
  assert.equal(radarProductFor("velocity", true), "velocity");
  assert.equal(radarProductFor("stormRelative", true), "stormRelative");
  assert.equal(isProductLocked("velocity", false), true);
  assert.equal(isProductLocked("velocity", true), false);
  assert.equal(isProductLocked("reflectivity", false), false);
});

test("web free tier is warnings only; the app unlocks every layer", () => {
  for (const key of ["radar", "tornado", "severe", "tornadoWatch", "severeWatch", "flood"]) {
    assert.equal(isLayerLocked(key, false), false, key);
    assert.equal(PREMIUM_LAYER_KEYS.includes(key), false, key);
  }
  for (const key of [
    "future", "station", "satellite", "surface", "wind", "precip", "stormReports", "cells", "hurricanes",
    "fires", "perimeters", "snow", "air", "quakes", "fronts", "spc1", "spc2", "spc3", "md",
    "winter", "heat", "windAlert", "fireWx", "anythingNew",
  ]) {
    assert.equal(isLayerLocked(key, false), true, key);
    assert.equal(isLayerLocked(key, true), false, key);
  }
});

test("rotation markers go through the chase pack helper: app unlocked, web locked", () => {
  assert.equal(isChasePackFeature("rotation"), true);
  assert.equal(isChasePackFeature("cells"), false);
  assert.equal(hasChasePack(true), true);
  assert.equal(hasChasePack(false), false);
  assert.equal(isLayerLocked("rotation", false), true);
  assert.equal(isLayerLocked("rotation", true), false);
});

test("storm tracks go through the chase pack helper: app and Owner's Edition unlocked, public web locked", () => {
  assert.equal(isChasePackFeature("stormTracks"), true);
  assert.equal(CHASE_PACK_LAYER_KEYS.includes("stormTracks"), true);
  assert.equal(CHASE_PACK_LAYER_KEYS.includes("rotation"), true, "rotation stays in the chase pack");
  assert.equal(isChasePackFeature("storm"), false);
  assert.equal(isLayerLocked("stormTracks", false), true);
  assert.equal(isLayerLocked("stormTracks", true), false);
  // Owner's Edition builds unlock through the same premium flag as the native app.
  assert.equal(hasChasePack(isPremiumUnlocked(false, true)), true);
  assert.equal(isLayerLocked("stormTracks", isPremiumUnlocked(false, true)), false);
  assert.equal(isLayerLocked("stormTracks", isPremiumUnlocked(true, false)), false);
  assert.equal(isLayerLocked("stormTracks", isPremiumUnlocked(false, false)), true);
  // Existing free layers are unaffected.
  for (const key of ["radar", "tornado", "severe", "tornadoWatch", "severeWatch", "flood"]) assert.equal(isLayerLocked(key, false), false, key);
});

test("web pages: Now, Radar and Privacy are free; the app opens every page", () => {
  for (const path of ["/", "/Now", "/now", "/Radar", "/radar", "/Radar/", "/Privacy"]) assert.equal(isPathFree(path, false), true, path);
  for (const path of ["/Hourly", "/Daily", "/Forecast", "/More", "/Settings", "/Radio", "/Contacts", "/Lightning", "/Hurricanes", "/Briefing", "/Globe", "/Intercept", "/MapLayers"]) {
    assert.equal(isPathFree(path, false), false, path);
    assert.equal(isPathFree(path, true), true, path);
  }
});

test("web flood outlines are warnings only", () => {
  const f = (event) => ({ properties: { event } });
  assert.equal(isFreeFloodFeature(f("Flash Flood Warning")), true);
  assert.equal(isFreeFloodFeature(f("Flood Warning")), true);
  assert.equal(isFreeFloodFeature(f("Flood Watch")), false);
  assert.equal(isFreeFloodFeature(f("Flash Flood Watch")), false);
  assert.equal(isFreeFloodFeature(f("Flood Advisory")), false);
});

test("Owner's Edition build flag unlocks premium on the web; default builds are unchanged", () => {
  assert.equal(isOwnersEditionBuild("true"), true);
  for (const flag of [undefined, "", "false", "TRUE", "1", true]) assert.equal(isOwnersEditionBuild(flag), false, String(flag));
  // Owner's Edition: unlocked on web and native
  assert.equal(isPremiumUnlocked(false, true), true);
  assert.equal(isPremiumUnlocked(true, true), true);
  // Default: same as before, native only
  assert.equal(isPremiumUnlocked(false, false), false);
  assert.equal(isPremiumUnlocked(true, false), true);
  // node tests are not an Owner's Edition build
  assert.equal(PREMIUM_UNLOCKED, false);
  // everything that reads PREMIUM_UNLOCKED follows it, including the chase pack (rotation markers)
  const owners = isPremiumUnlocked(false, true);
  assert.equal(hasChasePack(owners), true);
  assert.equal(isLayerLocked("rotation", owners), false);
  assert.equal(isLayerLocked("velocity", owners), false);
  assert.equal(isProductLocked("velocity", owners), false);
  assert.equal(radarProductFor("velocity", owners), "velocity");
  for (const path of ["/Hourly", "/Daily", "/Radio", "/Contacts"]) assert.equal(isPathFree(path, owners), true, path);
});
