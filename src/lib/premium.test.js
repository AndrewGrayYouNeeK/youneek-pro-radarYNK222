import assert from "node:assert/strict";
import test from "node:test";
import {
  CHASE_PACK_FEATURES,
  CHASE_PACK_LAYER_KEYS,
  CHASE_PACK_PAYWALL_ENABLED,
  CHASE_PACK_PRODUCTS,
  FREE_LAYER_KEYS,
  GET_APP_URL,
  PREMIUM_LAYER_KEYS,
  PREMIUM_UNLOCKED,
  chasePackStatus,
  hasChasePack,
  isChasePackFeature,
  isChasePackPaywallEnabled,
  isFreeFloodFeature,
  isLayerLocked,
  isOwnersEditionBuild,
  isPathFree,
  isPremiumUnlocked,
  isProductLocked,
  lockKindFor,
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

test("web preview is reflectivity only; velocity products need the app plus the Chase Pack", () => {
  assert.equal(radarProductFor("velocity", false), "reflectivity");
  assert.equal(radarProductFor("stormRelative", false), "reflectivity");
  assert.equal(radarProductFor("reflectivity", false), "reflectivity");
  assert.equal(radarProductFor(undefined, false), "reflectivity");
  // even a (forged) chase pack flag cannot unlock velocity on the public web
  assert.equal(radarProductFor("velocity", false, true), "reflectivity");
  assert.equal(radarProductFor("velocity", true, true), "velocity");
  assert.equal(radarProductFor("stormRelative", true, true), "stormRelative");
  assert.equal(radarProductFor("velocity", true, false), "reflectivity");
  assert.equal(radarProductFor("stormRelative", true, false), "reflectivity");
  assert.equal(radarProductFor("reflectivity", true, false), "reflectivity");
  assert.equal(isProductLocked("velocity", false), true);
  assert.equal(isProductLocked("velocity", false, true), true);
  assert.equal(isProductLocked("velocity", true, true), false);
  assert.equal(isProductLocked("velocity", true, false), true);
  assert.equal(isProductLocked("reflectivity", false), false);
  assert.equal(isProductLocked("reflectivity", true, false), false);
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

test("Chase Pack covers velocity, storm-relative, rotation and storm tracks only", () => {
  assert.deepEqual(CHASE_PACK_PRODUCTS, ["velocity", "stormRelative"]);
  assert.deepEqual(CHASE_PACK_LAYER_KEYS, ["rotation", "stormTracks"]);
  for (const key of ["velocity", "stormRelative", "rotation", "stormTracks"]) assert.equal(isChasePackFeature(key), true, key);
  for (const key of ["cells", "radar", "tornado", "reflectivity", "future"]) assert.equal(isChasePackFeature(key), false, key);
  assert.equal(CHASE_PACK_FEATURES.length, 4);
  assert.match(CHASE_PACK_FEATURES.join(" "), /Base velocity.*Storm-relative velocity.*Rotation.*Storm tracks/);
});

test("hasChasePack: Owner's Edition unlocked, public web locked, native follows the subscription", () => {
  // Owner's Edition: always unlocked, whatever the subscription or platform says
  assert.equal(hasChasePack({ ownersEdition: true, native: false, subscribed: false }), true);
  assert.equal(hasChasePack({ ownersEdition: true, native: true, subscribed: false }), true);
  assert.equal(hasChasePack({ ownersEdition: true, native: false, subscribed: false, paywall: true }), true);
  // public web: always locked
  assert.equal(hasChasePack({ ownersEdition: false, native: false, subscribed: false }), false);
  assert.equal(hasChasePack({ ownersEdition: false, native: false, subscribed: true }), false);
  assert.equal(hasChasePack({ ownersEdition: false, native: false, subscribed: true, paywall: false }), false);
  // native: unsubscribed locked, subscribed unlocked
  assert.equal(hasChasePack({ ownersEdition: false, native: true, subscribed: false, paywall: true }), false);
  assert.equal(hasChasePack({ ownersEdition: false, native: true, subscribed: true, paywall: true }), true);
  // native with the paywall switched off (VITE_CHASE_PACK_PAYWALL=off): v1.0 behavior, included
  assert.equal(hasChasePack({ ownersEdition: false, native: true, subscribed: false, paywall: false }), true);
  // node defaults: not native, not Owner's Edition
  assert.equal(hasChasePack(), false);
});

test("paywall flag: only VITE_CHASE_PACK_PAYWALL=off turns it off", () => {
  assert.equal(CHASE_PACK_PAYWALL_ENABLED, true);
  for (const flag of [undefined, "", "on", "true", "false", "OFF"]) assert.equal(isChasePackPaywallEnabled(flag), true, String(flag));
  assert.equal(isChasePackPaywallEnabled("off"), false);
});

test("lock kinds: web gets the app link, native without the pack gets the Chase Pack sheet", () => {
  for (const key of ["velocity", "stormRelative", "rotation", "stormTracks"]) {
    assert.equal(lockKindFor(key, false, false), "premium", key);
    assert.equal(lockKindFor(key, false, true), "premium", key);
    assert.equal(lockKindFor(key, true, false), "chase-pack", key);
    assert.equal(lockKindFor(key, true, true), null, key);
    assert.equal(isLayerLocked(key, true, false), true, key);
    assert.equal(isLayerLocked(key, true, true), false, key);
    assert.equal(isLayerLocked(key, false, true), true, key);
  }
  // non-chase-pack app layers stay unlocked in the app with or without the subscription
  for (const key of ["future", "cells", "satellite", "station", ...FREE_LAYER_KEYS]) {
    assert.equal(lockKindFor(key, true, false), null, key);
    assert.equal(isLayerLocked(key, true, false), false, key);
  }
  for (const key of FREE_LAYER_KEYS) assert.equal(lockKindFor(key, false, false), null, key);
  assert.equal(lockKindFor("cells", false, false), "premium");
});

test("chasePackStatus labels for Settings", () => {
  assert.equal(chasePackStatus({ ownersEdition: true, native: false, subscribed: false }), "owners");
  assert.equal(chasePackStatus({ ownersEdition: true, native: true, subscribed: true }), "owners");
  assert.equal(chasePackStatus({ ownersEdition: false, native: false, subscribed: true }), "web");
  assert.equal(chasePackStatus({ ownersEdition: false, native: true, subscribed: true, paywall: true }), "active");
  assert.equal(chasePackStatus({ ownersEdition: false, native: true, subscribed: false, paywall: true }), "not-subscribed");
  assert.equal(chasePackStatus({ ownersEdition: false, native: true, subscribed: false, paywall: false }), "included");
});

test("storm tracks go through the chase pack helper: app and Owner's Edition unlocked, public web locked", () => {
  assert.equal(isChasePackFeature("stormTracks"), true);
  assert.equal(CHASE_PACK_LAYER_KEYS.includes("stormTracks"), true);
  assert.equal(CHASE_PACK_LAYER_KEYS.includes("rotation"), true, "rotation stays in the chase pack");
  assert.equal(isChasePackFeature("storm"), false);
  assert.equal(isLayerLocked("stormTracks", false), true);
  assert.equal(isLayerLocked("stormTracks", true, true), false);
  assert.equal(isLayerLocked("stormTracks", true, false), true, "native without the Chase Pack stays locked");
  // Owner's Edition builds unlock through the same premium flag as the native app.
  assert.equal(hasChasePack({ ownersEdition: true, native: false }), true);
  assert.equal(isLayerLocked("stormTracks", isPremiumUnlocked(false, true), true), false);
  assert.equal(isLayerLocked("stormTracks", isPremiumUnlocked(true, false), true), false);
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
  // everything that reads PREMIUM_UNLOCKED follows it; the Chase Pack is unlocked for Owner's Edition too
  const owners = isPremiumUnlocked(false, true);
  const ownersPack = hasChasePack({ ownersEdition: true, native: false, subscribed: false });
  assert.equal(ownersPack, true);
  assert.equal(isLayerLocked("rotation", owners, ownersPack), false);
  assert.equal(isLayerLocked("stormTracks", owners, ownersPack), false);
  assert.equal(isLayerLocked("velocity", owners, ownersPack), false);
  assert.equal(isProductLocked("velocity", owners, ownersPack), false);
  assert.equal(isProductLocked("stormRelative", owners, ownersPack), false);
  assert.equal(radarProductFor("velocity", owners, ownersPack), "velocity");
  // Owner's Edition: zero locked layers or products
  for (const key of [...FREE_LAYER_KEYS, ...PREMIUM_LAYER_KEYS, ...CHASE_PACK_LAYER_KEYS, ...CHASE_PACK_PRODUCTS]) {
    assert.equal(lockKindFor(key, owners, ownersPack), null, key);
  }
  for (const path of ["/Hourly", "/Daily", "/Radio", "/Contacts"]) assert.equal(isPathFree(path, owners), true, path);
});
