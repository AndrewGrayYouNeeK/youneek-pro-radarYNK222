import assert from "node:assert/strict";
import test from "node:test";
import { getAlertsState, readAlertsPreview } from "./getAlerts.js";

test("web is always the web state", () => {
  assert.equal(getAlertsState({ native: false, permission: "granted" }), "web");
  assert.equal(getAlertsState({}), "web");
});

test("native states", () => {
  assert.equal(getAlertsState({ native: true, permission: "prompt" }), "off");
  assert.equal(getAlertsState({ native: true, permission: "unknown" }), "off");
  assert.equal(getAlertsState({ native: true, permission: "granted" }), "on");
  assert.equal(getAlertsState({ native: true, permission: "granted", optedOut: true }), "off");
  assert.equal(getAlertsState({ native: true, permission: "denied" }), "denied");
  assert.equal(getAlertsState({ native: true, permission: "denied", optedOut: true }), "denied");
});

test("preview only in dev", () => {
  assert.equal(readAlertsPreview("?alertsPreview=native-on", true), "native-on");
  assert.equal(readAlertsPreview("?alertsPreview=native-on", false), "");
  assert.equal(readAlertsPreview("?alertsPreview=bogus", true), "");
});
