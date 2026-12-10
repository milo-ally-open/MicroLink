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

test("IPC handlers depend on Core, while ACP runtime components expose feature-specific ports", async () => {
  const handler = await readFile(path.join(root, "src/main/ipc/registerHandlers.ts"), "utf8");
  const runtime = await readFile(path.join(root, "src/main/services/acp/host/AcpManager.ts"), "utf8");
  const sessions = await readFile(path.join(root, "src/main/services/acp/host/AcpConversationSessionService.ts"), "utf8");
  const harness = await readFile(path.join(root, "src/main/services/acp/host/AcpHarnessAdministrationService.ts"), "utf8");
  assert.match(handler, /CorePort/);
  assert.doesNotMatch(handler, /AgentRuntimePort/);
  assert.doesNotMatch(handler, /services\/acp\/(?:AcpHost|host\/AcpManager)/);
  assert.match(sessions, /application\/ports\/AgentSessionPort/);
  assert.match(harness, /application\/ports\/HarnessAdministrationPort/);
  assert.match(runtime, /AcpHarnessAdministrationService/);
  assert.match(runtime, /application\/ports\/AgentCommunicationRuntimePort/);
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
  assert.match(todoHandler, /CorePort/);
  assert.match(remoteHandler, /CorePort/);
  assert.doesNotMatch(todoHandler + remoteHandler, /WorkspaceTodoApplicationService|RemoteWorkspaceService/);
  assert.match(todoHandler, /core\.createWorkspaceTodo\(/);
  assert.match(remoteHandler, /core\.browseRemoteDirectory\(/);
});


test("ACP runtime manager has no direct Electron dependency or desktop-port responsibilities", async () => {
  const manager = await readFile(path.join(root, "src/main/services/acp/host/AcpManager.ts"), "utf8");
  const workspace = await readFile(path.join(root, "src/main/services/workspace/WorkspaceService.ts"), "utf8");
  assert.doesNotMatch(manager, /from ["']electron["']/);
  assert.doesNotMatch(manager, /DesktopRuntimePort|generatedImagePreview|chooseWorkspaceFolders|openWorkspacePath/);
  assert.doesNotMatch(workspace, /from ["']electron["']/);
  assert.match(manager, /openExternal: \(url: string\) => Promise<void>/);
});

test("permission request lifecycle is a Core application service behind a shared port", async () => {
  const permissionService = path.join(root, "src/core/application/permissions/PermissionApplicationService.ts");
  const oldPermissionService = path.join(root, "src/main/services/permission/PermissionService.ts");
  await readFile(permissionService, "utf8");
  await assert.rejects(readFile(oldPermissionService, "utf8"), { code: "ENOENT" });
  const manager = await readFile(path.join(root, "src/main/services/acp/host/AcpManager.ts"), "utf8");
  const connection = await readFile(path.join(root, "src/main/services/acp/host/protocol/common/AcpConnection.ts"), "utf8");
  const runtimePorts = await Promise.all(["AgentSessionPort", "HarnessAdministrationPort", "AttachmentTransferPort", "AgentCommunicationRuntimePort"].map((name) => readFile(path.join(root, `src/core/application/ports/${name}.ts`), "utf8")));
  const corePort = await readFile(path.join(root, "src/core/application/ports/CorePort.ts"), "utf8");
  assert.match(manager, /core\/application\/ports\/PermissionRequestPort/);
  assert.match(connection, /core\/application\/ports\/PermissionRequestPort/);
  assert.doesNotMatch(runtimePorts.join("\n"), /getPendingPermissions|answerPermission|answerQuestion/);
  assert.match(corePort, /getPendingPermissions\(\): PermissionRequestEvent\[\]/);
  assert.match(corePort, /answerPermission\(/);
  assert.match(corePort, /answerQuestion\(/);
});

test("MCP HTTP adapter delegates execution to Core and owns only transport authentication and parsing", async () => {
  const api = await readFile(path.join(root, "src/main/services/mcp/runtime/McpApplicationApiService.ts"), "utf8");
  const useCase = await readFile(path.join(root, "src/core/application/mcp/McpToolApplicationService.ts"), "utf8");
  assert.match(api, /getCore\(\)\.invokeMcpTool/);
  assert.match(api, /timingSafeEqual/);
  assert.doesNotMatch(api, /executeTool\(|WorkspaceTodoToolPort|RemoteControlToolPort|approveCommand|isRemoteWorkspacePathReadOnly/);
  assert.match(useCase, /isRemoteWorkspacePathReadOnly/);
  assert.match(useCase, /permissions\.request/);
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

test("Core event contracts do not expose ACP protocol naming", async () => {
  const files = await listSourceFiles(path.join(root, "src"));
  const references = [];
  for (const file of files) {
    const source = await readFile(file, "utf8");
    if (/\bAcpEvent\b/.test(source)) references.push(path.relative(root, file));
  }
  assert.deepEqual(references, [], "Normalized application events must use the Core contract name, not an ACP protocol name.");
  const events = await readFile(path.join(root, "src/shared/contracts/events.ts"), "utf8");
  assert.match(events, /export type CoreEvent =/);
});

test("Core is injected with distinct session, Harness, attachment, and communication ports", async () => {
  const core = await readFile(path.join(root, "src/core/CoreService.ts"), "utf8");
  const main = await readFile(path.join(root, "src/main/index.ts"), "utf8");
  assert.match(core, /sessions: AgentSessionPort/);
  assert.match(core, /harnessAdministration: HarnessAdministrationPort/);
  assert.match(core, /attachments: AttachmentTransferPort/);
  assert.match(core, /communication: AgentCommunicationRuntimePort/);
  assert.doesNotMatch(core, /AgentRuntimePort/);
  assert.match(main, /sessions: manager\.sessions, harnessAdministration: manager\.harnessAdministration, attachments: manager\.attachments, communication: manager\.communicationRuntime/);
});

test("Renderer can issue Core data commands but cannot replace the persisted snapshot", async () => {
  const preload = await readFile(path.join(root, "src/preload/index.ts"), "utf8");
  const api = await readFile(path.join(root, "src/shared/contracts/ipc.ts"), "utf8");
  const persistence = await readFile(path.join(root, "src/renderer/src/hooks/useApplicationData.ts"), "utf8");
  assert.match(preload, /updateAppData: .*IPC\.appDataCommand/);
  assert.match(api, /updateAppData\(command: ApplicationDataCommand\)/);
  assert.doesNotMatch(preload + api + persistence, /saveAppData/);
  assert.match(persistence, /type: "mutate-workspaces"/);
  assert.match(persistence, /type: "mutate-conversations"/);
});

test("Renderer receives the transport-neutral Core client separately from Electron-only capabilities", async () => {
  const preload = await readFile(path.join(root, "src/preload/index.ts"), "utf8");
  const api = await readFile(path.join(root, "src/shared/contracts/ipc.ts"), "utf8");
  const rendererFiles = await listSourceFiles(path.join(root, "src/renderer/src"));
  const renderer = (await Promise.all(rendererFiles.map((file) => readFile(file, "utf8")))).join("\n");
  assert.match(api, /export interface CoreClient/);
  assert.doesNotMatch(api, /CoreClient\s*=\s*Pick<DesktopApi/);
  assert.match(api, /export type DesktopCapabilities = Pick<DesktopApi/);
  assert.match(api, /vibestudio: DesktopCapabilities/);
  assert.match(api, /core: CoreClient/);
  assert.match(api, /onCoreEvent\(listener: \(event: CoreEvent\)/);
  assert.doesNotMatch(api, /onWorkspaceFileChange/);
  assert.match(preload, /const coreClient = Object\.fromEntries\(coreMethods\.map/);
  assert.match(preload, /exposeInMainWorld\("core", coreClient\)/);
  assert.match(preload, /const desktopCapabilities = Object\.fromEntries\(desktopMethods\.map/);
  assert.match(preload, /exposeInMainWorld\("vibestudio", desktopCapabilities\)/);
  assert.match(renderer, /window\.core\.(?:prompt|loadAppData|updateAppData|respondPermission)/);
  assert.doesNotMatch(renderer, /window\.vibestudio\.(?:prompt|loadAppData|updateAppData|respondPermission|listRemoteConnections|browseRemoteDirectory)/);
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
