import { useEffect, useMemo, useState } from "react";
import useUnifiedWeather from "@/hooks/useUnifiedWeather";
import { backgroundScene, readForcedBackground, backgroundIsNight, backgroundIsFrozen, readForcedFlag } from "@/lib/weather/backgroundScene";

// Capped particle counts keep this light on phones.
const RAIN_DROPS = 36;
const SNOW_FLAKES = 32;

// Deterministic pseudo-random so the layout is stable between renders.
function seeded(i, salt) {
  const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function makeParticles(count, salt) {
  return Array.from({ length: count }, (_, i) => ({
    id: i,
    left: (seeded(i, salt) * 104 - 2).toFixed(2),
    delay: (-seeded(i, salt + 1) * 6).toFixed(2),
    duration: seeded(i, salt + 2),
    size: seeded(i, salt + 3),
    drift: (seeded(i, salt + 4) * 2 - 1).toFixed(2),
    opacity: seeded(i, salt + 5),
  }));
}

function useDocumentHidden() {
  const [hidden, setHidden] = useState(() => typeof document !== "undefined" && document.hidden);
  useEffect(() => {
    const onChange = () => setHidden(document.hidden);
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, []);
  return hidden;
}

function Rain({ drops }) {
  return (
    <div className="ynk-bg-rain-layer">
      {drops.map((d) => (
        <span
          key={d.id}
          className="ynk-bg-drop"
          style={{
            left: d.left + "%",
            height: 46 + d.size * 40 + "px",
            opacity: 0.25 + d.opacity * 0.35,
            animationDuration: 0.75 + d.duration * 0.5 + "s",
            animationDelay: d.delay + "s",
            // Used only when prefers-reduced-motion stops the fall, so the
            // frozen drops stay spread down the screen instead of piling up
            // along the top edge.
            "--ynk-static-top": (seeded(d.id, 6) * 100).toFixed(2) + "%",
          }}
        />
      ))}
    </div>
  );
}

function Snow({ flakes }) {
  return (
    <div className="ynk-bg-snow-layer">
      {flakes.map((f) => {
        const size = 5 + f.size * 5;
        return (
          <span
            key={f.id}
            className="ynk-bg-flake"
            style={{
              left: f.left + "%",
              width: size + "px",
              height: size + "px",
              opacity: 0.55 + f.opacity * 0.4,
              "--ynk-flake-drift": 30 * f.drift + "px",
              animationDuration: 9 + f.duration * 8 + "s",
              animationDelay: d6(f.delay) + "s",
              "--ynk-static-top": (seeded(f.id, 12) * 100).toFixed(2) + "%",
            }}
          />
        );
      })}
    </div>
  );
}

// Snow falls slowly, so spread the (negative) delays over a longer window.
function d6(delay) {
  return (Number(delay) * 2.5).toFixed(2);
}

/**
 * Weather-matched background layer for the app shell. Sits behind all page
 * content (z-index -1 inside the shell's stacking context) and never draws over
 * the radar imagery, which paints its own opaque base map.
 */
export default function WeatherBackground() {
  const { current, coords } = useUnifiedWeather();
  const hidden = useDocumentHidden();
  const forced = readForcedBackground(
    typeof window !== "undefined" ? window.location.search : "",
    Boolean(import.meta.env && import.meta.env.DEV)
  );
  const scene = backgroundScene(current, { hasLocation: Boolean(coords), forced });
  const search = typeof window !== "undefined" ? window.location.search : "";
  const isDev = Boolean(import.meta.env && import.meta.env.DEV);
  const night = backgroundIsNight(current, {
    hasLocation: Boolean(coords),
    forced: readForcedFlag(search, "night", isDev),
  });
  const frozen = backgroundIsFrozen(current, { forced: readForcedFlag(search, "frozen", isDev) });

  const drops = useMemo(() => makeParticles(RAIN_DROPS, 1), []);
  const flakes = useMemo(() => makeParticles(SNOW_FLAKES, 7), []);

  const showRain = scene === "rain" || scene === "storm";

  return (
    <div
      className={"ynk-weather-bg ynk-bg-" + scene + (night ? " ynk-is-night" : "") +
        (frozen ? " ynk-is-frozen" : "") +
        (hidden ? " ynk-bg-paused" : "")}
      data-weather-bg={scene}
      data-night={night ? "1" : "0"}
      data-frozen={frozen ? "1" : "0"}
      aria-hidden="true"
    >
      {(scene === "cloudy") && (
        <div className="ynk-bg-clouds">
          <span className="ynk-bg-cloud ynk-bg-cloud-a" />
          <span className="ynk-bg-cloud ynk-bg-cloud-b" />
          <span className="ynk-bg-cloud ynk-bg-cloud-c" />
        </div>
      )}
      {scene === "fog" && (
        <div className="ynk-bg-mist">
          <span className="ynk-bg-mist-band ynk-bg-mist-a" />
          <span className="ynk-bg-mist-band ynk-bg-mist-b" />
          <span className="ynk-bg-mist-band ynk-bg-mist-c" />
        </div>
      )}
      {showRain && <Rain drops={drops} />}
      {scene === "storm" && <div className="ynk-bg-lightning" />}
      {scene === "snow" && <Snow flakes={flakes} />}
      {frozen && <div className="ynk-bg-frost" />}
    </div>
  );
}
