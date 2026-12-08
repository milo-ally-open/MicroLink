import assert from "node:assert/strict";
import test from "node:test";
import { moveSkillPickerIndex } from "./skillPickerNavigation.ts";

test("Skill picker arrow navigation advances and wraps through visible options", () => {
  assert.equal(moveSkillPickerIndex(0, 3, "down"), 1);
  assert.equal(moveSkillPickerIndex(2, 3, "down"), 0);
  assert.equal(moveSkillPickerIndex(0, 3, "up"), 2);
  assert.equal(moveSkillPickerIndex(1, 3, "up"), 0);
});

test("Skill picker navigation stays stable while options are loading or empty", () => {
  assert.equal(moveSkillPickerIndex(0, 0, "down"), 0);
  assert.equal(moveSkillPickerIndex(4, 0, "up"), 0);
});
