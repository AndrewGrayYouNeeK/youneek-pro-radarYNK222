import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const TITLE = "YouNeeK™ ProRadar™";

test("the /Radar page header and browser tab say YouNeeK™ ProRadar™, not just Radar", () => {
  const page = readFileSync(new URL("../../pages/Radar.jsx", import.meta.url), "utf8");
  const header = readFileSync(new URL("./AppHeader.jsx", import.meta.url), "utf8");
  assert.match(page, /<AppHeader title="YouNeeK™ ProRadar™" \/>/);
  assert.match(page, /document\.title = "YouNeeK™ ProRadar™"/);
  assert.match(header, /"\/Radar": "YouNeeK™ ProRadar™"/);
  assert.doesNotMatch(page, /<AppHeader title="Radar" \/>/);
  assert.equal(TITLE, "YouNeeK™ ProRadar™");
});

test("prominent product names carry the trademark mark", () => {
  const read = (path) => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");
  const NAME = "YouNeeK™ Pro Radar™";
  assert.match(read("index.html"), new RegExp(`<title>${NAME}</title>`));
  assert.match(read("index.html"), new RegExp(`apple-mobile-web-app-title" content="${NAME}"`));
  assert.equal(JSON.parse(read("public/manifest.json")).name, NAME);
  assert.match(read("src/main.jsx"), new RegExp(`document\\.title = "${NAME}"`));
  assert.match(read("public/privacy.html"), new RegExp(`<title>Privacy policy · ${NAME}</title>`));
  assert.match(read("src/components/premium/PremiumLockedPage.jsx"), new RegExp(`is in the ${NAME} app`));
  assert.match(read("README.md"), new RegExp(`^# ${NAME}`));
});
