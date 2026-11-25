/** MicroLink currently supports the two installed local ACP connections. */
export type HarnessId = "codex" | "deepseek";

/** Vendor-specific behavior supported by the two fixed ACP connections. */
export type HarnessCapabilityProfile = "codex" | "deepseek";

/** A launchable ACP server owned by the user, not by MicroLink's install tree. */
export interface HarnessConfiguration {
  id: HarnessId;
  name: string;
  description: string;
  /** Executable name or path. `node` is resolved to a compatible Node runtime. */
  command: string;
  args: string[];
  /** Extra working directory for the Agent process; empty uses the workspace. */
  cwd: string;
  env: Record<string, string>;
  capabilityProfile: HarnessCapabilityProfile;
  /** Fixed connection identities are seeded by MicroLink; launch details are user-configurable. */
  builtIn: boolean;
  /** Result of the last explicit connectivity test; never a live status. */
  verification?: HarnessVerification;
}

/** Persisted outcome of one "test connection" run. */
export interface HarnessVerification {
  ok: boolean;
  checkedAt: number;
  agentName?: string;
  agentVersion?: string;
  /** Human-readable failure reason; never contains file contents or tokens. */
  detail?: string;
}

/** Result of starting dsh's DeepSeek sign-in; the page runs in the in-app browser. */
export interface DeepSeekLoginStartResult {
  url: string;
}

/** Result of starting a Codex device-code login. */
export interface CodexLoginStartResult {
  started: boolean;
}

/** Live state of the Codex device-code sign-in process. */
export interface CodexLoginState {
  running: boolean;
  signedIn: boolean;
  /** Authorization page to load in the in-app browser. */
  url?: string;
  /** One-time device code the user enters on the authorization page. */
  code?: string;
  updatedAt?: number;
  error?: string;
}

/** Live state of the temporary dsh web profile used for DeepSeek sign-in. */
export interface DeepSeekLoginState {
  /** The temporary dsh web server is still running. */
  running: boolean;
  /** The credential store holds an account grant. */
  signedIn: boolean;
  /** dsh login page to load in the in-app browser. */
  url?: string;
  /** When this attempt observed a new or changed grant. */
  updatedAt?: number;
  error?: string;
}

export type HarnessProbeErrorCode =
  | "invalid-config"
  | "missing-command"
  | "not-executable"
  | "launch-failed"
  | "process-exited"
  | "protocol-mismatch"
  | "initialize-failed"
  | "session-failed"
  | "timeout"
  | "internal";

export interface HarnessProbeError {
  code: HarnessProbeErrorCode;
  /** What happened, in the user's language. */
  message: string;
  /** What the user can do next. */
  nextStep: string;
  /** Tail of the service's stderr, when it produced one. */
  stderr?: string;
}

/** A draft configuration has no id or is not saved yet; the report is informational. */
export interface HarnessProbeReport {
  ok: boolean;
  checkedAt: number;
  durationMs: number;
  /** Resolved executable path, useful to show which install was actually used. */
  executable?: string;
  agentName?: string;
  agentVersion?: string;
  protocolVersion?: number;
  models?: string[];
  reasoningEfforts?: string[];
  capabilities?: AgentCapabilitiesReport;
  error?: HarnessProbeError;
}

export type AgentId = string;
export type HarnessUsageStatus = "ready" | "needsLogin" | "needsApiKey" | "invalidApiKey" | "noWindows" | "notSupported" | "error";
export interface HarnessUsageWindow {
  windowDurationMinutes: number;
  usedPercent: number;
  resetsAt: number | null;
}
export interface DeepSeekBalanceInfo {
  currency: "CNY" | "USD";
  totalBalance: string;
  grantedBalance: string;
  toppedUpBalance: string;
}
export interface HarnessUsageSnapshot {
  harnessId: HarnessId;
  status: HarnessUsageStatus;
  checkedAt: number;
  windows?: HarnessUsageWindow[];
  balances?: DeepSeekBalanceInfo[];
  balanceAvailable?: boolean;
}
export type ReasoningEffort = "" | "low" | "medium" | "high" | "xhigh" | (string & {});
export type CapabilityKind = "tools" | "mcpServers" | "skills" | "plugins";
export type ExtensionInventoryNote = "codexMcpEmpty" | "codexMcpSource" | "codexSkillsEmpty" | "codexSkillsSource" | "codexPluginsEmpty" | "codexPluginsSource" | "deepseekMcpSource" | "deepseekSkillsUnavailable" | "deepseekPluginsEmpty" | "deepseekProfileBundles";
export interface HarnessExtensionInventory {
  mcpServers: string[];
  skills: string[];
  plugins: string[];
  notes: Partial<Record<CapabilityKind, ExtensionInventoryNote>>;
}
export type ExtensionInventory = Record<string, HarnessExtensionInventory>;
export interface AgentCapabilitySettings {
  mode: "preset" | "custom";
  tools: string[];
  mcpServers: string[];
  mcpTools: Record<string, string[]>;
  skills: string[];
  plugins: string[];
}

export type AgentConnectionState = "offline" | "connecting" | "online" | "busy" | "error";

/** Per-Agent file permissions, mapped onto the DeepSeek Harness's own presets. */
export interface AgentPermissionProfile {
  /** Mirrors dsh's `DSH_PERMISSION_MODE`: read-only, workspace-write, danger-full-access. */
  mode: "read-only" | "workspace-write" | "danger-full-access";
  /** Codex ACP exposes review presets separately from DSH permission presets. */
  codexMode?: "ask" | "auto" | "full";
  /** Workspace folders excluded from dsh's writable roots and from MicroLink's own writes. */
  readOnlyFolders: string[];
}

export interface AgentConfiguration {
  id: AgentId;
  harnessId: HarnessId;
  /** Display name and capability profile copied from the Harness for the renderer. */
  harnessName: string;
  harnessProfile: HarnessCapabilityProfile;
  name: string;
  role: string;
  description: string;
  instructions: string;
  avatar?: string;
  isDefault: boolean;
  model: string;
  reasoningEffort?: ReasoningEffort;
  /** Missing settings from legacy rows mean use the Harness preset. */
  capabilities?: AgentCapabilitySettings;
  permission: AgentPermissionProfile;
  configured: boolean;
  setupHint: string;
}

export interface AgentModelOption {
  value: string;
  name: string;
  description?: string;
  /** Opaque ACP selector value; `value` remains the model id stored by the app. */
  configValue?: string;
  providerId?: string;
}

/** Capabilities the ACP server actually advertised during `initialize`. */
export interface AgentCapabilitiesReport {
  /** Whether `session/new` accepts `additionalDirectories`. */
  additionalDirectories: boolean;
  /** Whether session lifecycle requests accept a system prompt. */
  systemPrompt: boolean;
  sessionList: boolean;
  sessionResume: boolean;
}

export interface AgentModelCatalog {
  optionId: string | null;
  currentValue: string;
  options: AgentModelOption[];
  advertised: boolean;
  reasoningOption: {
    optionId: string;
    currentValue: string;
    options: AgentModelOption[];
    advertised: boolean;
  } | null;
}

export interface AgentRuntimeState {
  id: AgentId;
  state: AgentConnectionState;
  detail?: string;
  sessions: Array<{ roomId: string; status: AgentConnectionState }>;
}

export interface RuntimeStatus {
  protocol: "ACP v1";
  workspace: string;
  nodeVersion: string | null;
  harnesses: HarnessConfiguration[];
  agents: AgentConfiguration[];
  agentTemplates: AgentConfiguration[];
  live: Record<AgentId, AgentRuntimeState>;
  communicationMcp: {
    running: boolean;
    endpoint: string | null;
    registrations: Array<{ roomId: string; agentId: AgentId }>;
  };
}

export interface PromptRequest {
  roomId: string;
  agentIds: AgentId[];
  text: string;
  userName?: string;
  workspaceFolders: string[];
  attachments?: AttachmentReference[];
}

export interface AttachmentReference {
  name: string;
  mimeType: string;
  path: string;
  kind: "image" | "file";
}

export interface StartAttachmentUploadRequest {
  name: string;
  mimeType: string;
  byteSize: number;
  workspaceFolders: string[];
}

export type AppLanguage = "zh-CN" | "ja" | "en";

export interface PersistedAppData {
  workspaces: unknown[];
  conversations: unknown[];
  userProfile: { name: string; avatar: string };
  language: AppLanguage;
}

export interface PermissionOption {
  optionId: string;
  name: string;
  kind?: string;
}

export type PermissionSource = "client-fs" | "harness-tool";

export interface PermissionRequestEvent {
  type: "permission_request";
  approvalId: string;
  roomId: string;
  agentId: AgentId;
  title: string;
  description: string;
  /** Who is asking: MicroLink's own file bridge, or a Harness tool. */
  source: PermissionSource;
  /** `session` grants are remembered for the rest of this room/agent session. */
  scope: "once" | "session";
  toolCall?: Record<string, unknown>;
  options: PermissionOption[];
}

export interface SessionUpdateEvent {
  type: "session_update";
  roomId: string;
  agentId: AgentId;
  sessionId?: string;
  update: Record<string, any>;
}

export interface AgentStatusEvent {
  type: "agent_status";
  roomId: string;
  agentId: AgentId;
  status: AgentConnectionState;
  detail?: string;
}

export type AcpEvent =
  | { type: "question_request"; questionId: string; roomId: string; agentId: AgentId; question: string; options: Array<{ label: string; description?: string }>; allowCustom: boolean }
  | PermissionRequestEvent
  | { type: "permission_result"; roomId: string; agentId: AgentId; approvalId: string; source: PermissionSource; scope: "once" | "session"; decision: "allow" | "session" | "deny" | "cancelled"; title: string; target: string; at: number }
  | SessionUpdateEvent
  | AgentStatusEvent
  | { type: "auth_url"; roomId: string; agentId: AgentId; harnessId?: HarnessId; url: string; message: string; browserError?: string }
  | { type: "turn_complete"; roomId: string; agentId: AgentId }
  | { type: "agent_error"; roomId: string; agentId: AgentId; message: string }
  | { type: "file_written"; roomId: string; agentId: AgentId; path: string };

export interface AgentUpdate {
  id: AgentId;
  harnessId: HarnessId;
  name: string;
  role: string;
  description: string;
  instructions?: string;
  avatar?: string;
  isDefault?: boolean;
  model: string;
  reasoningEffort?: ReasoningEffort;
  capabilities?: AgentCapabilitySettings;
  permission?: AgentPermissionProfile;
}

export type DownloadState = "progressing" | "completed" | "failed" | "cancelled";

/** One entry of the in-app browser's download list. */
export interface DownloadItem {
  id: string;
  name: string;
  url: string;
  /** Absolute destination; present from the moment the transfer starts. */
  path?: string;
  /** Display name of the destination folder, e.g. `Downloads`. */
  folder: string;
  receivedBytes: number;
  totalBytes: number;
  state: DownloadState;
  error?: string;
  /** True when the real Downloads folder was not writable and the file went elsewhere. */
  fallback: boolean;
  startedAt: number;
  updatedAt: number;
  /** Bytes per second over the last progress interval. */
  speedBytesPerSecond: number;
}

export type WorkspaceFileEntryKind = "directory" | "text" | "preview" | "unsupported";
export interface WorkspaceFileEntry {
  name: string;
  /** Relative to the selected linked folder; never an absolute system path. */
  relativePath: string;
  kind: WorkspaceFileEntryKind;
  size: number;
  modifiedAt: number;
}
export type WorkspaceFileChangeKind = "add" | "change" | "unlink" | "addDir" | "unlinkDir";
export interface WorkspaceFileChange {
  workspaceId: string;
  /** Index into the workspace's currently linked folders. */
  folderIndex: number;
  /** Path relative to that linked folder; absolute paths never cross IPC. */
  relativePath: string;
  kind: WorkspaceFileChangeKind;
  size: number;
  modifiedAt: number;
  /** Bounded unified diff, present when a text-file baseline is available. */
  patch?: string;
}
export interface WorkspaceWatchTarget {
  /** Index into the workspace's currently linked folders. */
  folderIndex: number;
  /** Existing directory relative to the linked folder root. */
  relativePath: string;
}
export type WorkspacePreviewAssetKind = "document" | "image" | "video" | "audio";
export type WorkspacePreviewKind = WorkspacePreviewAssetKind | "notebook";
export interface WorkspaceNotebookOutputText {
  kind: "stream" | "text" | "markdown" | "error";
  text: string;
  name?: string;
}
export interface WorkspaceNotebookOutputImage {
  kind: "image";
  dataUrl: string;
  mimeType: string;
}
export type WorkspaceNotebookOutput = WorkspaceNotebookOutputText | WorkspaceNotebookOutputImage;
export interface WorkspaceNotebookCell {
  kind: "markdown" | "code" | "raw";
  source: string;
  executionCount: number | string | null;
  outputs: WorkspaceNotebookOutput[];
}
export interface WorkspaceNotebookDocument {
  kernelName: string;
  language: string;
  cells: WorkspaceNotebookCell[];
  truncated: boolean;
}
export interface WorkspaceNotebookKernel {
  id: string;
  name: string;
  displayName: string;
  language: string;
  source: "local" | "wsl";
  distribution?: string;
}
interface WorkspaceFilePreviewBase {
  name: string;
  mimeType: string;
  size: number;
  modifiedAt: number;
}
export type WorkspaceFilePreview = WorkspaceFilePreviewBase & (
  | { kind: "notebook"; notebook: WorkspaceNotebookDocument }
  | { kind: WorkspacePreviewAssetKind; url: string }
);

export interface DesktopApi {
  loadAppData(): Promise<PersistedAppData | null>;
  saveAppData(data: PersistedAppData): Promise<void>;
  getStatus(): Promise<RuntimeStatus>;
  getExtensionInventory(): Promise<ExtensionInventory>;
  prompt(request: PromptRequest): Promise<{ accepted: true }>;
  deleteConversation(roomId: string): Promise<void>;
  cancel(roomId: string): Promise<{ cancelled: true }>;
  cancelAgent(roomId: string, agentId: AgentId): Promise<{ cancelled: true }>;
  configureAgents(agents: AgentUpdate[]): Promise<AgentConfiguration[]>;
  configureHarnesses(harnesses: HarnessConfiguration[]): Promise<HarnessConfiguration[]>;
  /** Launches a (possibly unsaved) Harness and completes an ACP handshake. */
  testHarnessConfiguration(harness: HarnessConfiguration): Promise<HarnessProbeReport>;
  /** Native file picker for the Harness launch command. */
  chooseHarnessExecutable(): Promise<string | null>;
  /** Native folder picker for the Harness working directory. */
  chooseHarnessDirectory(): Promise<string | null>;
  listAgentModels(agentId: AgentId, modelOverride?: string): Promise<AgentModelCatalog>;
  getAgentCapabilities(agentId: AgentId): Promise<AgentCapabilitiesReport>;
  authenticateAgent(agentId: AgentId): Promise<void>;
  /** Starts the Harness-level sign-in; OAuth state belongs to the Harness home. */
  authenticateHarness(harnessId: HarnessId): Promise<void>;
  /** Opens dsh's own DeepSeek sign-in page through a temporary web profile. */
  startDeepSeekLogin(harnessId: HarnessId): Promise<DeepSeekLoginStartResult>;
  getDeepSeekLoginState(harnessId: HarnessId): Promise<DeepSeekLoginState>;
  cancelDeepSeekLogin(harnessId: HarnessId): Promise<void>;
  /** Starts a fresh Codex device-code login. */
  startCodexLogin(harnessId: HarnessId): Promise<CodexLoginStartResult>;
  getCodexLoginState(harnessId: HarnessId): Promise<CodexLoginState>;
  cancelCodexLogin(harnessId: HarnessId): Promise<void>;
  getHarnessUsage(harnessId: HarnessId): Promise<HarnessUsageSnapshot>;
  hasDeepSeekUsageApiKey(): Promise<boolean>;
  saveDeepSeekUsageApiKey(apiKey: string): Promise<void>;
  openExternal(url: string): Promise<void>;
  startAttachmentUpload(request: StartAttachmentUploadRequest): Promise<string>;
  writeAttachmentUploadChunk(uploadId: string, index: number, chunk: Uint8Array): Promise<void>;
  finishAttachmentUpload(uploadId: string): Promise<AttachmentReference>;
  abortAttachmentUpload(uploadId: string): Promise<void>;
  generatedImagePreview(path: string): Promise<string | null>;
  previewWorkspaceImage(path: string): Promise<string | null>;
  openWorkspacePath(path: string): Promise<void>;
  listWorkspaceDirectory(workspaceId: string, folderIndex: number, relativePath?: string): Promise<WorkspaceFileEntry[]>;
  createWorkspaceTextFile(workspaceId: string, folderIndex: number, relativeDirectory: string, fileName: string): Promise<WorkspaceFileEntry>;
  readWorkspaceTextFile(workspaceId: string, folderIndex: number, relativePath: string): Promise<{ content: string; modifiedAt: number; revision: string }>;
  writeWorkspaceTextFile(workspaceId: string, folderIndex: number, relativePath: string, content: string, expectedRevision?: string, overwriteExternal?: boolean): Promise<{ modifiedAt: number; revision: string }>;
  startWorkspaceWatch(workspaceId: string, subscriptionId: string, targets: WorkspaceWatchTarget[]): Promise<void>;
  stopWorkspaceWatch(subscriptionId: string): Promise<void>;
  onWorkspaceFileChange(listener: (subscriptionId: string, change: WorkspaceFileChange) => void): () => void;
  previewWorkspaceFile(workspaceId: string, folderIndex: number, relativePath: string): Promise<WorkspaceFilePreview>;
  listWorkspaceNotebookKernels(): Promise<WorkspaceNotebookKernel[]>;
  importWorkspaceMarkdownImage(workspaceId: string, folderIndex: number, markdownPath: string, fileName: string, content: Uint8Array): Promise<{ relativePath: string }>;
  previewWorkspaceMarkdownImage(workspaceId: string, folderIndex: number, markdownPath: string, imageSource: string): Promise<string | null>;
  openWorkspaceFile(workspaceId: string, folderIndex: number, relativePath: string): Promise<void>;
  copyGeneratedImage(path: string): Promise<void>;
  startCommunication(): Promise<RuntimeStatus["communicationMcp"]>;
  setZoomLevel(level: number): void;
  /** Keeps the native window frame (title bar) in step with the shell theme. */
  setTheme(theme: "light" | "dark"): void;
  chooseWorkspaceFolders(): Promise<string[] | null>;
  listDownloads(): Promise<DownloadItem[]>;
  cancelDownload(id: string): Promise<void>;
  showDownloadInFolder(id: string): Promise<string | null>;
  clearDownloads(): Promise<void>;
  onDownloads(listener: (items: DownloadItem[]) => void): () => void;
  onEvent(listener: (event: AcpEvent) => void): () => void;
  respondPermission(approvalId: string, optionId: string): Promise<void>;
  answerQuestion(questionId: string, action: "accept" | "cancel", answer?: string): Promise<void>;
}

declare global {
  interface Window {
    microlink: DesktopApi;
  }
}
