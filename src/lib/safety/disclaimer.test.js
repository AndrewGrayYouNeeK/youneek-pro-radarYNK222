import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SAFETY_DISCLAIMER } from "./disclaimer.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const read = (path) => readFileSync(join(root, path), "utf8");

test("disclaimer wording is short and plain", () => {
  assert.equal(SAFETY_DISCLAIMER, "For information only. Not a substitute for official warnings or 911.");
});

test("disclaimer shows under the safety buttons, on the contacts page, and in onboarding", () => {
  assert.match(read("src/components/safety/SafetyDisclaimer.jsx"), /SAFETY_DISCLAIMER/);
  for (const path of [
    "src/components/safety/SafetyTextActions.jsx",
    "src/pages/Contacts.jsx",
    "src/components/radar/OnboardingModal.jsx",
  ]) {
    assert.match(read(path), /<SafetyDisclaimer/, path);
  }
});

test("button behavior is unchanged: both labels and the send call remain", () => {
  const actions = read("src/components/safety/SafetyTextActions.jsx");
  assert.match(actions, /send\("safe"\)/);
  assert.match(actions, /send\("emergency"\)/);
  assert.match(actions, /sendContactTexts/);
});

test("build numbers were bumped for the next store upload", () => {
  assert.match(read("android/app/build.gradle"), /versionCode 3\b/);
  const project = read("ios/App/App.xcodeproj/project.pbxproj");
  assert.equal((project.match(/CURRENT_PROJECT_VERSION = 3;/g) || []).length, 2);
  assert.doesNotMatch(project, /CURRENT_PROJECT_VERSION = 2;/);
});
