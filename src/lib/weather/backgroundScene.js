import { skyTheme } from "./skyTheme.js";

/**
 * Weather-matched app background.
 *
 * Reuses skyTheme()'s WeatherKit condition-code / WMO weather-code / day-night
 * mapping, then collapses its 9 scenes into the 7 background looks:
 *   clear-night  starry night sky (also the fallback when there is no data or no location)
 *   clear-day    blue sky gradient
 *   cloudy       grey-blue sky with soft drifting clouds (partly cloudy, overcast, cloudy night)
 *   rain         dark grey sky with falling rain streaks
 *   storm        dark sky with rain and occasional soft lightning
 *   snow         falling snowflakes
 *   fog          misty layer
 */
export const BACKGROUND_SCENES = ["clear-night", "clear-day", "cloudy", "rain", "storm", "snow", "fog"];
export const FALLBACK_BACKGROUND = "clear-night";

const SCENE_TO_BACKGROUND = {
  storm: "storm",
  snow: "snow",
  rain: "rain",
  fog: "fog",
  overcast: "cloudy",
  partly: "cloudy",
  "partly-night": "cloudy",
  "clear-night": "clear-night",
  clear: "clear-day",
};

/**
 * @param {object|null} current  data.current.current from useUnifiedWeather (or null)
 * @param {object} [options]
 * @param {boolean} [options.hasLocation=true]  false when no location is set
 * @param {string} [options.forced]  dev-only override (?bg=...)
 */
export function backgroundScene(current, { hasLocation = true, forced = "" } = {}) {
  const force = String(forced || "").trim().toLowerCase();
  if (BACKGROUND_SCENES.includes(force)) return force;
  if (!hasLocation || !current) return FALLBACK_BACKGROUND;

  const hasCode =
    (current.weather_code !== undefined && current.weather_code !== null) ||
    Boolean(String(current.condition_code || "").trim());
  if (!hasCode) return FALLBACK_BACKGROUND;

  const theme = skyTheme({
    weatherCode: current.weather_code,
    conditionCode: current.condition_code,
    daylight: current.daylight,
    precipitationIntensity: current.precipitation_intensity,
  });
  return SCENE_TO_BACKGROUND[theme.name] || FALLBACK_BACKGROUND;
}

/** Dev-only ?bg=<scene> override. Ignored in production builds. */
export function readForcedBackground(search, isDev = false) {
  if (!isDev) return "";
  try {
    const value = new URLSearchParams(search || "").get("bg") || "";
    return BACKGROUND_SCENES.includes(value) ? value : "";
  } catch {
    return "";
  }
}
