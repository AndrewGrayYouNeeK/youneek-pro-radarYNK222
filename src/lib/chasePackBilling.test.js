import assert from "node:assert/strict";
import test from "node:test";
import {
  CHASE_PACK_ANDROID_BASE_PLAN_ID,
  CHASE_PACK_CACHE_KEY,
  CHASE_PACK_OFFLINE_GRACE_MS,
  CHASE_PACK_PRODUCT_ID,
  MANAGE_SUBSCRIPTION_URLS,
  __setChasePackTestEnv,
  closeChasePackPaywall,
  getChasePackEntitlement,
  getChasePackState,
  initChasePackBilling,
  isActiveChasePackTransaction,
  manageSubscriptionUrl,
  openChasePackPaywall,
  purchaseChasePack,
  readCachedEntitlement,
  refreshChasePackEntitlement,
  restoreChasePack,
  subscribeChasePackState,
  termsUrl,
} from "./chasePackBilling.js";
import { hasChasePack } from "./premium.js";

const NOW = Date.parse("2026-12-13T15:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
const PRODUCT = { identifier: CHASE_PACK_PRODUCT_ID, priceString: "$29.99", price: 29.99, title: "Chase Pack" };
const activeIos = (overrides = {}) => ({
  transactionId: "1",
  productIdentifier: CHASE_PACK_PRODUCT_ID,
  purchaseDate: "2026-12-13T14:00:00Z",
  expirationDate: "2027-12-13T14:00:00Z",
  isActive: true,
  subscriptionState: "subscribed",
  willCancel: false,
  ...overrides,
});

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    map,
  };
}

function fakePlugin({ products = [PRODUCT], purchases = [], purchaseResult, purchaseError, getPurchasesError, getProductsError, restoreAdds } = {}) {
  const calls = { purchaseProduct: [], getPurchases: 0, restorePurchases: 0, manageSubscriptions: 0, listeners: {} };
  let owned = [...purchases];
  return {
    calls,
    setOwned: (list) => {
      owned = list;
    },
    isBillingSupported: async () => ({ isBillingSupported: true }),
    getProducts: async () => {
      if (getProductsError) throw getProductsError;
      return { products };
    },
    getPurchases: async () => {
      calls.getPurchases += 1;
      if (getPurchasesError) throw getPurchasesError;
      return { purchases: owned };
    },
    purchaseProduct: async (options) => {
      calls.purchaseProduct.push(options);
      if (purchaseError) throw purchaseError;
      if (purchaseResult) owned = [purchaseResult];
      return purchaseResult;
    },
    restorePurchases: async () => {
      calls.restorePurchases += 1;
      if (restoreAdds) owned = restoreAdds;
    },
    manageSubscriptions: async () => {
      calls.manageSubscriptions += 1;
    },
    addListener: async (name, fn) => {
      calls.listeners[name] = fn;
      return { remove: async () => {} };
    },
  };
}

function nativeEnv(plugin, { storage = memoryStorage(), platform = "ios", now = NOW, resume } = {}) {
  __setChasePackTestEnv({
    native: true,
    platform,
    storage,
    now: () => now,
    loadPlugin: async () => ({ plugin }),
    addResumeListener: async (fn) => {
      if (resume) resume.fn = fn;
    },
  });
  return storage;
}

const subscribedNative = () => hasChasePack({ ownersEdition: false, native: true, subscribed: getChasePackEntitlement() });

test("web: never loads the plugin, never entitled, public web stays locked", async () => {
  let loaded = false;
  __setChasePackTestEnv({ native: false, platform: "web", storage: memoryStorage(), loadPlugin: async () => { loaded = true; } });
  await initChasePackBilling();
  assert.equal(loaded, false);
  assert.equal(getChasePackState().status, "web");
  assert.equal(getChasePackEntitlement(), false);
  assert.equal(hasChasePack({ ownersEdition: false, native: false, subscribed: getChasePackEntitlement() }), false);
  const purchase = await purchaseChasePack();
  assert.equal(purchase.ok, false);
  const restore = await restoreChasePack();
  assert.equal(restore.ok, false);
});

test("web: a stale cached entitlement in localStorage cannot unlock the public web", async () => {
  const storage = memoryStorage({ [CHASE_PACK_CACHE_KEY]: JSON.stringify({ productId: CHASE_PACK_PRODUCT_ID, active: true, verifiedAt: NOW }) });
  __setChasePackTestEnv({ native: false, platform: "web", storage, now: () => NOW });
  await initChasePackBilling();
  assert.equal(getChasePackEntitlement(), false);
});

test("native unsubscribed: product loads, Chase Pack stays locked", async () => {
  const plugin = fakePlugin();
  nativeEnv(plugin);
  await initChasePackBilling();
  const state = getChasePackState();
  assert.equal(state.status, "ready");
  assert.equal(state.priceString, "$29.99");
  assert.equal(state.entitled, false);
  assert.equal(subscribedNative(), false);
});

test("native subscribed: an active StoreKit 2 transaction unlocks and is cached", async () => {
  const plugin = fakePlugin({ purchases: [activeIos()] });
  const storage = nativeEnv(plugin);
  await initChasePackBilling();
  assert.equal(getChasePackEntitlement(), true);
  assert.equal(subscribedNative(), true);
  const cached = JSON.parse(storage.getItem(CHASE_PACK_CACHE_KEY));
  assert.equal(cached.active, true);
  assert.equal(cached.productId, CHASE_PACK_PRODUCT_ID);
  assert.equal(cached.verifiedAt, NOW);
  assert.equal(cached.expiresAt, "2027-12-13T14:00:00Z");
});

test("subscribe: buys chase_pack_yearly as a subscription with the Play base plan, then unlocks", async () => {
  const plugin = fakePlugin({ purchaseResult: activeIos() });
  nativeEnv(plugin);
  await initChasePackBilling();
  assert.equal(getChasePackEntitlement(), false);
  const changes = [];
  const off = subscribeChasePackState((s) => changes.push(s.busy));
  const result = await purchaseChasePack();
  off();
  assert.equal(result.ok, true);
  assert.equal(getChasePackEntitlement(), true);
  assert.equal(plugin.calls.purchaseProduct.length, 1);
  const options = plugin.calls.purchaseProduct[0];
  assert.equal(options.productIdentifier, "chase_pack_yearly");
  assert.equal(options.planIdentifier, CHASE_PACK_ANDROID_BASE_PLAN_ID);
  assert.equal(options.productType, "subs");
  assert.ok(changes.includes("purchase"));
  assert.equal(getChasePackState().busy, null);
});

test("subscribe: user cancel is quiet and leaves the pack locked", async () => {
  const plugin = fakePlugin({ purchaseError: Object.assign(new Error("User cancelled"), { code: "USER_CANCELLED" }) });
  nativeEnv(plugin);
  await initChasePackBilling();
  const result = await purchaseChasePack();
  assert.equal(result.ok, false);
  assert.equal(result.cancelled, true);
  assert.equal(result.message, null);
  assert.equal(getChasePackEntitlement(), false);
});

test("subscribe: store failure reports nothing charged and never throws", async () => {
  const plugin = fakePlugin({ purchaseError: new Error("network") });
  nativeEnv(plugin);
  await initChasePackBilling();
  const result = await purchaseChasePack();
  assert.equal(result.ok, false);
  assert.match(result.message, /Nothing was charged/);
});

test("Android: a PURCHASED Play subscription unlocks; PENDING does not", async () => {
  const purchased = { transactionId: "GPA.1", productIdentifier: CHASE_PACK_PRODUCT_ID, purchaseDate: "x", purchaseState: "1", willCancel: null };
  const plugin = fakePlugin({ products: [{ ...PRODUCT, identifier: "yearly", planIdentifier: CHASE_PACK_PRODUCT_ID, priceString: "$29.99" }], purchases: [purchased] });
  nativeEnv(plugin, { platform: "android" });
  await initChasePackBilling();
  assert.equal(getChasePackState().status, "ready", "matches the Play product by planIdentifier");
  assert.equal(getChasePackEntitlement(), true);
  plugin.setOwned([{ ...purchased, purchaseState: "0" }]);
  assert.equal(await refreshChasePackEntitlement(), false);
});

test("restore: calls the store restore, then unlocks from the restored purchases", async () => {
  const plugin = fakePlugin({ restoreAdds: [activeIos()] });
  nativeEnv(plugin);
  await initChasePackBilling();
  assert.equal(getChasePackEntitlement(), false);
  const result = await restoreChasePack();
  assert.equal(plugin.calls.restorePurchases, 1);
  assert.equal(result.ok, true);
  assert.equal(getChasePackEntitlement(), true);
  assert.equal(getChasePackState().message, "Chase Pack restored.");
});

test("restore: nothing to restore says so and stays locked", async () => {
  const plugin = fakePlugin();
  nativeEnv(plugin);
  await initChasePackBilling();
  const result = await restoreChasePack();
  assert.equal(result.ok, false);
  assert.match(result.message, /No active Chase Pack/);
  assert.equal(getChasePackEntitlement(), false);
});

test("offline: a recently verified entitlement keeps velocity when the store is unreachable", async () => {
  const storage = memoryStorage({
    [CHASE_PACK_CACHE_KEY]: JSON.stringify({ productId: CHASE_PACK_PRODUCT_ID, active: true, verifiedAt: NOW - 5 * DAY, expiresAt: null }),
  });
  const plugin = fakePlugin({ getPurchasesError: new Error("offline"), getProductsError: new Error("offline") });
  nativeEnv(plugin, { storage });
  const pending = initChasePackBilling();
  assert.equal(getChasePackEntitlement(), true, "cache applies synchronously before the store answers");
  await pending;
  assert.equal(getChasePackEntitlement(), true);
  assert.equal(getChasePackState().source, "cache");
  assert.equal(getChasePackState().status, "unavailable");
});

test("offline: a cache older than the grace window does not unlock", async () => {
  const storage = memoryStorage({
    [CHASE_PACK_CACHE_KEY]: JSON.stringify({ productId: CHASE_PACK_PRODUCT_ID, active: true, verifiedAt: NOW - CHASE_PACK_OFFLINE_GRACE_MS - DAY }),
  });
  nativeEnv(fakePlugin({ getPurchasesError: new Error("offline") }), { storage });
  await initChasePackBilling();
  assert.equal(getChasePackEntitlement(), false);
  assert.equal(readCachedEntitlement(storage, NOW).stale, true);
});

test("online check overrides the cache (cancellation or refund lands when back online)", async () => {
  const storage = memoryStorage({
    [CHASE_PACK_CACHE_KEY]: JSON.stringify({ productId: CHASE_PACK_PRODUCT_ID, active: true, verifiedAt: NOW - DAY }),
  });
  nativeEnv(fakePlugin({ purchases: [] }), { storage });
  await initChasePackBilling();
  assert.equal(getChasePackEntitlement(), false);
  assert.equal(JSON.parse(storage.getItem(CHASE_PACK_CACHE_KEY)).active, false);
});

test("corrupt or foreign cache entries are ignored", () => {
  for (const raw of ["not json", JSON.stringify({ productId: "other", active: true, verifiedAt: NOW }), JSON.stringify({ productId: CHASE_PACK_PRODUCT_ID, active: true, verifiedAt: NOW + 10 * DAY })]) {
    assert.equal(readCachedEntitlement(memoryStorage({ [CHASE_PACK_CACHE_KEY]: raw }), NOW), null, raw);
  }
});

test("app resume and transaction updates re-verify with the store", async () => {
  const resume = {};
  const plugin = fakePlugin();
  nativeEnv(plugin, { resume });
  await initChasePackBilling();
  const before = plugin.calls.getPurchases;
  plugin.setOwned([activeIos()]);
  await resume.fn();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(plugin.calls.getPurchases, before + 1);
  assert.equal(getChasePackEntitlement(), true);
  plugin.setOwned([]);
  await plugin.calls.listeners.transactionUpdated({ productIdentifier: CHASE_PACK_PRODUCT_ID });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(getChasePackEntitlement(), false);
});

test("product not live yet: no crash, Subscribe explains, Restore still works", async () => {
  const plugin = fakePlugin({ products: [] });
  nativeEnv(plugin);
  await initChasePackBilling();
  assert.equal(getChasePackState().status, "unavailable");
  assert.equal(getChasePackState().priceString, "$29.99");
  const result = await purchaseChasePack();
  assert.equal(result.ok, false);
  assert.match(result.message, /not available from the store yet/);
  assert.equal(plugin.calls.purchaseProduct.length, 0);
  const restore = await restoreChasePack();
  assert.equal(restore.ok, false);
});

test("the plugin proxy is never resolved directly from a promise (Capacitor proxies answer .then)", async () => {
  // A Capacitor plugin proxy returns a method for any property, including "then".
  const calls = [];
  const proxy = new Proxy(fakePlugin(), {
    get(target, prop) {
      if (prop === "then") {
        calls.push("then");
        return () => {
          throw new Error('"NativePurchases.then()" is not implemented on ios');
        };
      }
      return target[prop];
    },
  });
  nativeEnv(proxy);
  await initChasePackBilling();
  assert.deepEqual(calls, []);
  assert.equal(getChasePackState().status, "ready");
});

test("plugin missing (old build without the native module): unavailable, never throws", async () => {
  __setChasePackTestEnv({ native: true, platform: "ios", storage: memoryStorage(), now: () => NOW, loadPlugin: async () => { throw new Error("not implemented"); } });
  await initChasePackBilling();
  assert.equal(getChasePackState().status, "unavailable");
  assert.equal(getChasePackEntitlement(), false);
  assert.equal((await purchaseChasePack()).ok, false);
});

test("transaction rules: iOS active, expired, revoked, other product", () => {
  assert.equal(isActiveChasePackTransaction(activeIos(), NOW), true);
  assert.equal(isActiveChasePackTransaction(activeIos({ isActive: undefined, subscriptionState: "inGracePeriod" }), NOW), true);
  assert.equal(isActiveChasePackTransaction(activeIos({ isActive: undefined, subscriptionState: undefined }), NOW), true, "future expiration");
  assert.equal(isActiveChasePackTransaction(activeIos({ isActive: false, subscriptionState: "expired", expirationDate: "2026-01-01T00:00:00Z" }), NOW), false);
  assert.equal(isActiveChasePackTransaction(activeIos({ revocationDate: "2026-12-12T00:00:00Z" }), NOW), false);
  assert.equal(isActiveChasePackTransaction(activeIos({ productIdentifier: "something_else" }), NOW), false);
  assert.equal(isActiveChasePackTransaction(null, NOW), false);
});

test("paywall open/close state and store links", () => {
  __setChasePackTestEnv({ native: true, platform: "ios", storage: memoryStorage() });
  openChasePackPaywall("rotation");
  assert.equal(getChasePackState().paywallOpen, true);
  assert.equal(getChasePackState().paywallSource, "rotation");
  closeChasePackPaywall();
  assert.equal(getChasePackState().paywallOpen, false);
  assert.equal(manageSubscriptionUrl("ios"), "https://apps.apple.com/account/subscriptions");
  assert.equal(manageSubscriptionUrl("android"), MANAGE_SUBSCRIPTION_URLS.android);
  assert.match(MANAGE_SUBSCRIPTION_URLS.android, /^https:\/\/play\.google\.com\/store\/account\/subscriptions\?sku=chase_pack_yearly&package=com\.youneek\.proradar$/);
  assert.match(termsUrl("ios"), /apple\.com\/legal/);
  assert.match(termsUrl("android"), /play\.google\.com/);
});
