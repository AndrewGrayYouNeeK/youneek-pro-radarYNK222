import { useEffect } from "react";
import { Check, Crosshair, Lock, X } from "lucide-react";
import useChasePack from "@/hooks/useChasePack";
import { CHASE_PACK_FEATURES } from "@/lib/premium";
import {
  CHASE_PACK_PERIOD_LABEL,
  PRIVACY_POLICY_URL,
  closeChasePackPaywall,
  purchaseChasePack,
  restoreChasePack,
  termsUrl,
} from "@/lib/chasePackBilling";

/** Apple / Google auto-renewal disclosure. Price comes from the store when it has loaded. */
export function chasePackDisclosure(platform, priceString) {
  const store = platform === "android" ? "Google Play account" : "Apple ID account";
  const manage =
    platform === "android"
      ? "Manage or cancel anytime in Google Play > Payments & subscriptions."
      : "Manage or cancel anytime in your App Store account settings.";
  return (
    "Chase Pack is an auto-renewable subscription: " + priceString + " per " + CHASE_PACK_PERIOD_LABEL + ". " +
    "Payment is charged to your " + store + " when you confirm the purchase. " +
    "The subscription renews automatically each " + CHASE_PACK_PERIOD_LABEL + " at the same price unless it is canceled at least 24 hours before the end of the current period. " +
    "Your account is charged for renewal within 24 hours before the current period ends. " +
    manage
  );
}

export function ChasePackSheet({ state, onClose, onSubscribe, onRestore }) {
  const { priceString, platform, status, busy, message, entitled } = state;
  const unavailable = status === "unavailable" || status === "web" || status === "error";
  const priceLabel = priceString + "/yr";
  return (
    <div
      className="fixed inset-0 z-[4000] flex items-end justify-center bg-black/70 px-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] pt-10 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="chase-pack-title"
      data-chase-pack-paywall="open"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="relative max-h-full w-full max-w-md overflow-y-auto rounded-2xl border border-emerald-400/40 bg-slate-950 p-5 text-white shadow-[0_0_40px_rgba(52,211,153,0.15)]">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Chase Pack"
          className="absolute right-3 top-3 rounded-full p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
        <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.22em] text-emerald-300">
          <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
          Chase Pack
        </div>
        <h2 id="chase-pack-title" className="mt-1 text-xl font-bold tracking-tight">
          Chase Pack <span className="text-emerald-300">({priceLabel})</span>
        </h2>
        <p className="mt-1 text-[13px] leading-snug text-slate-400">Velocity and rotation tools for tracking storms.</p>

        <ul className="mt-4 space-y-2" aria-label="Included in Chase Pack">
          {CHASE_PACK_FEATURES.map((feature) => (
            <li key={feature} className="flex items-start gap-2.5 rounded-xl border border-white/5 bg-white/[0.03] px-3 py-2 text-[13px]">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" aria-hidden="true" />
              {feature}
            </li>
          ))}
        </ul>

        {entitled ? (
          <p className="mt-4 rounded-xl border border-emerald-400/40 bg-emerald-400/10 px-3 py-2.5 text-center text-sm font-semibold text-emerald-200">
            Chase Pack is active.
          </p>
        ) : (
          <button
            type="button"
            onClick={onSubscribe}
            disabled={Boolean(busy) || unavailable}
            data-chase-pack-action="subscribe"
            className="mt-4 w-full rounded-xl bg-emerald-400 px-4 py-3 text-[15px] font-bold text-slate-950 transition-opacity disabled:opacity-50"
          >
            {busy === "purchase" ? "Contacting the store…" : "Subscribe — " + priceLabel}
          </button>
        )}
        <button
          type="button"
          onClick={onRestore}
          disabled={Boolean(busy) || status === "web"}
          data-chase-pack-action="restore"
          className="mt-2 w-full rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
        >
          {busy === "restore" ? "Restoring…" : "Restore Purchases"}
        </button>

        {unavailable && !entitled && (
          <p className="mt-3 flex items-start gap-2 text-[12px] leading-snug text-amber-200" data-chase-pack-unavailable="true">
            <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {status === "web"
              ? "Chase Pack is sold in the iPhone and Android app."
              : "Chase Pack is not available from the store yet. Restore Purchases still works if you already subscribed."}
          </p>
        )}
        {message && (
          <p className="mt-3 text-center text-[12px] text-slate-300" role="status">
            {message}
          </p>
        )}

        <p className="mt-4 text-[11px] leading-relaxed text-slate-500" data-chase-pack-disclosure="true">
          {chasePackDisclosure(platform, priceString)}
        </p>
        <div className="mt-2 flex justify-center gap-4 text-[11px]">
          <a href={PRIVACY_POLICY_URL} target="_blank" rel="noopener noreferrer" className="text-emerald-300 underline">
            Privacy Policy
          </a>
          <a href={termsUrl(platform)} target="_blank" rel="noopener noreferrer" className="text-emerald-300 underline">
            Terms of Use
          </a>
        </div>
      </div>
    </div>
  );
}

/** Mounted once at the app root. Opens when a locked Chase Pack layer is tapped in the native app. */
export default function ChasePackPaywall() {
  const state = useChasePack();
  useEffect(() => {
    if (!state.paywallOpen || typeof window === "undefined") return undefined;
    const onKey = (event) => {
      if (event.key === "Escape") closeChasePackPaywall();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [state.paywallOpen]);
  if (!state.paywallOpen) return null;
  return (
    <ChasePackSheet
      state={state}
      onClose={closeChasePackPaywall}
      onSubscribe={() => purchaseChasePack()}
      onRestore={() => restoreChasePack()}
    />
  );
}
