import assert from "node:assert/strict";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { DEFAULT_RADAR_LAYERS } from "../../lib/radarLayers.js";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const cacheDir = join(root, "node_modules/.cache");
mkdirSync(cacheDir, { recursive: true });

async function load(entry, name) {
  const outfile = join(cacheDir, `${name}-${process.pid}.mjs`);
  await build({
    absWorkingDir: root,
    entryPoints: [entry],
    bundle: true,
    format: "esm",
    platform: "node",
    outfile,
    jsx: "automatic",
    external: ["react", "react/jsx-runtime", "react/jsx-dev-runtime", "react-dom", "react-dom/server", "@capgo/native-purchases"],
    logLevel: "silent",
  });
  const mod = await import(`${pathToFileURL(outfile).href}?t=${Date.now()}`);
  rmSync(outfile, { force: true });
  return mod;
}

const { default: LayerSheet } = await load("src/components/radar/LayerSheet.jsx", "layer-sheet");
const { default: PremiumOnly } = await load("src/components/premium/PremiumOnly.jsx", "premium-only");
const { default: PremiumPill } = await load("src/components/premium/PremiumPill.jsx", "premium-pill");
const { ChasePackSheet, chasePackDisclosure } = await load("src/components/premium/ChasePackPaywall.jsx", "chase-pack-paywall");
const { ChasePackSettingsCard } = await load("src/components/settings/ChasePackSettingsSection.jsx", "chase-pack-settings");

const read = (path) => readFileSync(join(root, path), "utf8");

function sheet(premium, chasePack = premium) {
  return renderToStaticMarkup(
    createElement(LayerSheet, {
      stations: ["MOSAIC"],
      station: "MOSAIC",
      productId: "reflectivity",
      radarOn: true,
      futureOn: false,
      satelliteMode: "off",
      surfaceField: "off",
      toggles: {},
      onToggle() {},
      onProductChange() {},
      onRadarChange() {},
      onFutureChange() {},
      onStationChange() {},
      onSatelliteMode() {},
      onSurfaceField() {},
      premium,
      chasePack,
    })
  );
}

const lockedBy = (html, kind) =>
  [...html.matchAll(new RegExp('data-locked="' + kind + '"[^>]*aria-label="([^":]+):', "g"))].map((m) => m[1]);

test("web layer sheet shows only radar and warnings unlocked", () => {
  const html = sheet(false);
  const lockedLabels = [...html.matchAll(/data-locked="premium"[^>]*aria-label="([^":]+):/g)].map((m) => m[1]);
  for (const label of [
    "Future", "Single NEXRAD sites", "Visible", "Infrared", "Water vapor", "Temperature", "Wind", "Precip",
    "Storm reports", "Storm cells", "Hurricanes", "Fire detects", "Fire perimeters", "Snow", "Air quality",
    "Earthquakes", "Fronts", "Rotation", "Storm tracks", "SPC Day 1", "SPC Day 2", "SPC Day 3", "Mesoscale", "Winter", "Heat", "Wind alert", "Fire weather",
  ]) {
    assert.ok(lockedLabels.includes(label), label);
  }
  assert.ok(lockedLabels.some((label) => /velocity/i.test(label)), "velocity locked");
  for (const label of ["Radar", "Reflectivity", "Tornado", "Severe", "Tornado watch", "Severe watch", "Flood"]) {
    assert.equal(lockedLabels.includes(label), false, label);
  }
  assert.match(html, /data-premium-note="web"/);
  assert.match(html, /href="https:\/\/youneekproradar\.com"/);
});

test("web layer sheet: a chase pack flag cannot unlock velocity or rotation on the public web", () => {
  const html = sheet(false, true);
  assert.equal(html.includes('data-locked="chase-pack"'), false);
  const premiumLocked = lockedBy(html, "premium");
  assert.ok(premiumLocked.includes("Rotation"));
  assert.ok(premiumLocked.some((label) => /velocity/i.test(label)));
});

test("native layer sheet without the Chase Pack locks only velocity, storm-relative and rotation", () => {
  const html = sheet(true, false);
  assert.equal(html.includes('data-locked="premium"'), false);
  assert.equal(html.includes("data-premium-note"), false);
  const chase = lockedBy(html, "chase-pack");
  assert.equal(chase.length, 3, chase.join(","));
  assert.ok(chase.includes("Rotation"));
  assert.ok(chase.includes("Base velocity"));
  assert.ok(chase.includes("Storm-relative"));
  assert.match(html, /<button[^>]*data-locked="chase-pack"/);
});

test("native layer sheet with the Chase Pack (or Owner's Edition) shows every layer unlocked", () => {
  const html = sheet(true, true);
  assert.equal(html.includes('data-locked="premium"'), false);
  assert.equal(html.includes("data-premium-note"), false);
  assert.match(html, /Velocity|velocity/);
  assert.match(html, />Rotation</);
  assert.match(html, />Storm tracks</);
});

test("PremiumOnly hides premium on web and shows it in the app", () => {
  const child = createElement("span", null, "PREMIUM");
  assert.equal(renderToStaticMarkup(createElement(PremiumOnly, { premium: false }, child)), "");
  assert.equal(renderToStaticMarkup(createElement(PremiumOnly, { premium: true }, child)), "<span>PREMIUM</span>");
  const pill = renderToStaticMarkup(createElement(PremiumPill));
  assert.match(pill, /Premium in the app/);
  assert.match(pill, /Get the App/);
  assert.match(pill, /href="https:\/\/youneekproradar\.com"/);
});

test("radar, app shell, and pages gate premium UI with PREMIUM_UNLOCKED only", () => {
  const radar = read("src/components/radar/RadarDisplay.jsx");
  assert.match(radar, /radarProductFor\(settings\.product\)/);
  assert.match(radar, /PREMIUM_UNLOCKED \? <RainArrivalAlert \/> : <PremiumPill \/>/);
  assert.match(radar, /const showSafetyTexts = PREMIUM_UNLOCKED && Boolean\(primarySafetyAlert\)/);
  assert.match(radar, /PREMIUM_UNLOCKED && stormData/);
  assert.match(radar, /paint\(tornadoLayerRef, "tornado", showTornado\)/);
  assert.match(radar, /paint\(thunderLayerRef, "severe", showThunderstorm\)/);
  assert.match(radar, /paint\(floodLayerRef, "flood", showFlood, PREMIUM_UNLOCKED \? undefined : isFreeFloodFeature\)/);
  assert.match(radar, /paint\(winterLayerRef, "winter", PREMIUM_UNLOCKED && showWinter\)/);
  assert.match(radar, /useState\(\(\) => PREMIUM_UNLOCKED && loadRadarLayers\(\)\.storms\)/);
  const app = read("src/App.jsx");
  assert.match(app, /PREMIUM_UNLOCKED && typeof window !== "undefined" && shouldShowSafetyOnboarding/);
  assert.match(app, /if \(isPathFree\(pathname\)\) return <Outlet \/>;/);
  assert.match(app, /<Navigate to="\/Radar" replace \/>/);
  assert.match(app, /<WebGate \/>/);
  assert.match(read("src/lib/premium.js"), /isNativePlatform\(\)/);
});

test("storm tracks are wired through the chase pack helper and leave the other layers alone", () => {
  const radar = read("src/components/radar/RadarDisplay.jsx");
  assert.match(radar, /useState\(\(\) => hasChasePack\(\) && loadRadarLayers\(\)\.stormTracks\)/);
  assert.match(radar, /setShowStormTracks\(hasChasePack\(\) && Boolean\(next\.stormTracks\)\)/);
  assert.match(radar, /<StormTracksLayer map=\{leafletMap\.current\} enabled=\{showStormTracks && isMapReady\} \/>/);
  assert.match(radar, /<RotationLayer map=\{leafletMap\.current\} enabled=\{showRotation && isMapReady\} \/>/);
  assert.match(radar, /if \(isLayerLocked\(key\)\) return;/);
  assert.match(read("src/components/radar/LayerSheet.jsx"), /locked=\{locked\("stormTracks"\)\}/);
  assert.equal(DEFAULT_RADAR_LAYERS.stormTracks, false, "off by default");
});

test("web Now page shows current conditions free and locks premium sub-sections", () => {
  const home = read("src/components/home/WeatherHome.jsx");
  assert.match(home, /<CurrentConditionsCard data=\{data\.current\} \/>/);
  assert.doesNotMatch(home, /<PremiumOnly[^>]*>\s*<CurrentConditionsCard/);
  for (const title of ["Storm distance", "Severe storm risk", "Rain in X minutes", "Hourly forecast", "10-day forecast"]) {
    assert.ok(home.includes('<PremiumLockedSection title="' + title + '" />'), title);
  }
  assert.match(home, /<PremiumOnly fallback=\{<PremiumLockedSection title="Hourly forecast" \/>\}>\s*<HourlyStrip/);
  assert.match(home, /<PremiumOnly fallback=\{<PremiumLockedSection title="10-day forecast" \/>\}>\s*<DailyList/);
});

const baseState = {
  status: "ready",
  platform: "ios",
  entitled: false,
  priceString: "$29.99",
  busy: null,
  message: null,
};

test("Chase Pack sheet: price, included layers, Subscribe, Restore, auto-renew disclosure, legal links", () => {
  const html = renderToStaticMarkup(createElement(ChasePackSheet, { state: baseState, onClose() {}, onSubscribe() {}, onRestore() {} }));
  assert.match(html, /Chase Pack <span[^>]*>\(\$29\.99\/yr\)<\/span>/);
  for (const text of ["Base velocity", "Storm-relative velocity", "Rotation / couplet detection", "Storm tracks"]) assert.ok(html.includes(text), text);
  assert.match(html, /Subscribe — \$29\.99\/yr/);
  assert.match(html, /Restore Purchases/);
  assert.match(html, /auto-renewable subscription: \$29\.99 per year/);
  assert.match(html, /Apple ID account/);
  assert.match(html, /at least 24 hours before the end of the current period/);
  assert.match(html, />Privacy Policy</);
  assert.match(html, />Terms of Use</);
  assert.match(html, /apple\.com\/legal\/internet-services\/itunes\/dev\/stdeula/);
  assert.match(html, /role="dialog"/);
  assert.doesNotMatch(html, /data-chase-pack-unavailable/);
});

test("Chase Pack sheet: Google Play wording on Android, and a disabled Subscribe before the product is live", () => {
  assert.match(chasePackDisclosure("android", "$29.99"), /Google Play account/);
  assert.match(chasePackDisclosure("android", "$29.99"), /Payments & subscriptions/);
  const html = renderToStaticMarkup(
    createElement(ChasePackSheet, { state: { ...baseState, status: "unavailable" }, onClose() {}, onSubscribe() {}, onRestore() {} })
  );
  assert.match(html, /<button[^>]*disabled=""[^>]*data-chase-pack-action="subscribe"/);
  assert.match(html, /data-chase-pack-unavailable="true"/);
  assert.doesNotMatch(html, /<button[^>]*disabled=""[^>]*data-chase-pack-action="restore"/);
});

test("Settings Chase Pack card: status, Subscribe / Restore, Manage Subscription", () => {
  const card = (status, state = baseState) =>
    renderToStaticMarkup(createElement(ChasePackSettingsCard, { status, state, onSubscribe() {}, onRestore() {}, onManage() {} }));
  const owners = card("owners");
  assert.match(owners, /data-chase-pack-status="owners"[^>]*>Owner&#x27;s Edition</);
  assert.doesNotMatch(owners, /data-chase-pack-action/);
  const notSubscribed = card("not-subscribed");
  assert.match(notSubscribed, />Not subscribed</);
  assert.match(notSubscribed, /data-chase-pack-action="subscribe"/);
  assert.match(notSubscribed, /data-chase-pack-action="restore"/);
  assert.match(notSubscribed, /href="https:\/\/apps\.apple\.com\/account\/subscriptions"/);
  const active = card("active", { ...baseState, entitled: true });
  assert.match(active, />Active</);
  assert.doesNotMatch(active, /data-chase-pack-action="subscribe"/);
  assert.match(active, />Manage Subscription</);
  const android = card("active", { ...baseState, platform: "android" });
  assert.match(android, /play\.google\.com\/store\/account\/subscriptions\?sku=chase_pack_yearly&amp;package=com\.youneek\.proradar/);
});

test("radar draws rotation and velocity only while the Chase Pack is unlocked; paywall is mounted once", () => {
  const radar = read("src/components/radar/RadarDisplay.jsx");
  assert.match(radar, /const rotationOn = chasePack && showRotation;/);
  assert.match(radar, /<RotationLayer map=\{leafletMap\.current\} enabled=\{rotationOn && isMapReady\} \/>/);
  assert.match(radar, /chasePack=\{chasePack\}/);
  assert.match(radar, /openChasePackPaywall\(id\)/);
  const app = read("src/App.jsx");
  assert.equal(app.match(/<ChasePackPaywall \/>/g).length, 1);
  assert.match(read("src/main.jsx"), /initChasePackBilling\(\)/);
  assert.match(read("src/pages/Settings.jsx"), /<ChasePackSettingsSection \/>/);
});
