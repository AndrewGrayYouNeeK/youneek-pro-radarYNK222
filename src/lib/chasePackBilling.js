import { Capacitor } from "@capacitor/core";
import { isNativePlatform } from "./native/runtime.js";

/**
 * Chase Pack billing: the $29.99/yr auto-renewable subscription that unlocks base velocity,
 * storm-relative velocity, rotation markers (MESO/TVS couplet detection) and storm tracks in the
 * native app.
 *
 * Local-first and zero tracking: StoreKit 2 (iOS) and Google Play Billing (Android) are talked to
 * directly through @capgo/native-purchases. There is no receipt server, no third-party billing SaaS
 * and no analytics. The last verified entitlement is cached on the device so a chaser who loses
 * signal mid-storm keeps velocity, and it is re-verified with the store on startup and every resume.
 *
 * On the web (including the Owner's Edition build) this module never loads the plugin. Owner's Edition
 * is unlocked in premium.js before this module is consulted; the public web is always locked.
 */

/**
 * Product ID in App Store Connect (app 6766993130, bundle com.base69facdfe1fbc3700e00a8387.app) and in
 * Google Play Console (package com.youneek.proradar).
 */
export const CHASE_PACK_PRODUCT_ID = "chase_pack_yearly";
/** Google Play base plan ID for the yearly plan (Play base plan IDs allow lowercase, digits and hyphens). */
export const CHASE_PACK_ANDROID_BASE_PLAN_ID = "yearly";
/** App Store Connect subscription group reference name (proposed). */
export const CHASE_PACK_SUBSCRIPTION_GROUP = "Chase Pack";
/** Shown until the store returns the localized price. */
export const CHASE_PACK_FALLBACK_PRICE = "$29.99";
export const CHASE_PACK_PERIOD_LABEL = "year";

/** Device-local cache of the last verified entitlement. Bridged to Capacitor Preferences on native. */
export const CHASE_PACK_CACHE_KEY = "ynk_chase_pack_entitlement_v1";
/**
 * How long a verified entitlement is trusted without reaching the store (offline storm resilience).
 * Any successful online check replaces it immediately, so refunds and cancellations still land once
 * the device is back online.
 */
export const CHASE_PACK_OFFLINE_GRACE_MS = 30 * 24 * 60 * 60 * 1000;

export const MANAGE_SUBSCRIPTION_URLS = {
  ios: "https://apps.apple.com/account/subscriptions",
  android: "https://play.google.com/store/account/subscriptions?sku=" + CHASE_PACK_PRODUCT_ID + "&package=com.youneek.proradar",
};

/** The full app policy (same text as the in-app Privacy page), including the Chase Pack paragraph. */
export const PRIVACY_POLICY_URL = "https://youneek-pro-radarynk222.youneekartifacts.workers.dev/privacy";
export const TERMS_URLS = {
  ios: "https://www.apple.com/legal/internet-services/itunes/dev/stdeula/",
  android: "https://play.google.com/about/play-terms/",
};

const SUBS = "subs";
/** Store queries that never answer (bridge hiccup, sandbox not signed in) must not hang the UI. */
export const STORE_QUERY_TIMEOUT_MS = 15_000;

function withTimeout(promise, ms = STORE_QUERY_TIMEOUT_MS) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("store timeout")), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}
const ACTIVE_IOS_STATES = new Set(["subscribed", "inGracePeriod"]);

const defaultEnv = () => ({
  native: isNativePlatform(),
  platform: safePlatform(),
  storage: typeof window !== "undefined" ? window.localStorage : undefined,
  now: () => Date.now(),
  // Wrapped in an object on purpose: a Capacitor plugin proxy answers every property, including
  // "then", so resolving a promise with the bare proxy makes the Promise machinery call
  // NativePurchases.then() and reject ("not implemented on ios").
  loadPlugin: async () => ({ plugin: (await import("@capgo/native-purchases")).NativePurchases }),
  addResumeListener: async (fn) => {
    const { App } = await import("@capacitor/app");
    return App.addListener("resume", fn);
  },
});

function safePlatform() {
  try {
    return Capacitor.getPlatform();
  } catch {
    return "web";
  }
}

let env = defaultEnv();
let plugin = null;
let initPromise = null;
const listeners = new Set();

function initialState() {
  return {
    /** web | idle | loading | ready | unavailable | error */
    status: env.native ? "idle" : "web",
    platform: env.platform,
    entitled: false,
    product: null,
    priceString: CHASE_PACK_FALLBACK_PRICE,
    lastVerifiedAt: null,
    expiresAt: null,
    source: null,
    busy: null,
    message: null,
    paywallOpen: false,
    paywallSource: null,
  };
}

let state = initialState();

function setState(patch) {
  state = { ...state, ...patch };
  listeners.forEach((fn) => {
    try {
      fn(state);
    } catch {
      /* a broken listener never blocks billing */
    }
  });
}

export function getChasePackState() {
  return state;
}

export function subscribeChasePackState(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Synchronous answer used by hasChasePack(). False on the web. */
export function getChasePackEntitlement() {
  return env.native === true && state.entitled === true;
}

// ---------- entitlement rules ----------

function isChasePackProductId(id) {
  return id === CHASE_PACK_PRODUCT_ID;
}

/**
 * Is one store transaction an active Chase Pack entitlement?
 * iOS (StoreKit 2): not revoked, and isActive / subscriptionState / expirationDate say it is current.
 * Android (Play Billing): Play only returns owned purchases; purchaseState "1" is PURCHASED ("0" is pending).
 */
export function isActiveChasePackTransaction(transaction, now = Date.now()) {
  if (!transaction || !isChasePackProductId(transaction.productIdentifier)) return false;
  if (transaction.revocationDate) return false;
  if (transaction.purchaseState !== undefined && transaction.purchaseState !== null) {
    return String(transaction.purchaseState) === "1";
  }
  if (transaction.subscriptionState === "expired" || transaction.subscriptionState === "revoked") return false;
  if (transaction.isActive === true) return true;
  if (ACTIVE_IOS_STATES.has(transaction.subscriptionState)) return true;
  if (transaction.expirationDate) {
    const expires = Date.parse(transaction.expirationDate);
    return Number.isFinite(expires) && expires > now;
  }
  return false;
}

export function readCachedEntitlement(storage = env.storage, now = env.now()) {
  try {
    const raw = storage?.getItem?.(CHASE_PACK_CACHE_KEY);
    if (!raw) return null;
    const cached = JSON.parse(raw);
    if (!cached || typeof cached !== "object" || cached.productId !== CHASE_PACK_PRODUCT_ID) return null;
    const verifiedAt = Number(cached.verifiedAt);
    if (!Number.isFinite(verifiedAt) || verifiedAt > now + 60_000) return null;
    const fresh = now - verifiedAt <= CHASE_PACK_OFFLINE_GRACE_MS;
    return {
      active: cached.active === true && fresh,
      verifiedAt,
      expiresAt: cached.expiresAt ?? null,
      stale: !fresh,
    };
  } catch {
    return null;
  }
}

function writeCache(active, expiresAt) {
  try {
    env.storage?.setItem?.(
      CHASE_PACK_CACHE_KEY,
      JSON.stringify({ productId: CHASE_PACK_PRODUCT_ID, active, verifiedAt: env.now(), expiresAt: expiresAt ?? null })
    );
  } catch {
    /* storage full or private mode: the in-memory state still applies */
  }
}

// ---------- store calls ----------

function findProduct(products) {
  return (
    (products || []).find((p) => isChasePackProductId(p.identifier) || isChasePackProductId(p.planIdentifier)) ||
    null
  );
}

async function loadProduct() {
  try {
    const { products } = await withTimeout(
      plugin.getProducts({ productIdentifiers: [CHASE_PACK_PRODUCT_ID], productType: SUBS })
    );
    const product = findProduct(products);
    if (!product) {
      setState({ status: "unavailable", product: null, priceString: CHASE_PACK_FALLBACK_PRICE });
      return null;
    }
    setState({ status: "ready", product, priceString: product.priceString || CHASE_PACK_FALLBACK_PRICE });
    return product;
  } catch {
    // Product not created / not approved yet, sandbox not signed in, or offline. Never crash.
    setState({ status: "unavailable", product: null });
    return null;
  }
}

function applyTransactions(transactions, source) {
  const now = env.now();
  const active = (transactions || []).filter((t) => isActiveChasePackTransaction(t, now));
  const expiresAt =
    active
      .map((t) => t.expirationDate)
      .filter(Boolean)
      .sort()
      .pop() || null;
  const entitled = active.length > 0;
  writeCache(entitled, expiresAt);
  setState({ entitled, expiresAt, lastVerifiedAt: now, source });
  return entitled;
}

/** Re-verify with the store. Offline or failing calls keep the cached entitlement. */
export async function refreshChasePackEntitlement() {
  if (!env.native || !plugin) return getChasePackEntitlement();
  try {
    const { purchases } = await withTimeout(
      plugin.getPurchases({ productType: SUBS, onlyCurrentEntitlements: true })
    );
    return applyTransactions(purchases, "store");
  } catch {
    return getChasePackEntitlement();
  }
}

function applyCache() {
  const cached = readCachedEntitlement();
  if (!cached) return;
  setState({
    entitled: cached.active,
    lastVerifiedAt: cached.verifiedAt,
    expiresAt: cached.expiresAt,
    source: "cache",
  });
}

/**
 * Start billing once at app launch. Web: no-op. Native: apply the cached entitlement synchronously,
 * then load the store product and re-verify, and re-verify on every resume and transaction update.
 */
export function initChasePackBilling() {
  if (initPromise) return initPromise;
  if (!env.native) {
    setState({ status: "web", entitled: false });
    initPromise = Promise.resolve(state);
    return initPromise;
  }
  applyCache();
  setState({ status: "loading" });
  initPromise = (async () => {
    try {
      const loaded = await env.loadPlugin();
      plugin = loaded?.plugin || null;
    } catch {
      plugin = null;
    }
    if (!plugin) {
      setState({ status: "unavailable" });
      return state;
    }
    try {
      const supported = await withTimeout(plugin.isBillingSupported(), 5_000);
      if (supported && supported.isBillingSupported === false) {
        setState({ status: "unavailable" });
        return state;
      }
    } catch {
      /* keep going: getProducts reports availability */
    }
    try {
      await plugin.addListener?.("transactionUpdated", (transaction) => {
        if (isChasePackProductId(transaction?.productIdentifier)) refreshChasePackEntitlement();
      });
    } catch {
      /* listener is a bonus; resume re-verification covers it */
    }
    try {
      await env.addResumeListener?.(() => {
        refreshChasePackEntitlement();
      });
    } catch {
      /* no resume events in this shell */
    }
    await Promise.all([loadProduct(), refreshChasePackEntitlement()]);
    return state;
  })();
  return initPromise;
}

function isUserCancel(error) {
  const text = String(error?.code || "") + " " + String(error?.message || error || "");
  return /cancel/i.test(text);
}

/** Subscribe — $29.99/yr. Resolves { ok, entitled, cancelled?, message? }. */
export async function purchaseChasePack() {
  if (!env.native) return { ok: false, entitled: false, message: "Chase Pack is available in the iPhone and Android app." };
  await initChasePackBilling();
  if (!plugin) return { ok: false, entitled: false, message: "The store is not available on this device." };
  if (!state.product) await loadProduct();
  if (!state.product) {
    const message = "Chase Pack is not available from the store yet. Try again later or tap Restore Purchases.";
    setState({ message });
    return { ok: false, entitled: false, message };
  }
  setState({ busy: "purchase", message: null });
  try {
    const transaction = await plugin.purchaseProduct({
      productIdentifier: CHASE_PACK_PRODUCT_ID,
      planIdentifier: CHASE_PACK_ANDROID_BASE_PLAN_ID,
      offerToken: state.product?.offerToken,
      productType: SUBS,
      quantity: 1,
    });
    let entitled = isActiveChasePackTransaction(transaction, env.now());
    if (entitled) applyTransactions([transaction], "purchase");
    entitled = (await refreshChasePackEntitlement()) || entitled;
    // On success the sheet itself switches to "Chase Pack is active."; only a pending purchase needs a note.
    const message = entitled ? null : "Purchase is pending. It unlocks as soon as the store confirms it.";
    setState({ busy: null, message });
    return { ok: entitled, entitled, message };
  } catch (error) {
    const cancelled = isUserCancel(error);
    const message = cancelled ? null : "The purchase did not go through. Nothing was charged.";
    setState({ busy: null, message });
    return { ok: false, entitled: getChasePackEntitlement(), cancelled, message };
  }
}

/** Restore Purchases. Resolves { ok, entitled, message }. */
export async function restoreChasePack() {
  if (!env.native) return { ok: false, entitled: false, message: "Restore works in the iPhone and Android app." };
  await initChasePackBilling();
  if (!plugin) return { ok: false, entitled: false, message: "The store is not available on this device." };
  setState({ busy: "restore", message: null });
  try {
    await plugin.restorePurchases();
  } catch {
    /* Android has nothing to restore beyond getPurchases; iOS sync failures fall through to the check */
  }
  const entitled = await refreshChasePackEntitlement();
  const message = entitled ? "Chase Pack restored." : "No active Chase Pack subscription was found for this account.";
  setState({ busy: null, message });
  return { ok: entitled, entitled, message };
}

export function manageSubscriptionUrl(platform = env.platform) {
  return platform === "android" ? MANAGE_SUBSCRIPTION_URLS.android : MANAGE_SUBSCRIPTION_URLS.ios;
}

export function termsUrl(platform = env.platform) {
  return platform === "android" ? TERMS_URLS.android : TERMS_URLS.ios;
}

/** Opens the native subscription manager, falling back to the store URL. */
export async function manageChasePackSubscription() {
  if (env.native && plugin?.manageSubscriptions) {
    try {
      await plugin.manageSubscriptions();
      return true;
    } catch {
      /* fall through to the URL */
    }
  }
  if (typeof window !== "undefined") window.open(manageSubscriptionUrl(), "_blank", "noopener");
  return false;
}

// ---------- paywall sheet ----------

export function openChasePackPaywall(source = null) {
  setState({ paywallOpen: true, paywallSource: source, message: null });
}

export function closeChasePackPaywall() {
  setState({ paywallOpen: false, paywallSource: null, message: null });
}

// ---------- tests ----------

/** Test hook: swap the platform, storage, clock and plugin loader ({ plugin }). Resets all state. */
export function __setChasePackTestEnv(overrides = {}) {
  env = { ...defaultEnv(), addResumeListener: async () => {}, ...overrides };
  plugin = null;
  initPromise = null;
  listeners.clear();
  state = initialState();
}
