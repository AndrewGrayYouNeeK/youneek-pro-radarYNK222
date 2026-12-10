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
  assert.equal(subtitle, "Storm Tracker, Alerts & NOAA");
  assert.ok(name.length <= 30, `name ${name.length}`);
  assert.ok(subtitle.length <= 30, `subtitle ${subtitle.length}`);
  assert.ok(promo.length <= 170, `promo ${promo.length}`);
  assert.ok(keywords.length <= 100, `keywords ${keywords.length}`);
  assert.match(field("description.txt"), /SAFETY CONTACTS: I’M SAFE & I NEED HELP/);
  assert.match(field("release_notes.txt"), /I’m Safe and I Need Help/);
  assert.equal(
    keywords,
    "weather,tornado,nexrad,severe,warning,hurricane,hail,flood,emergency,weather radio"
  );
  assert.equal(field("primary_category.txt"), "WEATHER");
  assert.equal(field("secondary_category.txt"), "NAVIGATION");
  assert.match(readFileSync(join(root, "public/sw.js"), "utf8"), /networkFirst/);
  assert.match(readFileSync(join(root, "public/sw.js"), "utf8"), /request\.mode === "navigate"/);
});

test("description states the $9.99 price, drops the subscription line, and words the texting feature plainly", () => {
  const description = field("description.txt");
  assert.match(description, /\$9\.99 once/);
  assert.doesNotMatch(description, /subscription/i);
  assert.doesNotMatch(description, /6\.99/);
  assert.match(
    description,
    /lets you text your contacts your location in one tap; you press Send yourself/
  );
  assert.match(description, /For information only\. Not a substitute for official warnings or 911\./);
  assert.ok(description.length <= 4000, "description " + description.length);
});

test("review notes sit in fastlane/metadata/review_information/notes.txt", () => {
  const notes = readFileSync(join(root, "fastlane/metadata/review_information/notes.txt"), "utf8");
  assert.match(notes, /safety-preview/);
  assert.match(notes, /No account is required/);
  assert.ok(notes.length <= 4000);
});
