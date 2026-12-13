import { useSyncExternalStore } from "react";
import { getChasePackState, subscribeChasePackState } from "@/lib/chasePackBilling";

/** Live Chase Pack billing state (entitlement, product, paywall). Re-renders when it changes. */
export default function useChasePack() {
  return useSyncExternalStore(subscribeChasePackState, getChasePackState, getChasePackState);
}
