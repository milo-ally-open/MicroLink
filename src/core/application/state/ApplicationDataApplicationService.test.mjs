import assert from "node:assert/strict";
import test from "node:test";
import { ApplicationDataApplicationService } from "./ApplicationDataApplicationService.ts";

function stateRepository(initial = null) {
  return {
    value: initial,
    loadAppData() { return this.value; },
    saveAppData(value) { this.value = value; },
    getWorkspaceFolders(workspaceId) {
      return this.value?.workspaces.find((workspace) => workspace.id === workspaceId)?.folders ?? null;
    },
    getWorkspaceRoots() {
      return [...new Set(this.value?.workspaces.flatMap((workspace) => Array.isArray(workspace.folders) ? workspace.folders : []) ?? [])];
    }
  };
}

test("application data use case validates persistence and exposes registered workspace roots", () => {
  const data = {
    workspaces: [
      { id: "first", folders: ["C:/projects/one", "C:/shared"] },
      { id: "second", folders: ["C:/shared", "D:/projects/two"] },
      { id: "malformed", folders: "not-a-list" }
    ],
    conversations: [],
    userProfile: { name: "Milo", avatar: "" },
    language: "en"
  };
  const repository = stateRepository();
  const service = new ApplicationDataApplicationService(repository);

  service.save(data);

  assert.equal(service.load(), data);
  assert.deepEqual(service.getWorkspaceRoots(), ["C:/projects/one", "C:/shared", "D:/projects/two"]);
  assert.deepEqual(service.getWorkspaceFolders("first"), ["C:/projects/one", "C:/shared"]);
});

test("application data use case rejects malformed top-level state before persistence", () => {
  const repository = stateRepository();
  const service = new ApplicationDataApplicationService(repository);

  assert.throws(() => service.save({ workspaces: [], conversations: [], userProfile: null }), /Invalid application state/);
  assert.equal(repository.value, null);
});
