import { useEffect } from "react";
import { Link } from "react-router-dom";
import { Map } from "lucide-react";
import LocationPicker from "@/components/forecast/LocationPicker";
import CurrentConditionsCard from "@/components/forecast/CurrentConditionsCard";
import HourlyStrip from "@/components/forecast/HourlyStrip";
import DailyList from "@/components/forecast/DailyList";
import MinutePrecipitation, { rainTimingLabel } from "@/components/forecast/MinutePrecipitation";
import EnvironmentCards from "@/components/forecast/EnvironmentCards";
import AlertBanner from "@/components/home/AlertBanner";
import WeatherDetails from "@/components/forecast/WeatherDetails";
import LegacyBrand from "@/components/home/LegacyBrand";
import GetAlertsButton from "@/components/notifications/GetAlertsButton";
import WeatherSkeleton from "@/components/home/WeatherSkeleton";
import LoadError from "@/components/LoadError";
import LightningProximityCard from "@/components/forecast/LightningProximityCard";
import StormRiskCard from "@/components/forecast/StormRiskCard";
import RainArrivalAlert from "@/components/radar/RainArrivalAlert";
import SafetyTextCard from "@/components/safety/SafetyTextCard";
import PremiumOnly from "@/components/premium/PremiumOnly";
import PremiumLockedSection from "@/components/premium/PremiumLockedSection";
import useUnifiedWeather from "@/hooks/useUnifiedWeather";
import { fetchPointAlerts } from "@/lib/api/outlook";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { showWeatherSkeleton, weatherQueryCoords } from "@/lib/locationStability";
import { getPref } from "@/lib/prefs";
import { mergeWeatherAlerts } from "@/lib/weather/alertMerge";
import { getMoonPhase } from "@/lib/weather/moon";

export default function WeatherHome() {
  const { coords, locationError, locationLoading, data, isLoading, error, refetch } = useUnifiedWeather();
  const [alertLat, alertLon] = weatherQueryCoords(coords?.latitude, coords?.longitude);
  const alertsQuery = useQuery({
    queryKey: ["point-alerts", alertLat, alertLon],
    enabled: Boolean(coords),
    placeholderData: keepPreviousData,
    staleTime: 120000,
    queryFn: () => fetchPointAlerts(alertLat, alertLon),
  });
  const alerts = mergeWeatherAlerts(alertsQuery.data?.alerts || [], data?.alerts || []);
  const moon = getMoonPhase();
  const showLoading = showWeatherSkeleton({
    hasData: Boolean(data),
    isLoading: Boolean(coords) && isLoading,
    locationLoading,
  });

  useEffect(() => {
    if (!alerts.length) return undefined;
    if (!getPref("pref_browserAlerts", false)) return undefined;
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return undefined;
    const key = alerts.map((alert) => alert.id || alert.name).join("|");
    if (sessionStorage.getItem("ynk_notified") === key) return undefined;
    sessionStorage.setItem("ynk_notified", key);
    const top = alerts[0];
    try {
      new Notification(top.name || "Weather alert", {
        body: top.description || "Open the briefing for the full alert.",
      });
    } catch {
      /* notification blocked */
    }
    return undefined;
  }, [alerts]);

  return (
    <>
      <PremiumOnly>
        <RainArrivalAlert presentation="inline" />
      </PremiumOnly>
      <LegacyBrand />
      <GetAlertsButton />
      <LocationPicker />
      <AlertBanner alerts={alerts} />
      <PremiumOnly>
        <SafetyTextCard />
      </PremiumOnly>

      {showLoading && <WeatherSkeleton />}

      {!showLoading && locationError && !data && (
        <div className="rounded-2xl border border-white/10 bg-white/5 px-4 py-4 text-sm text-slate-200">
          Search for a city to load WeatherKit conditions. Radar still works without a location.
        </div>
      )}

      {!showLoading && error && !data && (
        <LoadError message="Weather didn't load." onRetry={() => refetch()} />
      )}

      {data?.offlineSnapshot && (
        <p className="rounded-2xl border border-amber-400/30 bg-amber-950/40 px-4 py-3 text-sm text-amber-100">
          Connection problem. Showing the last forecast saved on this device.
        </p>
      )}

      {data && (
        <>
          <CurrentConditionsCard data={data.current} />
          <WeatherDetails data={data} />
          <PremiumOnly fallback={<PremiumLockedSection title="Storm distance" />}>
            <LightningProximityCard coords={coords} />
          </PremiumOnly>
          <PremiumOnly fallback={<PremiumLockedSection title="Severe storm risk" />}>
            <StormRiskCard coords={coords} />
          </PremiumOnly>
          <PremiumOnly fallback={<PremiumLockedSection title="Rain in X minutes" />}>
            <section className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3">
              <h2 className="text-sm font-semibold text-white">{rainTimingLabel(data.minutes)}</h2>
              <div className="mt-3">
                <MinutePrecipitation minutes={data.minutes} hideHeader />
              </div>
            </section>
          </PremiumOnly>
          <PremiumOnly fallback={<PremiumLockedSection title="Hourly forecast" />}>
            <HourlyStrip hours={(data.hourly || []).slice(0, 24)} title="Hourly" />
            <div className="mt-4 text-right">
              <Link to="/Hourly" className="text-sm font-medium text-sky-300">
                Full hourly
              </Link>
            </div>
          </PremiumOnly>
          <PremiumOnly fallback={<PremiumLockedSection title="10-day forecast" />}>
            <DailyList days={(data.daily || []).slice(0, 10)} />
            <div className="mt-4 text-right">
              <Link to="/Daily" className="text-sm font-medium text-sky-300">
                10-day
              </Link>
            </div>
          </PremiumOnly>
          <Link
            to="/Radar"
            className="flex items-center justify-between rounded-2xl border border-white/10 bg-sky-500/15 px-4 py-4 lg:hidden"
          >
            <div>
              <div className="text-sm font-semibold text-white">Radar map</div>
              <div className="text-xs text-slate-300">Open the full-screen map</div>
            </div>
            <Map className="h-6 w-6 text-sky-300" aria-hidden="true" />
          </Link>
          <PremiumOnly fallback={<PremiumLockedSection title="Air quality, UV and pollen" />}>
            <EnvironmentCards coords={coords} />
          </PremiumOnly>
          <PremiumOnly>
          <div className="grid grid-cols-2 gap-2 text-sm">
            <Link to="/Astronomy" className="rounded-2xl border border-white/10 bg-white/5 px-3 py-3">
              <div className="text-xs text-slate-400">Moon</div>
              <div className="mt-1 font-semibold text-white">
                {moon.emoji} {moon.name}
              </div>
            </Link>
            <Link to="/Hurricanes" className="rounded-2xl border border-white/10 bg-white/5 px-3 py-3">
              <div className="text-xs text-slate-400">Tropics</div>
              <div className="mt-1 font-semibold text-white">Hurricane tracker</div>
            </Link>
          </div>
          </PremiumOnly>
          <p className="text-xs text-slate-500">
            {data.source === "weatherkit"
              ? "Conditions from Apple WeatherKit. Open-Meteo fills extra hours."
              : "WeatherKit is unavailable, so this forecast is from Open-Meteo and NWS."}
          </p>
        </>
      )}
    </>
  );
}
