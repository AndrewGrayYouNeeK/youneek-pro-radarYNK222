import { SAFETY_DISCLAIMER } from "@/lib/safety/disclaimer";

/** One short, plain line. Same wording everywhere the safety texts appear. */
export default function SafetyDisclaimer({ className = "" }) {
  return (
    <p data-safety-disclaimer="true" className={"text-[11px] leading-snug text-slate-400 " + className}>
      {SAFETY_DISCLAIMER}
    </p>
  );
}
