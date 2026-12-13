import { useEffect, useRef } from "react";
import L from "leaflet";
import {
  STORM_TRACKS_REFRESH_MS,
  STORM_TRACKS_URL,
  parseStormTracks,
  readStormTracksFixtureFlag,
  stormTrackPopupHtml,
  stormTracksFixture,
  tracksInBounds,
} from "@/lib/radar/stormTracks";

const isDev = Boolean(import.meta.env && import.meta.env.DEV);

// Tactical palette: phosphor-green vector on a dark casing, amber timed waypoints, cyan cell origin.
// Everything carries a dark halo so it reads over reflectivity and velocity.
const GREEN = "#4ade80";
const AMBER = "#fbbf24";
const CYAN = "#22d3ee";
const CASING = "#020617";

/** Below this zoom only the line, arrowhead and origin are drawn; waypoint dots appear when zoomed in. */
const DOTS_MIN_ZOOM = 7;
/** Minute labels next to the waypoint dots appear at street-scale zoom only. */
const LABELS_MIN_ZOOM = 9;
/** Hard cap on drawn tracks per refresh so a national view stays fast and legible. */
const MAX_DRAWN = 400;

const POPUP_CLASS = "ynk-trk-popup";

const ORIGIN_SVG =
  '<svg width="22" height="22" viewBox="0 0 22 22" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
  '<circle cx="11" cy="11" r="10" fill="' + CASING + '" fill-opacity="0.85"/>' +
  '<circle cx="11" cy="11" r="6" fill="' + CASING + '" fill-opacity="0.5" stroke="' + CYAN + '" stroke-width="2.6"/>' +
  '<circle cx="11" cy="11" r="1.8" fill="' + CYAN + '"/></svg>';

function originIcon() {
  return L.divIcon({
    className: "ynk-trk-icon ynk-trk-origin",
    html: ORIGIN_SVG,
    iconSize: [22, 22],
    iconAnchor: [11, 11],
  });
}

// Arrow drawn pointing north, then rotated to the heading the storm travels toward.
function arrowIcon(headingDeg) {
  const svg =
    '<svg width="24" height="24" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" style="transform:rotate(' +
    headingDeg.toFixed(1) + 'deg)">' +
    '<path d="M12 1.5 L20 20 L12 15.5 L4 20 Z" fill="' + CASING + '" fill-opacity="0.9" stroke="' + CASING + '" stroke-width="3" stroke-linejoin="round"/>' +
    '<path d="M12 4 L18 18 L12 14.8 L6 18 Z" fill="' + GREEN + '" stroke="' + GREEN + '" stroke-width="1" stroke-linejoin="round"/></svg>';
  return L.divIcon({ className: "ynk-trk-icon ynk-trk-arrow", html: svg, iconSize: [24, 24], iconAnchor: [12, 12] });
}

function labelIcon(minutes) {
  return L.divIcon({
    className: "ynk-trk-label",
    html: "<span>" + minutes + "</span>",
    iconSize: [24, 14],
    iconAnchor: [-6, 7],
  });
}

function boundsBox(map) {
  const b = map.getBounds().pad(0.25);
  return [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()];
}

export default function StormTracksLayer({ map, enabled }) {
  const groupRef = useRef(null);

  useEffect(() => {
    if (!map || !enabled) return undefined;

    const group = L.layerGroup().addTo(map);
    groupRef.current = group;
    let cancelled = false;
    let controller = null;
    let payload = null;
    // Redrawing rebuilds the markers, which would close a popup the user is reading (opening a popup
    // pans the map, which fires moveend). So a redraw waits until our popup closes.
    let popupOpen = false;
    let pendingDraw = false;
    const isOurs = (event) => event && event.popup && event.popup.options.className === POPUP_CLASS;
    const onPopupOpen = (event) => {
      if (isOurs(event)) popupOpen = true;
    };
    const onPopupClose = (event) => {
      if (!isOurs(event)) return;
      popupOpen = false;
      if (pendingDraw) draw();
    };
    const useFixture =
      typeof window !== "undefined" && readStormTracksFixtureFlag(window.location.search, isDev);

    // Re-parse the cached payload on every draw so cells that age past the cutoff drop out even if a
    // refresh fails, and only draw what is near the viewport.
    const draw = () => {
      if (popupOpen) {
        pendingDraw = true;
        return;
      }
      pendingDraw = false;
      group.clearLayers();
      if (!payload) return;
      const now = Date.now();
      const zoom = map.getZoom();
      const tracks = tracksInBounds(parseStormTracks(payload, now), boundsBox(map)).slice(-MAX_DRAWN);
      tracks.forEach((track) => {
        const origin = [track.lat, track.lon];
        const points = [origin, ...track.waypoints.map((w) => [w.lat, w.lon])];
        const end = track.waypoints[track.waypoints.length - 1];
        const part = L.featureGroup();

        // Wide invisible line so a finger can hit the track, then dark casing, then the vector itself.
        L.polyline(points, { color: CASING, weight: 22, opacity: 0, interactive: true }).addTo(part);
        L.polyline(points, { color: CASING, weight: 6, opacity: 0.8, interactive: false }).addTo(part);
        L.polyline(points, { color: GREEN, weight: 2.5, opacity: 0.95, dashArray: "7 6", interactive: false }).addTo(part);

        if (zoom >= DOTS_MIN_ZOOM) {
          track.waypoints.slice(0, -1).forEach((w) => {
            L.circleMarker([w.lat, w.lon], {
              radius: 4.5, color: CASING, weight: 2, fillColor: AMBER, fillOpacity: 1, interactive: true,
            }).addTo(part);
            if (zoom >= LABELS_MIN_ZOOM) {
              L.marker([w.lat, w.lon], { icon: labelIcon(w.minutes), interactive: false, keyboard: false }).addTo(part);
            }
          });
        }
        L.marker([end.lat, end.lon], {
          icon: arrowIcon(track.headingDeg), interactive: true, keyboard: false, title: "Storm track " + track.stormId,
        }).addTo(part);
        if (zoom >= LABELS_MIN_ZOOM) {
          L.marker([end.lat, end.lon], { icon: labelIcon(end.minutes), interactive: false, keyboard: false }).addTo(part);
        }
        L.marker(origin, {
          icon: originIcon(), zIndexOffset: 400, keyboard: false, title: "Storm " + track.stormId,
        }).addTo(part);

        part.bindPopup(stormTrackPopupHtml(track, now), { className: POPUP_CLASS, maxWidth: 260, autoPanPaddingTopLeft: [12, 100], autoPanPaddingBottomRight: [12, 90] });
        part.addTo(group);
      });
    };

    const load = async () => {
      if (useFixture) {
        const center = map.getCenter();
        payload = stormTracksFixture([center.lat, center.lng]);
        draw();
        return;
      }
      if (controller) controller.abort();
      controller = new AbortController();
      try {
        // Plain GET, no query string, no cookies, no referrer: nothing about the user is sent.
        const response = await fetch(STORM_TRACKS_URL, {
          signal: controller.signal,
          credentials: "omit",
          referrerPolicy: "no-referrer",
          cache: "no-store",
        });
        if (!response.ok) return;
        const next = await response.json();
        if (cancelled) return;
        payload = next;
        draw();
      } catch {
        // Fail quietly. Tracks from the last good fetch stay until they age out on the next draw.
      }
    };

    load();
    const timer = window.setInterval(load, STORM_TRACKS_REFRESH_MS);
    map.on("moveend", draw);
    map.on("popupopen", onPopupOpen);
    map.on("popupclose", onPopupClose);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      map.off("moveend", draw);
      map.off("popupopen", onPopupOpen);
      map.off("popupclose", onPopupClose);
      if (controller) controller.abort();
      if (map.hasLayer(group)) map.removeLayer(group);
      groupRef.current = null;
    };
  }, [map, enabled]);

  return null;
}
