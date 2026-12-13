import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "@/lib/LocationContext";
import { fetchWeatherKit } from "@/lib/api/weatherkit";
import { weatherQueryCoords } from "@/lib/locationStability";
import { notifyRainSoonLocally, rainSoonEnabled } from "@/lib/native/rainNotify";
import { RAIN_SOON_PREF_EVENT } from "@/lib/rainAlert";

const CHECK_MS = 5 * 60 * 1000;

/**
 * Renders nothing. While the app is open and "Rain starting soon" is on, watches WeatherKit's
 * minute-by-minute next hour and shows one notification per incoming rain band. It shares the
 * WeatherKit query with the forecast screens, so it adds no extra requests while those are open.
 */
export default function RainSoonNotifier({ paused = false }) {
  const { location } = useLocation();
  const [enabled, setEnabled] = useState(() => rainSoonEnabled());
  const lat = location?.lat;
  const lon = location?.lon;
  const hasPlace = lat != null && lon != null;
  const [roundedLat, roundedLon] = weatherQueryCoords(lat, lon);

  useEffect(() => {
    const sync = () => setEnabled(rainSoonEnabled());
    window.addEventListener(RAIN_SOON_PREF_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(RAIN_SOON_PREF_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const { data } = useQuery({
    queryKey: ["weatherkit-forecast", roundedLat, roundedLon],
    enabled: enabled && !paused && hasPlace,
    staleTime: 180000,
    refetchInterval: CHECK_MS,
    retry: false,
    queryFn: async () => {
      try {
        return await fetchWeatherKit(roundedLat, roundedLon);
      } catch {
        return null;
      }
    },
  });

  useEffect(() => {
    if (!enabled || paused || !hasPlace || !data?.forecastNextHour) return;
    notifyRainSoonLocally({ forecastNextHour: data.forecastNextHour, placeName: location?.city ? location.label || "" : "", lat, lon }).catch(() => {});
  }, [data, enabled, paused, hasPlace, lat, lon, location?.label]);

  return null;
}
