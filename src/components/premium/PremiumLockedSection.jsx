import { Lock } from "lucide-react";
import PremiumPill from "@/components/premium/PremiumPill";

/** Locked placeholder for a premium sub-section on a free web page. Uses the existing Premium pill. */
export default function PremiumLockedSection({ title }) {
  return (
    <section
      data-premium-locked-section="web"
      className="ynk-frost flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-2xl border border-white/10 bg-white/5 px-4 py-3"
    >
      <h2 className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-300">
        <Lock className="h-3.5 w-3.5 shrink-0 text-emerald-300" aria-hidden="true" />
        <span>{title}</span>
      </h2>
      <PremiumPill className="shrink-0" />
    </section>
  );
}
