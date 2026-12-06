import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");

function field(name) {
  return readFileSync(join(root, "fastlane/metadata/en-US", name), "utf8").replace(/\n$/, "");
}

test("App Store metadata stays inside Apple's character limits", () => {
  const name = field("name.txt");
  const subtitle = field("subtitle.txt");
  const promo = field("promotional_text.txt");
  const keywords = field("keywords.txt");
  assert.equal(name, "YouNeeK Pro Radar");
  assert.equal(subtitle, "Tactical NEXRAD & Alerts");
  assert.ok(name.length <= 30, `name ${name.length}`);
  assert.ok(subtitle.length <= 30, `subtitle ${subtitle.length}`);
  assert.ok(promo.length <= 170, `promo ${promo.length}`);
  assert.ok(keywords.length <= 100, `keywords ${keywords.length}`);
  assert.match(field("description.txt"), /SAFETY CONTACTS: I’M SAFE & I NEED HELP/);
  assert.match(field("release_notes.txt"), /I’m Safe and I Need Help/);
  assert.equal(field("primary_category.txt"), "WEATHER");
  assert.equal(field("secondary_category.txt"), "NAVIGATION");
  assert.equal(field("privacy_url.txt"), "https://youneekproradar.com/privacy");
  assert.equal(field("support_url.txt"), "https://youneekproradar.com/support");
  assert.match(readFileSync(join(root, "public/sw.js"), "utf8"), /networkFirst/);
  assert.match(readFileSync(join(root, "public/sw.js"), "utf8"), /request\.mode === "navigate"/);
});

test("store and in-app policy links use the public youneekproradar.com URLs", () => {
  const privacyPage = readFileSync(join(root, "src/pages/Privacy.jsx"), "utf8");
  assert.match(privacyPage, /https:\/\/youneekproradar\.com\/privacy/);
  const notes = readFileSync(join(root, "docs/APP_STORE.md"), "utf8");
  assert.match(notes, /https:\/\/youneekproradar\.com\/privacy/);
  assert.match(notes, /https:\/\/youneekproradar\.com\/support/);
  assert.doesNotMatch(
    readFileSync(join(root, "fastlane/metadata/en-US/privacy_url.txt"), "utf8"),
    /youneekartifacts\.workers\.dev/
  );
});
