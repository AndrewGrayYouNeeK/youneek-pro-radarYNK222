import { Crosshair, ExternalLink, RotateCcw } from "lucide-react";
import useChasePack from "@/hooks/useChasePack";
import { CHASE_PACK_FEATURES, CHASE_PACK_STATUS_LABELS, chasePackStatus } from "@/lib/premium";
import {
  manageChasePackSubscription,
  manageSubscriptionUrl,
  openChasePackPaywall,
  restoreChasePack,
} from "@/lib/chasePackBilling";

const STATUS_STYLES = {
  owners: "border-emerald-400/50 bg-emerald-400/10 text-emerald-200",
  active: "border-emerald-400/50 bg-emerald-400/10 text-emerald-200",
  included: "border-emerald-400/50 bg-emerald-400/10 text-emerald-200",
  "not-subscribed": "border-white/15 bg-white/5 text-slate-300",
  web: "border-white/15 bg-white/5 text-slate-300",
};

/** Settings > Chase Pack: status, Subscribe / Restore, and Manage Subscription. */
export function ChasePackSettingsCard({ status, state, onSubscribe, onRestore, onManage }) {
  const priceLabel = (state.priceString || "$29.99") + "/yr";
  const canBuy = status === "not-subscribed";
  const canManage = status === "active";
  return (
    <div className="overflow-hidden rounded-2xl border border-white/10 bg-white/5" data-chase-pack-settings={status}>
      <div className="flex items-center justify-between border-b border-white/5 px-4 py-2.5">
        <span className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">
          <Crosshair className="h-3.5 w-3.5 text-emerald-300" aria-hidden="true" />
          Chase Pack
        </span>
        <span
          className={"rounded-full border px-2.5 py-0.5 text-[11px] font-semibold " + STATUS_STYLES[status]}
          data-chase-pack-status={status}
        >
          {CHASE_PACK_STATUS_LABELS[status]}
        </span>
      </div>
      <div className="space-y-3 px-4 py-3.5">
        <p className="text-xs leading-snug text-slate-400">
          {status === "owners"
            ? "Owner's Edition unlocks every Chase Pack layer."
            : status === "included"
              ? "Chase Pack layers are included in this version."
              : status === "web"
                ? "Chase Pack (" + priceLabel + ") is sold in the iPhone and Android app."
                : priceLabel + " auto-renewable subscription."}
        </p>
        <ul className="grid grid-cols-1 gap-1 text-[12px] text-slate-200">
          {CHASE_PACK_FEATURES.map((feature) => (
            <li key={feature} className="flex items-center gap-2">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-300" aria-hidden="true" />
              {feature}
            </li>
          ))}
        </ul>
        {(canBuy || canManage) && (
          <div className="flex flex-col gap-2">
            {canBuy && (
              <button
                type="button"
                onClick={onSubscribe}
                data-chase-pack-action="subscribe"
                className="w-full rounded-xl bg-emerald-400 px-3 py-2.5 text-sm font-bold text-slate-950"
              >
                {"Subscribe — " + priceLabel}
              </button>
            )}
            <button
              type="button"
              onClick={onRestore}
              disabled={Boolean(state.busy)}
              data-chase-pack-action="restore"
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              {state.busy === "restore" ? "Restoring…" : "Restore Purchases"}
            </button>
            <a
              href={manageSubscriptionUrl(state.platform)}
              onClick={(event) => {
                if (onManage) {
                  event.preventDefault();
                  onManage();
                }
              }}
              target="_blank"
              rel="noopener noreferrer"
              data-chase-pack-action="manage"
              className="flex w-full items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold text-emerald-300"
            >
              Manage Subscription
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </div>
        )}
        {state.message && (
          <p className="text-center text-[12px] text-slate-300" role="status">
            {state.message}
          </p>
        )}
      </div>
    </div>
  );
}

export default function ChasePackSettingsSection() {
  const state = useChasePack();
  const status = chasePackStatus();
  return (
    <ChasePackSettingsCard
      status={status}
      state={state}
      onSubscribe={() => openChasePackPaywall("settings")}
      onRestore={() => restoreChasePack()}
      onManage={() => manageChasePackSubscription()}
    />
  );
}
