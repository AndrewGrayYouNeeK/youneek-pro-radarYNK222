// Pure view logic for the "Get Alerts" button. No Capacitor imports, so node --test can load it.

export const GET_ALERTS_LABEL = "Get Alerts";
export const ALERTS_ON_LABEL = "Alerts On";

export const ALERTS_DENIED_NOTE =
  "Notifications are blocked for this app. Open your phone's Settings, find YouNeeK Pro Radar, and turn on Notifications, then tap Get Alerts again.";

export const ALERTS_WEB_NOTE =
  "Severe weather alerts that reach you with the app closed come with the YouNeeK Pro Radar app for iPhone and Android.";

export const ALERTS_NO_LOCATION_NOTE =
  "Alerts need a location. Allow location (While Using the App) or search for your city, then tap Get Alerts again.";

export const ALERTS_ON_NOTE =
  "On. Tornado, Severe Thunderstorm, and Flash Flood Warnings for your area reach this phone, even when the app is closed.";

/**
 * Which look the button shows.
 * - web: free web version (backend has no Web Push), explain and link to the app.
 * - denied: native, notification permission blocked.
 * - on: native, permission granted and user has not turned alerts off.
 * - off: native, not asked yet or user turned alerts off.
 */
export function getAlertsState({ native, permission, optedOut = false } = {}) {
  if (!native) return "web";
  if (permission === "denied") return "denied";
  if (permission === "granted" && !optedOut) return "on";
  return "off";
}

/** Dev-only preview for screenshots: ?alertsPreview=native-off|native-on|native-denied. Ignored in production. */
export function readAlertsPreview(search, isDev = false) {
  if (!isDev) return "";
  try {
    const value = (new URLSearchParams(search || "").get("alertsPreview") || "").trim().toLowerCase();
    return ["native-off", "native-on", "native-denied"].includes(value) ? value : "";
  } catch {
    return "";
  }
}
