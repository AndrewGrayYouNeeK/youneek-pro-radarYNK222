// "Rain starting in X min" notifications on this device.
// Native: a Capacitor local notification right away. Web: the Web Notifications API, only if the
// user already granted permission. Nothing here ever asks for permission on its own; only
// enableRainSoon() does, and only from the Settings toggle.
import { Capacitor } from "@capacitor/core";
import { LocalNotifications } from "@capacitor/local-notifications";
import { isNativePlatform } from "./runtime.js";
import { readNotifyPermission, requestNotifyPermission } from "./pushAlerts.js";
import { PUSH_REGISTRATION_KEY, RAIN_CHANNEL_ID, localNotificationId, parseRegistration, serverPushActive } from "@/lib/push/pushClient";
import {
  RAIN_SOON_PREF_EVENT,
  RAIN_SOON_PREF_KEY,
  RAIN_SOON_STATE_KEY,
  parseState,
  planRainNotification,
  readRainSoonEnabled,
} from "@/lib/rainAlert";

let channelReady = false;

function storage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function rainSoonEnabled() {
  return readRainSoonEnabled(storage());
}

function announcePrefChange() {
  try {
    window.dispatchEvent(new Event(RAIN_SOON_PREF_EVENT));
  } catch {
    /* no window */
  }
}

async function ensureRainChannel() {
  if (channelReady || Capacitor.getPlatform() !== "android") return;
  try {
    await LocalNotifications.createChannel({
      id: RAIN_CHANNEL_ID,
      name: "Rain starting soon",
      description: "A heads-up when rain or snow is about to start at your location",
      importance: 4,
      visibility: 1,
      vibration: true,
      lights: true,
      lightColor: "#38BDF8",
    });
  } catch {
    /* older Android or plugin missing */
  }
  channelReady = true;
}

/** Notification permission already granted? Never prompts. */
export async function rainPermissionGranted() {
  if (isNativePlatform()) return (await readNotifyPermission()) === "granted";
  return typeof Notification !== "undefined" && Notification.permission === "granted";
}

/**
 * Called from the Settings toggle only. Turning it on asks the OS for notification permission;
 * if the user says no, the preference stays off. Returns { enabled, permission }.
 */
export async function setRainSoon(enabled) {
  const store = storage();
  if (!enabled) {
    store?.setItem(RAIN_SOON_PREF_KEY, "false");
    announcePrefChange();
    return { enabled: false, permission: "unknown" };
  }
  let permission = "unknown";
  if (isNativePlatform()) {
    permission = await requestNotifyPermission();
  } else if (typeof Notification !== "undefined") {
    permission = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
  }
  if (permission !== "granted") {
    store?.setItem(RAIN_SOON_PREF_KEY, "false");
    announcePrefChange();
    return { enabled: false, permission };
  }
  store?.setItem(RAIN_SOON_PREF_KEY, "true");
  announcePrefChange();
  return { enabled: true, permission };
}

function cellKey(lat, lon) {
  const la = Number(lat);
  const lo = Number(lon);
  if (!Number.isFinite(la) || !Number.isFinite(lo)) return null;
  return la.toFixed(1) + "," + lo.toFixed(1);
}

function serverCoversRain() {
  const registration = parseRegistration(storage()?.getItem(PUSH_REGISTRATION_KEY));
  return serverPushActive(registration) && registration?.rainSoon === true;
}

/**
 * Check WeatherKit's next-hour data and notify once per incoming rain band.
 * Returns { sent, reason }. Safe to call on every refresh: cooldown state lives in localStorage.
 */
export async function notifyRainSoonLocally({ forecastNextHour, placeName = "", lat, lon, now = Date.now() } = {}) {
  const store = storage();
  if (!store) return { sent: false, reason: "no-storage" };
  const native = isNativePlatform();
  // The Worker pushes to this phone already (and shows it while closed); skip to avoid doubles.
  if (native && serverCoversRain()) return { sent: false, reason: "server-push" };
  const plan = planRainNotification({
    enabled: rainSoonEnabled(),
    forecastNextHour,
    now,
    placeName,
    state: parseState(store.getItem(RAIN_SOON_STATE_KEY)),
    cell: cellKey(lat, lon),
  });
  if (!plan.send) return { sent: false, reason: plan.reason };
  if (!(await rainPermissionGranted())) return { sent: false, reason: "permission" };

  const { detection } = plan;
  try {
    if (native) {
      await ensureRainChannel();
      await LocalNotifications.schedule({
        notifications: [
          {
            id: localNotificationId("rain-soon"),
            title: detection.title,
            body: detection.body,
            channelId: RAIN_CHANNEL_ID,
            extra: { route: "/Radar", kind: "rain-soon" },
          },
        ],
      });
    } else {
      new Notification(detection.title, { body: detection.body, tag: "rain-soon", icon: "/favicon.ico" });
    }
  } catch {
    return { sent: false, reason: "delivery-failed" };
  }
  store.setItem(RAIN_SOON_STATE_KEY, JSON.stringify(plan.nextState));
  return { sent: true, reason: plan.reason };
}
