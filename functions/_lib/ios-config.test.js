import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PRIVACY_POLICY_PARAGRAPHS } from "../../src/content/privacyPolicy.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");

function read(path) {
  return readFileSync(join(root, path), "utf8");
}

function pngSize(path) {
  const bytes = readFileSync(join(root, path));
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

/** PNG IHDR color type: 2 = truecolor (no alpha), 6 = truecolor + alpha. */
function pngColorType(path) {
  return readFileSync(join(root, path))[25];
}

test("Capacitor names the iOS app and the npm scripts stay deploy-safe", () => {
  const config = JSON.parse(read("capacitor.config.json"));
  const pkg = JSON.parse(read("package.json"));
  assert.equal(config.appId, "com.base69facdfe1fbc3700e00a8387.app");
  assert.equal(config.appName, "YouNeeK Pro Radar");
  assert.equal(config.webDir, "dist");
  assert.equal(pkg.scripts.build, "vite build");
  assert.match(pkg.scripts["build:ios"], /cap sync ios/);
  assert.equal(pkg.scripts["cap:sync"], "npx cap sync ios");
  assert.equal(pkg.scripts["cap:open"], "npx cap open ios");
  assert.doesNotMatch(JSON.stringify(config), /NSUserTracking|ATTracking|analytics/i);
});

test("iOS CI targets the existing ASC listing with Xcode 26 cloud signing", () => {
  const workflow = read(".github/workflows/ios-app-store.yml");
  const fastfile = read("fastlane/Fastfile");
  const appfile = read("fastlane/Appfile");
  const ciDoc = read("docs/IOS_CI.md");
  assert.match(workflow, /runs-on:\s*macos-15/);
  assert.match(workflow, /xcode-version:\s*"26"/);
  assert.match(workflow, /com\.base69facdfe1fbc3700e00a8387\.app/);
  assert.match(workflow, /6766993130/);
  assert.match(workflow, /APP_STORE_CONNECT_API_KEY_ID/);
  assert.match(workflow, /APP_STORE_CONNECT_ISSUER_ID/);
  assert.match(workflow, /APP_STORE_CONNECT_API_KEY_P8/);
  assert.match(workflow, /APPLE_TEAM_ID/);
  assert.match(workflow, /compile_unsigned/);
  assert.match(workflow, /build_ipa/);
  assert.match(workflow, /node-version:\s*"22"/);
  assert.match(fastfile, /authenticationKeyPath/);
  assert.match(fastfile, /signingStyle:\s*"automatic"/);
  assert.match(appfile, /com\.base69facdfe1fbc3700e00a8387\.app/);
  assert.match(ciDoc, /Admin/);
  assert.doesNotMatch(workflow, /\.p12|BEGIN PRIVATE KEY|PLACEHOLDER/);
});

test("Info.plist asks for When In Use location, forces dark UI, and does not track", () => {
  const plist = read("ios/App/App/Info.plist");
  assert.ok(
    plist.includes(
      "YouNeeK Pro Radar needs your location to show radar and alerts for your area and to put a map link in your I’m Safe and I Need Help texts."
    )
  );
  assert.match(plist, /<key>UIUserInterfaceStyle<\/key>\s*<string>Dark<\/string>/);
  assert.match(plist, /UIStatusBarStyleLightContent/);
  assert.match(plist, /<key>ITSAppUsesNonExemptEncryption<\/key>\s*<false\/>/);
  assert.match(plist, /<string>youneekproradar<\/string>/);
  assert.doesNotMatch(plist, /NSLocationAlways/);
  assert.doesNotMatch(plist, /NSUserTrackingUsageDescription/);
  assert.doesNotMatch(plist, /UIBackgroundModes/);
  const project = read("ios/App/App.xcodeproj/project.pbxproj");
  assert.match(project, /PRODUCT_BUNDLE_IDENTIFIER = com\.base69facdfe1fbc3700e00a8387\.app;/);
  assert.match(project, /PrivacyInfo\.xcprivacy/);
  assert.equal((project.match(/CURRENT_PROJECT_VERSION = 2;/g) || []).length, 2);
  assert.equal((project.match(/MARKETING_VERSION = 1\.0;/g) || []).length, 2);
  assert.equal((project.match(/DEVELOPMENT_TEAM = 4NJ8T765L2;/g) || []).length, 2);
});

test("the privacy manifest declares UserDefaults and turns tracking off", () => {
  const manifest = read("ios/App/App/PrivacyInfo.xcprivacy");
  assert.match(manifest, /<key>NSPrivacyTracking<\/key>\s*<false\/>/);
  assert.match(manifest, /NSPrivacyAccessedAPICategoryUserDefaults/);
  assert.match(manifest, /<string>CA92\.1<\/string>/);
  assert.match(manifest, /NSPrivacyCollectedDataTypePreciseLocation/);
  assert.doesNotMatch(manifest, /NSPrivacyCollectedDataTypeTracking<\/key>\s*<true\/>/);
  const icons = JSON.parse(read("ios/App/App/Assets.xcassets/AppIcon.appiconset/Contents.json"));
  assert.equal(icons.images.length, 3);
  for (const name of ["AppIcon-512@2x.png", "AppIcon-dark.png", "AppIcon-tinted.png"]) {
    const path = `ios/App/App/Assets.xcassets/AppIcon.appiconset/${name}`;
    assert.deepEqual(pngSize(path), { width: 1024, height: 1024 });
    // App Store rejects the 1024 icon if it has an alpha channel, even when every pixel is opaque.
    assert.equal(pngColorType(path), 2, `${name} must be RGB with no alpha`);
  }
});

test("the public privacy page matches the in-app policy", () => {
  const html = read("public/privacy.html");
  const worker = read("worker/index.js");
  for (const paragraph of PRIVACY_POLICY_PARAGRAPHS) {
    assert.ok(html.includes(paragraph), paragraph.slice(0, 48));
  }
  // Rewriting /privacy to /privacy.html makes the assets binding 307 back to /privacy (redirect loop).
  assert.doesNotMatch(worker, /"\/privacy\.html"/);
  assert.match(worker, /applyCors/);
  assert.doesNotMatch(worker, /Access-Control-Allow-Origin": "\*"/);
});

function walk(dir, found = []) {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "dist" || name === ".git" || name === "public") continue;
    const path = join(dir, name);
    const stat = statSync(path);
    if (stat.isDirectory()) walk(path, found);
    else if (/\.(js|jsx|html|plist|json|md|swift|xml|xcprivacy)$/.test(name)) found.push(path);
  }
  return found;
}

test("the app bundle sources do not contain a private key or a tracking SDK", () => {
  const banned = [/BEGIN PRIVATE KEY/, /BEGIN EC PRIVATE KEY/, /ATTrackingManager/, /NSUserTrackingUsageDescription/, /googletagmanager/, /google-analytics/, /@sentry\//];
  for (const dir of ["src", "public", "ios"]) {
    for (const file of walk(join(root, dir))) {
      const text = readFileSync(file, "utf8");
      for (const pattern of banned) {
        assert.equal(pattern.test(text), false, `${file} matched ${pattern}`);
      }
    }
  }
});

test("push entitlements are wired for the App target (Debug and Release)", () => {
  const entitlements = read("ios/App/App/App.entitlements");
  // Xcode signs the archive with the development value; App Store export rewrites it to production.
  assert.match(entitlements, /<key>aps-environment<\/key>\s*<string>development<\/string>/);
  assert.match(entitlements, /<key>com\.apple\.developer\.usernotifications\.time-sensitive<\/key>\s*<true\/>/);
  const project = read("ios/App/App.xcodeproj/project.pbxproj");
  assert.equal((project.match(/CODE_SIGN_ENTITLEMENTS = App\/App\.entitlements;/g) || []).length, 2);
  const plist = read("ios/App/App/Info.plist");
  assert.doesNotMatch(plist, /remote-notification/, "alert pushes need no background mode");
});

test("release steps name the team, bundle ID, and both App Store Connect cases", () => {
  const steps = read("docs/RELEASE_STEPS.md");
  assert.match(steps, /git pull/);
  assert.match(steps, /npm ci/);
  assert.match(steps, /npm run build/);
  assert.match(steps, /npx cap sync ios/);
  assert.match(steps, /4NJ8T765L2/);
  assert.match(steps, /com\.base69facdfe1fbc3700e00a8387\.app/);
  assert.match(steps, /Push Notifications/);
  assert.match(steps, /Time Sensitive Notifications/);
  assert.match(steps, /Any iOS Device/);
  assert.match(steps, /Archive/);
  assert.match(steps, /App Store Connect/);
  assert.match(steps, /6766993130/);
  assert.match(steps, /was deleted/);
  assert.match(steps, /\$9\.99/);
  assert.match(steps, /youneekproradar\.com\/privacy/);
  assert.match(steps, /youneekproradar\.com\/support/);
  const appfile = read("fastlane/Appfile");
  assert.match(appfile, /4NJ8T765L2/);
});
