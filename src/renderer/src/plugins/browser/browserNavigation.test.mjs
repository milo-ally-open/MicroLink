import assert from "node:assert/strict";
import test from "node:test";
import { resolveBrowserTarget } from "./browserNavigation.ts";

test("browser address input accepts explicit and bare web addresses", () => {
  assert.equal(resolveBrowserTarget("https://example.com/a"), "https://example.com/a");
  assert.equal(resolveBrowserTarget("bilibili.com"), "https://bilibili.com/");
  assert.equal(resolveBrowserTarget("localhost:3000"), "https://localhost:3000/");
});

test("browser address input sends ordinary text to Google search", () => {
  assert.equal(resolveBrowserTarget("weather in Shanghai"), "https://www.google.com/search?q=weather%20in%20Shanghai");
});

test("browser address input rejects unsafe schemes and empty values", () => {
  assert.equal(resolveBrowserTarget("javascript:alert(1)"), null);
  assert.equal(resolveBrowserTarget(""), null);
});
