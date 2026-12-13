import { isNativePlatform } from "./native/runtime.js";
import { getChasePackEntitlement } from "./chasePackBilling.js";

/**
 * Free web preview vs the paid app.
 * The native (Capacitor) app is a $9.99 one-time purchase, so everything is unlocked there except the
 * optional $29.99/yr Chase Pack subscription (velocity, rotation, storm tracks; see hasChasePack()).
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

/**
 * Chase Pack: the optional $29.99/yr auto-renewable subscription in the native app.
 * It holds base velocity, storm-relative velocity, rotation markers (MESO/TVS couplet detection) and
 * storm tracks. Every call site asks hasChasePack(), so the paid tier lives in one place.
 *
 * hasChasePack() is true for:
 *   - the Owner's Edition build (VITE_OWNERS_EDITION=true), always, on web or native;
 *   - the native app with an active, store-verified (or cached, see chasePackBilling.js) subscription;
 *   - the native app when the paywall is switched off with VITE_CHASE_PACK_PAYWALL=off (v1.0 behavior,
 *     for a build that ships before the store product is live).
 * It is false on the public web and for unsubscribed native users.
 */
export const CHASE_PACK_PRODUCTS = ["velocity", "stormRelative"];
export const CHASE_PACK_LAYER_KEYS = ["rotation", "stormTracks"];

/** What the Chase Pack includes, shown on the paywall and in Settings. */
export const CHASE_PACK_FEATURES = [
  "Base velocity",
  "Storm-relative velocity",
  "Rotation / couplet detection (MESO and TVS markers)",
  "Storm tracks",
];

/** VITE_CHASE_PACK_PAYWALL=off ships the native app with the Chase Pack included. Anything else enforces it. */
export function isChasePackPaywallEnabled(flag = import.meta.env?.VITE_CHASE_PACK_PAYWALL) {
  return flag !== "off";
}

export const CHASE_PACK_PAYWALL_ENABLED = isChasePackPaywallEnabled();

export function isChasePackFeature(key) {
  return CHASE_PACK_LAYER_KEYS.includes(key) || CHASE_PACK_PRODUCTS.includes(key);
}

export function hasChasePack({
  ownersEdition = OWNERS_EDITION,
  native = isNativePlatform(),
  subscribed = getChasePackEntitlement(),
  paywall = CHASE_PACK_PAYWALL_ENABLED,
} = {}) {
  if (ownersEdition === true) return true;
  if (native !== true) return false;
  if (paywall === false) return true;
  return subscribed === true;
}

/**
 * Which lock applies to a feature: null (open), "premium" (web preview: get the app) or
 * "chase-pack" (native app without the subscription: show the Chase Pack sheet).
 */
export function lockKindFor(key, premium = PREMIUM_UNLOCKED, chasePack = hasChasePack()) {
  if (isChasePackFeature(key)) {
    if (!premium) return "premium";
    return chasePack ? null : "chase-pack";
  }
  if (premium) return null;
  return FREE_LAYER_KEYS.includes(key) ? null : "premium";
}

export function radarProductFor(productId, premium = PREMIUM_UNLOCKED, chasePack = hasChasePack()) {
  const id = productId || "reflectivity";
  return isProductLocked(id, premium, chasePack) ? "reflectivity" : id;
}

export function isProductLocked(productId, premium = PREMIUM_UNLOCKED, chasePack = hasChasePack()) {
  if (!PREMIUM_PRODUCTS.includes(productId)) return false;
  return !(premium && chasePack);
}

export function isLayerLocked(key, premium = PREMIUM_UNLOCKED, chasePack = hasChasePack()) {
  return lockKindFor(key, premium, chasePack) !== null;
}

/**
 * Chase Pack status for Settings: "owners" (Owner's Edition), "active" (subscribed), "included"
 * (native build with the paywall switched off), "not-subscribed" (native), or "web" (public web).
 */
export function chasePackStatus({
  ownersEdition = OWNERS_EDITION,
  native = isNativePlatform(),
  subscribed = getChasePackEntitlement(),
  paywall = CHASE_PACK_PAYWALL_ENABLED,
} = {}) {
  if (ownersEdition === true) return "owners";
  if (native !== true) return "web";
  if (paywall === false) return "included";
  return subscribed === true ? "active" : "not-subscribed";
}

export const CHASE_PACK_STATUS_LABELS = {
  owners: "Owner's Edition",
  active: "Active",
  included: "Included",
  "not-subscribed": "Not subscribed",
  web: "In the app",
};
