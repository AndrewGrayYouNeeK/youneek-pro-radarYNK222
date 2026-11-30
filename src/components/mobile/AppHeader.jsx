import { ChevronLeft, Home } from "lucide-react";
import { useLocation } from "react-router-dom";
import { useNavigationStack } from "@/lib/NavigationStack";
import { MARKETING_URL } from "@/lib/sites";

const TITLES = {
  "/Radar": "YouNeeK™ ProRadar™",
  "/Forecast": "Forecast",
  "/Globe": "3D Radar Globe",
  "/More": "More",
  "/AirQuality": "Air quality",
  "/Pollen": "Pollen & allergy",
  "/Lightning": "Lightning",
  "/Hurricanes": "Hurricane tracker",
  "/Fires": "Fire Center",
  "/Briefing": "Weather briefing",
  "/Cameras": "Weather cameras",
  "/Wildfire": "Wildfires",
  "/Health": "Health & sports",
  "/News": "Weather news",
  "/Astronomy": "Sun & moon",
  "/Radio": "NOAA Weather Radio",
  "/Contacts": "Contacts",
  "/Settings": "Settings",
  "/Privacy": "Privacy",
  "/Intercept": "Storm intercept",
  "/MapLayers": "Map layers",
};

// Small raised ™ so "YouNeeK™ ProRadar™" fits a 375 pt header without truncating.
function withSmallMarks(text) {
  const parts = String(text).split("™");
  if (parts.length === 1) return text;
  return parts.map((part, index) => (
    <span key={index}>
      {part}
      {index < parts.length - 1 && <span className="ml-px align-super text-[0.55em] font-medium">™</span>}
    </span>
  ));
}

export default function AppHeader({ title }) {
  const location = useLocation();
  const { goBack } = useNavigationStack();
  const resolvedTitle = title || TITLES[location.pathname] || "YouNeeK™ Pro Radar™";
  const showBack = !["/", "/Hourly", "/Daily", "/Radar", "/More"].includes(location.pathname);

  return (
    <header className="sticky top-0 z-[1700] shrink-0 border-b border-white/10 bg-slate-950/95 backdrop-blur-xl">
      <div
        className="mx-auto flex w-full max-w-6xl items-center justify-between px-4"
        style={{
          paddingTop: "calc(0.35rem + env(safe-area-inset-top))",
          paddingBottom: "0.35rem",
          minHeight: "calc(3.5rem + env(safe-area-inset-top))",
        }}
      >
        <div className="flex min-w-0 items-center gap-2">
          {showBack ? (
            <button
              type="button"
              onClick={() => goBack()}
              aria-label="Go back"
              className="flex h-11 w-11 items-center justify-center rounded-full text-white transition-colors hover:bg-white/10"
            >
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            </button>
          ) : (
            <a
              href={MARKETING_URL}
              aria-label="YouNeeK website"
              className="flex h-11 w-11 items-center justify-center rounded-full text-white transition-colors hover:bg-white/10"
            >
              <Home className="h-5 w-5" aria-hidden="true" />
            </a>
          )}
          <h1 className="truncate text-lg font-semibold text-white">{withSmallMarks(resolvedTitle)}</h1>
        </div>
        <div className="h-11 w-11" />
      </div>
    </header>
  );
}
