
import { useCallback, useEffect, useState } from "react";
import { Bell, BellRing, ExternalLink } from "lucide-react";
import { App as CapacitorApp } from "@capacitor/app";
import { useLocation } from "@/lib/LocationContext";
import { isNativePlatform } from "@/lib/native/runtime";
import { openExternalUrl } from "@/lib/native/openExternal";
import {
  alertsOptedOut,
  dropServerRegistration,
  openNotificationSettings,
  readNotifyPermission,
  requestNotifyPermission,
  setAlertsOptedOut,
  syncPushRegistration,
} from "@/lib/native/pushAlerts";
import { readLocationPermission, requestLocationPermission } from "@/lib/location/locationPermission";
import { MARKETING_URL } from "@/lib/sites";
import {
  ALERTS_DENIED_NOTE,
  ALERTS_NO_LOCATION_NOTE,
  ALERTS_ON_LABEL,
  ALERTS_ON_NOTE,
  ALERTS_WEB_NOTE,
  GET_ALERTS_LABEL,
  getAlertsState,
  readAlertsPreview,
} from "@/lib/push/getAlerts";

const BUTTON =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border px-4 py-2 font-mono text-[12px] font-bold uppercase tracking-[0.16em] transition-colors disabled:opacity-60";
const GREEN = "border-emerald-400/70 bg-emerald-400/15 text-emerald-200 shadow-[0_0_16px_rgba(52,211,153,0.25)] hover:bg-emerald-400/25";
const ON = "border-emerald-300/80 bg-emerald-400/25 text-emerald-100 shadow-[0_0_18px_rgba(52,211,153,0.35)]";

/**
 * "Get Alerts" button.
 * Native: asks for notification permission (and location While In Use when missing), then registers
 * this phone with the existing push backend (token + ~11 km rounded location). When on, shows
 * "Alerts On" with Turn off, which unregisters the phone.
 * Web: the backend has no Web Push, so it explains that alerts come with the app and links to the landing page.
 */
export default function GetAlertsButton({ className = "" }) {
  const { location, detectGPS } = useLocation();
  const preview = readAlertsPreview(
    typeof window !== "undefined" ? window.location.search : "",
    Boolean(import.meta.env && import.meta.env.DEV)
  );
  const native = isNativePlatform() || preview.startsWith("native-");
  const [permission, setPermission] = useState(() =>
    preview ? { "native-on": "granted", "native-denied": "denied", "native-off": "prompt" }[preview] : "unknown"
  );
  const [optedOut, setOptedOut] = useState(() => alertsOptedOut());
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [webOpen, setWebOpen] = useState(false);

  const refresh = useCallback(async () => {
    if (preview || !isNativePlatform()) return;
    setPermission(await readNotifyPermission());
    setOptedOut(alertsOptedOut());
  }, [preview]);

  useEffect(() => {
    refresh();
    if (!isNativePlatform()) return undefined;
    let handle = null;
    CapacitorApp.addListener("resume", () => refresh()).then((h) => { handle = h; }).catch(() => {});
    return () => handle?.remove?.();
  }, [refresh]);

  const state = getAlertsState({ native, permission, optedOut });

  const enable = async () => {
    if (preview) return;
    setBusy(true);
    setNote("");
    try {
      const current = await readNotifyPermission();
      if (current === "denied") {
        setPermission("denied");
        return;
      }
      const next = current === "prompt" ? await requestNotifyPermission() : current;
      setPermission(next);
      if (next !== "granted") return;
      setAlertsOptedOut(false);
      setOptedOut(false);

      let place = location;
      const loc = await readLocationPermission();
      if (loc.permission !== "granted") {
        const asked = await requestLocationPermission();
        if (asked === "granted" && (!place || place.source === "gps")) {
          place = (await detectGPS().catch(() => null)) || place;
        }
      }
      if (!place || place.lat == null || place.lon == null) {
        setNote(ALERTS_NO_LOCATION_NOTE);
        return;
      }
      // Reuses the existing registration: push token + location rounded to ~11 km.
      await syncPushRegistration({ lat: place.lat, lon: place.lon }).catch(() => {});
    } finally {
      setBusy(false);
    }
  };

  const turnOff = async () => {
    if (preview) return;
    setBusy(true);
    try {
      setAlertsOptedOut(true);
      setOptedOut(true);
      await dropServerRegistration();
      setNote("");
    } finally {
      setBusy(false);
    }
  };

  if (state === "web") {
    return (
      <div className={"flex flex-col gap-2 " + className} data-get-alerts="web">
        <button type="button" onClick={() => setWebOpen((v) => !v)} aria-expanded={webOpen} className={BUTTON + " " + GREEN + " self-start"}>
          <Bell className="h-4 w-4" aria-hidden="true" />
          {GET_ALERTS_LABEL}
        </button>
        {webOpen && (
          <div role="status" className="rounded-xl border border-emerald-400/40 bg-slate-950/85 px-3 py-2 font-mono text-[11px] leading-snug text-emerald-100">
            <p>{ALERTS_WEB_NOTE}</p>
            <a
              href={MARKETING_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => {
                e.preventDefault();
                openExternalUrl(MARKETING_URL);
              }}
              className="mt-2 inline-flex items-center gap-1 font-bold uppercase tracking-[0.12em] text-emerald-300 underline"
            >
              Get the app <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={"flex flex-col gap-2 " + className} data-get-alerts={state}>
      <div className="flex flex-wrap items-center gap-2">
        {state === "on" ? (
          <>
            <span className={BUTTON + " " + ON} role="status">
              <BellRing className="h-4 w-4" aria-hidden="true" />
              {ALERTS_ON_LABEL}
            </span>
            <button
              type="button"
              onClick={turnOff}
              disabled={busy}
              className="min-h-11 rounded-xl border border-slate-500/50 px-3 font-mono text-[11px] uppercase tracking-[0.14em] text-slate-300 hover:bg-white/5 disabled:opacity-60"
            >
              Turn off
            </button>
          </>
        ) : (
          <button type="button" onClick={enable} disabled={busy} className={BUTTON + " " + GREEN}>
            <Bell className="h-4 w-4" aria-hidden="true" />
            {GET_ALERTS_LABEL}
          </button>
        )}
      </div>
      {state === "denied" && (
        <div role="status" className="rounded-xl border border-amber-400/40 bg-slate-950/85 px-3 py-2 font-mono text-[11px] leading-snug text-amber-100">
          <p>{ALERTS_DENIED_NOTE}</p>
          <button type="button" onClick={() => openNotificationSettings()} className="mt-2 font-bold uppercase tracking-[0.12em] text-emerald-300 underline">
            Open Settings
          </button>
        </div>
      )}
      {state === "on" && <p className="font-mono text-[11px] leading-snug text-emerald-200/80">{ALERTS_ON_NOTE}</p>}
      {note && <p role="status" className="font-mono text-[11px] leading-snug text-amber-100">{note}</p>}
    </div>
  );
}
