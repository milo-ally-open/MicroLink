import assert from "node:assert/strict";
import test from "node:test";
import { removeAgentSkillSelection } from "./skillPickerSelection.ts";

test("removing a Skill chip removes only the matching selection for that Agent", () => {
  const selections = {
    codexAgent: [{ id: "shared-id", contentHash: "codex-hash" }, { id: "other-id", contentHash: "other-hash" }],
    dshAgent: [{ id: "shared-id", contentHash: "dsh-hash" }]
  };

  assert.deepEqual(removeAgentSkillSelection(selections, "codexAgent", "shared-id"), {
    codexAgent: [{ id: "other-id", contentHash: "other-hash" }],
    dshAgent: [{ id: "shared-id", contentHash: "dsh-hash" }]
  });
  assert.equal(selections.codexAgent.length, 2, "the previous state remains immutable");
});

test("removing the last Skill drops that Agent's empty selection bucket", () => {
  assert.deepEqual(removeAgentSkillSelection({ codexAgent: [{ id: "one", contentHash: "hash" }] }, "codexAgent", "one"), {});
});
