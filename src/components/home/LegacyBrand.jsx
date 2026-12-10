import { Link } from "react-router-dom";
import { Globe2, Radio, Radar } from "lucide-react";

const LINKS = [
  { to: "/Radar", label: "Launch radar", icon: Radar },
  { to: "/Radio", label: "NOAA radio", icon: Radio },
  { to: "/Globe", label: "3D globe", icon: Globe2 },
];

/** Compact brand row at the top of Now, so current conditions are the first thing people see. */
export default function LegacyBrand() {
  return (
    <section
      data-brand-compact="true"
      className="flex items-center gap-2.5 rounded-2xl border border-[#00ff9c]/30 bg-black/70 px-2.5 py-2 backdrop-blur-md"
    >
      <img
        src="/neon/logo-1.png"
        alt="YouNeeK neon sign"
        className="h-9 w-14 shrink-0 rounded-lg bg-black object-cover"
      />
      <div className="min-w-0 flex-1 leading-tight">
        <h2 className="truncate text-[13px] font-bold tracking-tight text-white">YouNeeK™ Pro Radar™</h2>
        <p className="truncate text-[10px] text-white/60">
          By <span className="text-[#00ff9c]">Andrew Gray</span>
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {LINKS.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.to}
              to={item.to}
              aria-label={item.label}
              title={item.label}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-[#00ff9c]/25 bg-black text-[#00ff9c]"
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
            </Link>
          );
        })}
      </div>
    </section>
  );
}
