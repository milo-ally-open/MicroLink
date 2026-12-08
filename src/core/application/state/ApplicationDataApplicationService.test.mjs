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
      { id: "first", name: "First", description: "", folders: ["C:/projects/one", "C:/shared"] },
      { id: "second", name: "Second", description: "", folders: ["C:/shared", "D:/projects/two"] },
      { id: "malformed", name: "Malformed", description: "", folders: "not-a-list" }
    ],
    conversations: [],
    userProfile: { name: "Milo", avatar: "" },
    language: "en"
  };
  const repository = stateRepository();
  const service = new ApplicationDataApplicationService(repository, repository);

  service.execute({ type: "initialize", data });

  assert.equal(service.load(), data);
  assert.deepEqual(service.getWorkspaceRoots(), ["C:/projects/one", "C:/shared", "D:/projects/two"]);
  assert.deepEqual(service.getWorkspaceFolders("first"), ["C:/projects/one", "C:/shared"]);
});

test("application data use case rejects malformed top-level state before persistence", () => {
  const repository = stateRepository();
  const service = new ApplicationDataApplicationService(repository, repository);

  assert.throws(() => service.execute({ type: "initialize", data: { workspaces: [], conversations: [], userProfile: null } }), /Invalid application state/);
  assert.equal(repository.value, null);
});

test("Core section commands merge against the latest state and preserve other business sections", () => {
  const data = {
    workspaces: [{ id: "workspace_1", name: "One", description: "", folders: ["C:/one"] }],
    conversations: [{ id: "room_1", workspaceId: "workspace_1", title: "Chat", agentIds: [], messages: [] }],
    userProfile: { name: "Milo", avatar: "" },
    language: "en"
  };
  const repository = stateRepository();
  const service = new ApplicationDataApplicationService(repository, repository);
  service.execute({ type: "initialize", data });
  service.execute({ type: "set-language", language: "ja" });
  service.execute({ type: "set-user-profile", userProfile: { name: "Milo Ally", avatar: "avatar" } });
  service.execute({ type: "mutate-workspaces", deleteIds: ["workspace_1"], upsert: [{ id: "workspace_2", name: "Two", description: "", folders: [] }] });

  assert.equal(service.load().language, "ja");
  assert.deepEqual(service.load().userProfile, { name: "Milo Ally", avatar: "avatar" });
  assert.equal(service.load().conversations[0].workspaceId, "workspace_2");
});

test("Core initialization cannot overwrite state that has already been loaded", () => {
  const original = { workspaces: [], conversations: [], userProfile: { name: "Original", avatar: "" }, language: "en" };
  const repository = stateRepository(original);
  const service = new ApplicationDataApplicationService(repository, repository);
  service.execute({ type: "initialize", data: { ...original, userProfile: { name: "Replacement", avatar: "" } } });
  assert.equal(service.load().userProfile.name, "Original");
});
