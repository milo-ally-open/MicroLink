import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const sourceRoots = ["src/core", "src/main", "src/preload", "src/renderer", "src/shared"];

async function listSourceFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map(async (entry) => {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) return listSourceFiles(file);
    return /\.(?:ts|tsx|mts|cts)$/.test(entry.name) ? [file] : [];
  }));
  return nested.flat();
}

test("application, protocol, and UI source imports feature contracts instead of the compatibility barrel", async () => {
  const files = (await Promise.all(sourceRoots.map((directory) => listSourceFiles(path.join(root, directory))))).flat();
  const violations = [];
  for (const file of files) {
    if (file === path.join(root, "src/shared/types.ts")) continue;
    const source = await readFile(file, "utf8");
    if (/\bfrom\s*["'][^"']*(?:@shared\/types|shared\/types(?:\.ts)?)["']/.test(source) || /import\(["'][^"']*shared\/types(?:\.ts)?["']\)/.test(source)) {
      violations.push(path.relative(root, file));
    }
  }
  assert.deepEqual(violations, [], "Internal imports should state which feature contract boundary they consume.");
});

test("IPC handlers depend on runtime and application ports, not ACP implementation classes", async () => {
  const handler = await readFile(path.join(root, "src/main/ipc/registerHandlers.ts"), "utf8");
  const runtime = await readFile(path.join(root, "src/main/services/acp/AcpManager.ts"), "utf8");
  assert.match(handler, /CoreService/);
  assert.doesNotMatch(handler, /AgentRuntimePort/);
  assert.doesNotMatch(handler, /services\/acp\/AcpManager/);
  assert.match(runtime, /application\/ports\/AgentRuntimePort/);
  assert.match(runtime, /WorkspaceFolderLookupPort/);
  assert.doesNotMatch(runtime, /ApplicationDataApplicationService/);
  assert.doesNotMatch(runtime, /from ["'][^"']*\/ipc\//);
});

test("Electron IPC adapter does not receive Core persistence services directly", async () => {
  const handler = await readFile(path.join(root, "src/main/ipc/registerHandlers.ts"), "utf8");
  assert.match(handler, /core\.loadApplicationData\(\)/);
  assert.match(handler, /core\.updateApplicationData\(/);
  assert.doesNotMatch(handler, /ApplicationDataApplicationService/);
  assert.doesNotMatch(handler, /applicationData/);
});

test("workspace todo and remote-workspace IPC adapters call Core instead of application implementations", async () => {
  const todoHandler = await readFile(path.join(root, "src/main/ipc/workspaceTodoHandlers.ts"), "utf8");
  const remoteHandler = await readFile(path.join(root, "src/main/ipc/remoteWorkspaceHandlers.ts"), "utf8");
  assert.match(todoHandler, /CoreService/);
  assert.match(remoteHandler, /CoreService/);
  assert.doesNotMatch(todoHandler + remoteHandler, /WorkspaceTodoApplicationService|RemoteWorkspaceService/);
  assert.match(todoHandler, /core\.createWorkspaceTodo\(/);
  assert.match(remoteHandler, /core\.browseRemoteDirectory\(/);
});


test("ACP runtime manager has no direct Electron dependency or desktop-port responsibilities", async () => {
  const manager = await readFile(path.join(root, "src/main/services/acp/AcpManager.ts"), "utf8");
  const workspace = await readFile(path.join(root, "src/main/services/workspace/WorkspaceService.ts"), "utf8");
  assert.doesNotMatch(manager, /from ["']electron["']/);
  assert.doesNotMatch(manager, /DesktopRuntimePort|generatedImagePreview|chooseWorkspaceFolders|openWorkspacePath/);
  assert.doesNotMatch(workspace, /from ["']electron["']/);
  assert.match(manager, /openExternal: \(url: string\) => Promise<void>/);
});

test("PermissionService lives under its dedicated service area and all imports use that path", async () => {
  const permissionService = path.join(root, "src/main/services/permission/PermissionService.ts");
  const oldPermissionService = path.join(root, "src/main/services/PermissionService.ts");
  await readFile(permissionService, "utf8");
  await assert.rejects(readFile(oldPermissionService, "utf8"), { code: "ENOENT" });
  const manager = await readFile(path.join(root, "src/main/services/acp/AcpManager.ts"), "utf8");
  const connection = await readFile(path.join(root, "src/main/services/acp/common/AcpConnection.ts"), "utf8");
  assert.match(manager, /\.\.\/permission\/PermissionService/);
  assert.match(connection, /\.\.\/\.\.\/permission\/PermissionService/);
});

test("Core source is transport and framework independent", async () => {
  const files = await listSourceFiles(path.join(root, "src/core"));
  const violations = [];
  for (const file of files) {
    const source = await readFile(file, "utf8");
    if (/from\s*["'][^"']*(?:electron|src\/main|src\/preload|src\/renderer|\/ipc\/)/i.test(source)) {
      violations.push(path.relative(root, file));
    }
  }
  assert.deepEqual(violations, [], "Core must not depend on Electron, UI, or transport adapters.");
});

test("Renderer can issue Core data commands but cannot replace the persisted snapshot", async () => {
  const preload = await readFile(path.join(root, "src/preload/index.ts"), "utf8");
  const api = await readFile(path.join(root, "src/shared/contracts/ipc.ts"), "utf8");
  const persistence = await readFile(path.join(root, "src/renderer/src/hooks/useApplicationData.ts"), "utf8");
  assert.match(preload, /updateAppData: .*IPC\.appDataCommand/);
  assert.match(api, /updateAppData\(command: ApplicationDataCommand\)/);
  assert.doesNotMatch(preload + api + persistence, /saveAppData/);
  assert.match(persistence, /type: "replace-workspaces"/);
  assert.match(persistence, /type: "replace-conversations"/);
});

test("Core connection API exposes snapshot plus sequenced live events", async () => {
  const core = await readFile(path.join(root, "src/core/CoreService.ts"), "utf8");
  const ipc = await readFile(path.join(root, "src/main/ipc/registerHandlers.ts"), "utf8");
  const preload = await readFile(path.join(root, "src/preload/index.ts"), "utf8");
  assert.match(core, /getSnapshot\(\)/);
  assert.match(core, /sequence: \+\+this\.sequence/);
  assert.match(ipc, /core\.subscribe/);
  assert.match(ipc, /core\.getSnapshot/);
  assert.match(preload, /envelope\.sequence > snapshotSequence/);
  assert.doesNotMatch(preload + ipc, /onEvent|IPC\.event/);
});
