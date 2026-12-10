import type { AgentConfiguration, AgentId, AgentRuntimeState, RuntimeStatus } from "../../shared/contracts/agent";
import type { HarnessConfiguration, HarnessId } from "../../shared/contracts/harness";
import type { AttachmentReference } from "../../shared/contracts/acp";
import type { PermissionRequestEvent, WorkspaceMcpOperationEvent } from "../../shared/contracts/events";
import type { AppLanguage, PersistedChatMessageKind } from "../../shared/contracts/application";
import type { WorkspaceFolderAssociation } from "../../shared/contracts/workspace";
import type { TurnChangedFile } from "./workspaceTurnDiff";
import { formatAgentPrompt, getAgentPromptMessages } from "../../shared/agentPromptI18n.ts";
import { matchesWorkspaceMcpResultOutput } from "./agentToolOutput.ts";

export type MessageKind = PersistedChatMessageKind;

export interface ChatMessage {
  id: string;
  kind: MessageKind;
  text: string;
  createdAt: number;
  agentId?: AgentId;
  streamKey?: string;
  title?: string;
  detail?: string;
  traceInput?: string;
  traceOutput?: string;
  traceContent?: string;
  state?: string;
  attachments?: Array<AttachmentReference & { previewUrl?: string }>;
  workspaceMcp?: WorkspaceMcpOperationEvent;
  /** A human-facing companion card for collaboration messages; the tool call itself stays in the activity stack. */
  mcpPresentation?: "send_message";
  turnChanges?: TurnChangedFile[];
  turnWorkspaceId?: string;
}

export interface Conversation {
  id: string;
  workspaceId: string;
  title: string;
  titleManuallySet?: boolean;
  createdAt: number;
  updatedAt: number;
  agentIds: AgentId[];
  messages: ChatMessage[];
}

/** Apply a lifecycle event only to its originating chat and workspace. */
export function applyWorkspaceMcpOperation(conversations: Conversation[], event: WorkspaceMcpOperationEvent): Conversation[] {
  return conversations.map((room) => {
    if (room.id !== event.roomId || room.workspaceId !== event.workspaceId) return room;
    const id = `workspace-mcp:${event.operationId}`;
    const presentationId = `workspace-mcp-message:${event.operationId}`;
    const traceInput = prettyJson(event.inputSummary);
    const traceOutput = event.error ?? (event.result !== undefined ? prettyJson(event.result) : event.resultSummary ?? "");
    const messagesWithoutDuplicateResults = room.messages.filter((message) => {
      if (message.kind !== "activity" || message.agentId !== event.agentId || !isUnknownToolTitle(message.title)) return true;
      if (Math.abs(message.createdAt - event.startedAt) > 120_000) return true;
      return !matchesWorkspaceMcpResultOutput([message.traceOutput, message.traceContent], event);
    });
    const index = messagesWithoutDuplicateResults.findIndex((message) => message.id === id);
    const presentationIndex = messagesWithoutDuplicateResults.findIndex((message) => message.id === presentationId);
    const operationMessage: ChatMessage = {
      id, kind: "activity", agentId: event.agentId, title: event.toolId, text: "",
      detail: `Input\n${traceInput}${traceOutput ? `\n\n${event.error ? "Error" : "Output"}\n${traceOutput}` : ""}`,
      traceInput, traceOutput, createdAt: event.startedAt,
      state: event.status === "running" ? "in_progress" : event.status === "succeeded" ? "completed" : "failed",
      workspaceMcp: event
    };
    const messages = [...messagesWithoutDuplicateResults];
    if (event.toolId === "send_message") {
      const presentationMessage: ChatMessage = {
        id: presentationId, kind: "workspace_mcp", agentId: event.agentId, text: "",
        createdAt: event.startedAt, workspaceMcp: event, mcpPresentation: "send_message"
      };
      if (presentationIndex < 0) messages.push(presentationMessage);
      else messages[presentationIndex] = { ...messages[presentationIndex], ...presentationMessage, createdAt: messages[presentationIndex].createdAt };
    }
    if (index < 0) messages.push(operationMessage);
    else messages[index] = { ...messages[index], ...operationMessage, createdAt: messages[index].createdAt };
    return { ...room, messages, updatedAt: event.updatedAt };
  });
}

function isUnknownToolTitle(title: string | undefined): boolean {
  return /^(?:未知工具|unknown tool|unknown_tool|不明なツール|未命名工具|unnamed tool|名前のないツール)(?:\s*[·.]\s*.*)?$/i.test(title?.trim() ?? "");
}

function prettyJson(value: unknown): string {
  if (typeof value === "string") {
    try { return JSON.stringify(JSON.parse(value), null, 2); } catch { return value; }
  }
  try { return JSON.stringify(value, null, 2) ?? String(value); }
  catch { return String(value); }
}

export interface ProjectWorkspace {
  id: string;
  name: string;
  description: string;
  folders: string[];
  /** Typed local/remote roots. `folders` remains the local-only ACP compatibility projection. */
  folderAssociations?: WorkspaceFolderAssociation[];
  /** Agent instances recruited into this workspace. Missing means a legacy workspace. */
  memberAgentIds?: AgentId[];
  createdAt: number;
  updatedAt: number;
}

export interface PlanItem {
  text: string;
  done: boolean;
}

export interface UserProfile {
  name: string;
  avatar: string;
}

export const AGENT_NAME: Record<string, string> = {
  codex: "Codex",
  deepseek: "DeepSeek Harness"
};

/** Fallback labels for the seeded Harnesses; user-configured names always win. */
export const FALLBACK_HARNESS_NAME: Record<string, string> = {
  codex: "Codex",
  deepseek: "DeepSeek Harness"
};

export function harnessName(harnesses: HarnessConfiguration[] | undefined, id: HarnessId): string {
  return harnesses?.find((harness) => harness.id === id)?.name ?? FALLBACK_HARNESS_NAME[id] ?? id;
}

/**
 * Components that only receive agents can still label a Harness because every
 * AgentConfiguration carries its Harness display name.
 */
export function agentHarnessName(agents: AgentConfiguration[], id: HarnessId): string {
  return agents.find((agent) => agent.harnessId === id)?.harnessName ?? FALLBACK_HARNESS_NAME[id] ?? id;
}

const STORAGE_KEY = "vibestudio.electron.conversations.v1";
const WORKSPACE_STORAGE_KEY = "vibestudio.electron.workspaces.v1";
const PROFILE_STORAGE_KEY = "vibestudio.electron.user-profile.v1";
const LANGUAGE_STORAGE_KEY = "vibestudio.language";
const LEGACY_STORAGE_KEYS = {
  conversations: "tongpin.electron.conversations.v1",
  workspaces: "tongpin.electron.workspaces.v1",
  profile: "tongpin.electron.user-profile.v1",
  language: "tongpin.language"
} as const;
export const DEFAULT_WORKSPACE_ID = "default-workspace";
export const DEFAULT_USER_PROFILE: UserProfile = { name: "本机用户", avatar: "" };

export function workspaceFolderKey(folder: string): string {
  const normalized = folder.replace(/[\\/]+$/, "").replace(/\\/g, "/");
  return /^(?:[a-zA-Z]:\/|\/\/)/.test(normalized) ? normalized.toLowerCase() : normalized;
}

export function uniqueWorkspaceFolders(folders: string[]): string[] {
  const seen = new Set<string>();
  return folders.filter((folder) => {
    if (typeof folder !== "string" || !folder) return false;
    const key = workspaceFolderKey(folder);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function agentName(id: AgentId | undefined, agents: AgentConfiguration[] = []): string {
  if (!id) return "Agent";
  return agents.find((agent) => agent.id === id)?.name ?? AGENT_NAME[id] ?? id;
}

export function loadUserProfile(): UserProfile {
  try {
    const value = JSON.parse(readMigratedStorage(PROFILE_STORAGE_KEY, LEGACY_STORAGE_KEYS.profile) ?? "null") as Partial<UserProfile> | null;
    if (value && typeof value === "object") return {
      name: typeof value.name === "string" && value.name.trim() ? value.name.trim().slice(0, 60) : DEFAULT_USER_PROFILE.name,
      avatar: typeof value.avatar === "string" && value.avatar.startsWith("data:image/") ? value.avatar : ""
    };
  } catch { /* Keep the default profile if saved data is invalid. */ }
  return DEFAULT_USER_PROFILE;
}

export function createConversation(workspaceId = DEFAULT_WORKSPACE_ID, agentIds: AgentId[] = []): Conversation {
  const now = Date.now();
  return {
    id: crypto.randomUUID(),
    workspaceId,
    title: "",
    titleManuallySet: false,
    createdAt: now,
    updatedAt: now,
    agentIds: [...agentIds],
    messages: []
  };
}

export function loadConversations(): Conversation[] {
  try {
    const stored = readMigratedStorage(STORAGE_KEY, LEGACY_STORAGE_KEYS.conversations);
    if (stored) {
      const parsed = JSON.parse(stored) as Conversation[];
      if (Array.isArray(parsed) && parsed.length) return parsed.map((room) => ({
        ...room,
        workspaceId: typeof room.workspaceId === "string" ? room.workspaceId : DEFAULT_WORKSPACE_ID,
        agentIds: Array.isArray(room.agentIds) ? room.agentIds : ["codex", "deepseek"],
        messages: Array.isArray(room.messages) ? room.messages : []
      }));
    }
  } catch {
    // A corrupt local history should not prevent the desktop app from opening.
  }
  return [createConversation(DEFAULT_WORKSPACE_ID)];
}

export function loadWorkspaces(): ProjectWorkspace[] {
  try {
    const parsed = JSON.parse(readMigratedStorage(WORKSPACE_STORAGE_KEY, LEGACY_STORAGE_KEYS.workspaces) ?? "null") as ProjectWorkspace[] | null;
    if (Array.isArray(parsed)) return parsed
      .filter((workspace) => workspace && typeof workspace.id === "string" && typeof workspace.name === "string" && Array.isArray(workspace.folders))
      .map((workspace) => ({
        ...workspace,
        description: typeof workspace.description === "string" ? workspace.description : "",
        folders: uniqueWorkspaceFolders(workspace.folders.filter((folder): folder is string => typeof folder === "string")),
        folderAssociations: normalizeFolderAssociations(workspace.folderAssociations, workspace.folders),
        memberAgentIds: Array.isArray(workspace.memberAgentIds) ? workspace.memberAgentIds.filter((id): id is AgentId => typeof id === "string") : undefined
      }));
  } catch {
    // A corrupt workspace list should not prevent the desktop app from opening.
  }
  return [];
}

export function createWorkspace(name: string, folders: string[] = [], id: string = crypto.randomUUID(), description = "", memberAgentIds: AgentId[] = [], folderAssociations?: WorkspaceFolderAssociation[]): ProjectWorkspace {
  const now = Date.now();
  const localFolders = uniqueWorkspaceFolders(folders);
  return { id, name: name.trim() || "新工作空间", description: description.trim(), folders: localFolders, folderAssociations: normalizeFolderAssociations(folderAssociations, localFolders), memberAgentIds: [...new Set(memberAgentIds)], createdAt: now, updatedAt: now };
}

function normalizeFolderAssociations(value: unknown, localFolders: unknown): WorkspaceFolderAssociation[] {
  if (!Array.isArray(value)) return Array.isArray(localFolders)
    ? localFolders.filter((folder): folder is string => typeof folder === "string").map((folder, index) => ({ id: `local-${index}`, kind: "local", path: folder }))
    : [];
  const associations = value.flatMap((entry, index): WorkspaceFolderAssociation[] => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
    const item = entry as Record<string, unknown>;
    const id = typeof item.id === "string" ? item.id.slice(0, 120) : `folder-${index}`;
    if (item.kind === "local" && typeof item.path === "string" && item.path.trim()) return [{ id, kind: "local", path: item.path }];
    if (item.kind === "remote" && typeof item.connectionId === "string" && typeof item.path === "string" && item.path.startsWith("/")) return [{ id, kind: "remote", connectionId: item.connectionId, path: item.path }];
    return [];
  });
  const keys = new Set<string>();
  return associations.filter((association) => {
    const key = association.kind === "local" ? `local:${workspaceFolderKey(association.path)}` : `remote:${association.connectionId}:${association.path}`;
    if (keys.has(key)) return false;
    keys.add(key);
    return true;
  });
}

export function workspaceNameFromPath(folder: string): string {
  return folder.split(/[\\/]/).filter(Boolean).at(-1) || "本机工作空间";
}

export function readLegacyLanguage(): "zh-CN" | "ja" | "en" {
  const value = readMigratedStorage(LANGUAGE_STORAGE_KEY, LEGACY_STORAGE_KEYS.language);
  return value === "ja" || value === "en" ? value : "zh-CN";
}

export function clearLegacyApplicationStorage(): void {
  localStorage.removeItem(STORAGE_KEY);
  localStorage.removeItem(WORKSPACE_STORAGE_KEY);
  localStorage.removeItem(PROFILE_STORAGE_KEY);
  localStorage.removeItem(LANGUAGE_STORAGE_KEY);
  Object.values(LEGACY_STORAGE_KEYS).forEach((key) => localStorage.removeItem(key));
}

function readMigratedStorage(key: string, legacyKey: string): string | null {
  const current = localStorage.getItem(key);
  if (current !== null) return current;
  const legacy = localStorage.getItem(legacyKey);
  if (legacy !== null) {
    localStorage.setItem(key, legacy);
    localStorage.removeItem(legacyKey);
  }
  return legacy;
}

/** Electron prefixes IPC rejections; dialogs should show the real reason. */
export function readableIpcError(reason: unknown): string {
  const message = reason instanceof Error ? reason.message : String(reason);
  return message.replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/, "").trim() || message;
}

export function readableContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.map(readableContent).join("");
  if (!content || typeof content !== "object") return "";
  const record = content as Record<string, unknown>;
  if (record.type === "text") return typeof record.text === "string" ? record.text : "";
  if (record.type === "resource_link") return typeof record.name === "string" ? record.name : typeof record.uri === "string" ? record.uri : "";
  if (record.type === "resource" && record.resource && typeof record.resource === "object" && "text" in record.resource && typeof record.resource.text === "string") return record.resource.text;
  return "";
}

export function compactToolOutput(value: string, maxCharacters = 12_000): string {
  if (!value) return "";
  let output = value.replace(
    /(data:image\/[a-z0-9.+-]+;base64,)([ \t\r\n]*)([a-z0-9+/=\r\n]{256,})/gi,
    (_match, prefix: string, whitespace: string, payload: string) => `${prefix}${whitespace}[图片 Base64 已截断，原长 ${payload.replace(/\s/g, "").length} 字符]`
  );
  output = output.replace(
    /(^|[^a-z0-9+/_=-])([a-z0-9+/_-]{512,}={0,2})(?=$|[^a-z0-9+/_=-])/gim,
    (_match, prefix: string, payload: string) => `${prefix}[Base64 内容已截断，原长 ${payload.length} 字符]`
  );
  if (output.length > maxCharacters) {
    const omitted = output.length - maxCharacters;
    output = `${output.slice(0, maxCharacters)}\n\n[工具输出过长，已截断；另有 ${omitted} 个字符省略]`;
  }
  return output;
}

export function createSharedContext(conversation: Conversation, currentText: string, userName = DEFAULT_USER_PROFILE.name, agents: AgentConfiguration[] = [], language: AppLanguage = "en"): string {
  const promptMessages = getAgentPromptMessages(language);
  const messages = promptMessages.sharedContext;
  const preferredName = userName === DEFAULT_USER_PROFILE.name ? promptMessages.defaultUserName : userName;
  const history = conversation.messages
    .filter((message) => message.kind === "user" || message.kind === "assistant")
    .slice(-14)
    .map((message) => {
      const speaker = message.kind === "user" ? preferredName : agentName(message.agentId, agents);
      const attachmentPaths = message.attachments?.length
        ? `\n${message.attachments.map((attachment) => formatAgentPrompt(messages.attachmentPath, { name: attachment.name, path: attachment.path })).join("\n")}`
        : "";
      return `${speaker}: ${message.text.slice(0, 1800)}${attachmentPaths}`;
    })
    .join("\n\n");
  return [
    formatAgentPrompt(messages.userName, { name: preferredName }),
    history ? formatAgentPrompt(messages.recentDiscussion, { history }) : messages.firstMessage,
    formatAgentPrompt(messages.currentMessage, { text: currentText })
  ].join("\n\n");
}

export function statusLabel(state: AgentRuntimeState["state"] | undefined): string {
  if (state === "busy") return "处理中";
  if (state === "connecting") return "连接中";
  if (state === "online") return "在线";
  if (state === "error") return "连接错误";
  return "可启动";
}

export function formatTime(timestamp: number): string {
  return new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit" }).format(timestamp);
}

export function formatConversationTime(timestamp: number): string {
  const date = new Date(timestamp);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return formatTime(timestamp);
  return new Intl.DateTimeFormat("zh-CN", { month: "numeric", day: "numeric" }).format(timestamp);
}

export function statusForAgent(status: RuntimeStatus | null, id: AgentId) {
  return status?.live[id];
}

/** Whether any ACP conversation currently has an active turn for this Agent. */
export function isAgentRunning(status: RuntimeStatus | null, id: AgentId): boolean {
  return status?.live[id]?.sessions.some((session) => session.status === "busy") ?? false;
}

export function permissionFallback(event: PermissionRequestEvent): string {
  return event.options.find((option) => option.kind?.startsWith("reject"))?.optionId ?? "cancelled";
}
