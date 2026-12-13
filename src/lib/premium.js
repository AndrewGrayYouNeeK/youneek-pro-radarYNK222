import { isNativePlatform } from "./native/runtime.js";

/**
 * Free web preview vs the paid app.
 * The native (Capacitor) app is a $9.99 one-time purchase, so everything is unlocked there.
 * The website is a free preview: current weather on the Now page, plus warnings: base map, reflectivity radar (national
 * mosaic) and loop, locate, tornado and severe thunderstorm warning/watch outlines, flood and
 * flash flood warning outlines, and the alert list/details. Everything else is in the app.
 * Gating is UI-only. Radar, velocity, tornado-hook, and alert code paths are unchanged in the app.
 */
export const GET_APP_URL = "https://youneekproradar.com";
export const PREMIUM_LABEL = "Premium in the app";

/** Decided once at load. Capacitor sets the native bridge before the bundle runs. */
export const PREMIUM_UNLOCKED = isPremiumUnlocked();

/**
 * Owner's Edition: a separate, unlisted web deployment for the owner to test every unlocked feature in a
 * browser. Built with VITE_OWNERS_EDITION=true. Any other value (the default) leaves web/native gating unchanged.
 */
export function isOwnersEditionBuild(flag = import.meta.env?.VITE_OWNERS_EDITION) {
  return flag === "true";
}

export const OWNERS_EDITION = isOwnersEditionBuild();

export function isPremiumUnlocked(native = isNativePlatform(), ownersEdition = isOwnersEditionBuild()) {
  return native === true || ownersEdition === true;
}

/** Radar products only in the app (velocity shows rotation / tornado hooks). */
export const PREMIUM_PRODUCTS = ["velocity", "stormRelative"];

/** Layer keys that stay free on the web for public safety. */
export const FREE_LAYER_KEYS = ["radar", "tornado", "severe", "tornadoWatch", "severeWatch", "flood"];

/** Layer keys only in the app. Anything not in FREE_LAYER_KEYS is locked on the web. */
export const PREMIUM_LAYER_KEYS = [
  "future",
  "station",
  "satellite",
  "surface",
  "wind",
  "precip",
  "stormReports",
  "cells",
  "hurricanes",
  "fires",
  "perimeters",
  "snow",
  "air",
  "quakes",
  "fronts",
  "spc1",
  "spc2",
  "spc3",
  "md",
  "winter",
  "heat",
  "windAlert",
  "fireWx",
];

/** Web pages that stay free. Every other page shows the Premium in the app lock. */
export const FREE_WEB_PATHS = ["/", "/Now", "/Radar", "/Privacy"];

export function isPathFree(pathname, premium = PREMIUM_UNLOCKED) {
  if (premium) return true;
  const path = String(pathname || "/").replace(/\/+$/, "").toLowerCase() || "/";
  return FREE_WEB_PATHS.some((free) => free.toLowerCase() === path);
}

/**
 * On the web the flood layer shows only Flood and Flash Flood Warnings (not watches).
 * In the app every feature in the layer is shown.
 */
export function isFreeFloodFeature(feature) {
  return /^(flash )?flood warning$/i.test(String(feature?.properties?.event || "").trim());
}

/** What the paid app adds, shown on web lock states. */
export const PREMIUM_FEATURES = [
  "Base and storm-relative velocity (rotation and tornado hooks)",
  "Storm distance",
  "Rain in X minutes",
  "Single NEXRAD sites, future radar, storm cells, storm reports, and mesoscale discussions",
  "Winter, heat, wind, fire weather, and flood watch polygons",
  "Satellite, surface maps, hurricanes, fires, earthquakes, fronts, and SPC outlooks",
  "Hourly and 10-day forecasts, and the other weather pages",
  "Safety contacts with I’m Safe and I Need Help texts",
  "NOAA Weather Radio",
];

export function radarProductFor(productId, premium = PREMIUM_UNLOCKED) {
  const id = productId || "reflectivity";
  if (premium) return id;
  return PREMIUM_PRODUCTS.includes(id) ? "reflectivity" : id;
}

export function isProductLocked(productId, premium = PREMIUM_UNLOCKED) {
  return !premium && PREMIUM_PRODUCTS.includes(productId);
}

/**
 * Layers that are meant to sit behind the future paid "chase pack" (rotation markers and storm tracks today;
 * velocity and couplet detection later). Every call site asks hasChasePack(), so the paid tier can
 * be added in one place. For now the native app treats the chase pack as unlocked and the web does not.
 */
export const CHASE_PACK_LAYER_KEYS = ["rotation", "stormTracks"];

export function isChasePackFeature(key) {
  return CHASE_PACK_LAYER_KEYS.includes(key);
}

export function hasChasePack(premium = PREMIUM_UNLOCKED) {
  return premium === true;
}

export function isLayerLocked(key, premium = PREMIUM_UNLOCKED) {
  if (isChasePackFeature(key)) return !hasChasePack(premium);
  if (premium) return false;
  return !FREE_LAYER_KEYS.includes(key);
}
