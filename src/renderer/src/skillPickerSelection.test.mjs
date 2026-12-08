import assert from "node:assert/strict";
import test from "node:test";
import { addAgentSkillSelection, removeAgentSkillSelection } from "./skillPickerSelection.ts";

test("each Skill invocation selects one Skill and later invocations add another without toggling", () => {
  const first = { id: "skill-a", contentHash: "hash-a" };
  const second = { id: "skill-b", contentHash: "hash-b" };
  const once = addAgentSkillSelection({}, "codexAgent", first);
  const twice = addAgentSkillSelection(once, "codexAgent", second);

  assert.deepEqual(twice, { codexAgent: [first, second] });
  assert.equal(addAgentSkillSelection(twice, "codexAgent", first), twice, "selecting an existing Skill is idempotent");
  assert.deepEqual(once, { codexAgent: [first] }, "the previous state remains immutable");
});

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
