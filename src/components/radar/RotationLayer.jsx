import { useEffect, useRef } from "react";
import L from "leaflet";
import {
  ROTATION_REFRESH_MS,
  ROTATION_URL,
  parseRotationCells,
  readRotationFixtureFlag,
  rotationFixture,
  rotationPopupHtml,
} from "@/lib/radar/rotation";

const isDev = Boolean(import.meta.env && import.meta.env.DEV);

// TVS: magenta-red diamond with a white edge. MESO: amber ring on a dark disc. Both carry a dark halo
// so they read over every radar color.
const TVS_SVG =
  '<svg width="34" height="34" viewBox="0 0 34 34" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
  '<path d="M17 1 L33 17 L17 33 L1 17 Z" fill="#020617" fill-opacity="0.85"/>' +
  '<path d="M17 5 L29 17 L17 29 L5 17 Z" fill="#ff1f8f" stroke="#ffffff" stroke-width="2.5" stroke-linejoin="round"/>' +
  '<circle cx="17" cy="17" r="3.2" fill="#ffffff"/></svg>';
const MESO_SVG =
  '<svg width="26" height="26" viewBox="0 0 26 26" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
  '<circle cx="13" cy="13" r="12" fill="#020617" fill-opacity="0.85"/>' +
  '<circle cx="13" cy="13" r="8" fill="#020617" fill-opacity="0.55" stroke="#fbbf24" stroke-width="3.5"/>' +
  '<circle cx="13" cy="13" r="2.4" fill="#fbbf24"/></svg>';

function iconFor(kind) {
  const tvs = kind === "TVS";
  return L.divIcon({
    className: `ynk-rot-icon ynk-rot-${tvs ? "tvs" : "meso"}`,
    html: tvs ? TVS_SVG : MESO_SVG,
    iconSize: tvs ? [34, 34] : [26, 26],
    iconAnchor: tvs ? [17, 17] : [13, 13],
    popupAnchor: [0, tvs ? -16 : -12],
  });
}

export default function RotationLayer({ map, enabled }) {
  const groupRef = useRef(null);

  useEffect(() => {
    if (!map || !enabled) return undefined;

    const group = L.layerGroup().addTo(map);
    groupRef.current = group;
    let cancelled = false;
    let controller = null;
    const useFixture =
      typeof window !== "undefined" && readRotationFixtureFlag(window.location.search, isDev);

    const draw = (payload) => {
      const now = Date.now();
      const cells = parseRotationCells(payload, now);
      group.clearLayers();
      cells.forEach((cell) => {
        L.marker([cell.lat, cell.lon], {
          icon: iconFor(cell.kind),
          zIndexOffset: cell.kind === "TVS" ? 1000 : 500,
          keyboard: false,
          title: cell.kind === "TVS" ? "Tornado vortex signature" : "Mesocyclone",
        })
          .bindPopup(rotationPopupHtml(cell, now), { className: "ynk-rot-popup", maxWidth: 240 })
          .addTo(group);
      });
    };

    const load = async () => {
      if (useFixture) {
        const center = map.getCenter();
        draw(rotationFixture([center.lat, center.lng]));
        return;
      }
      if (controller) controller.abort();
      controller = new AbortController();
      try {
        // Plain GET, no query string, no cookies, no referrer: nothing about the user is sent.
        const response = await fetch(ROTATION_URL, {
          signal: controller.signal,
          credentials: "omit",
          referrerPolicy: "no-referrer",
          cache: "no-store",
        });
        if (!response.ok) return;
        const payload = await response.json();
        if (!cancelled) draw(payload);
      } catch {
        // Fail quietly. Markers from the last good fetch stay until they age out on the next refresh.
      }
    };

    load();
    const timer = window.setInterval(load, ROTATION_REFRESH_MS);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      if (controller) controller.abort();
      if (map.hasLayer(group)) map.removeLayer(group);
      groupRef.current = null;
    };
  }, [map, enabled]);

  return null;
}
