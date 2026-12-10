import type { CoreEvent } from "../../shared/contracts/events.ts";
import type { AcpSessionUpdate, AcpToolActivityUpdate, AttachmentReference } from "../../shared/contracts/acp.ts";
import type { AgentConfiguration, AgentId, RuntimeStatus } from "../../shared/contracts/agent.ts";
import { isWorkspaceTodoOutput, matchesWorkspaceMcpResultOutput } from "./agentToolOutput.ts";
import { agentName, applyWorkspaceMcpOperation, compactToolOutput, readableContent } from "./model.ts";
import type { ChatMessage, Conversation, PlanItem } from "./model.ts";
import { routeWorkspaceRuntimeEvent } from "./workspaceRuntimeEvents.ts";

type Translator = (key: string, values?: Record<string, string | number>) => string;
type StateSetter<T> = (value: T | ((current: T) => T)) => void;

interface RuntimeEventHandlerDependencies {
  agents: () => AgentConfiguration[] | undefined;
  status: StateSetter<RuntimeStatus | null>;
  conversations: StateSetter<Conversation[]>;
  updateConversation: (id: string, update: (room: Conversation) => Conversation) => void;
  appendMessage: (roomId: string, message: ChatMessage) => void;
  settleAgentActivityMessages: (roomId: string, agentId: AgentId, state: "completed" | "failed" | "cancelled") => void;
  plans: StateSetter<Record<AgentId, PlanItem[]>>;
  permissions: StateSetter<Extract<CoreEvent, { type: "permission_request" }>[] >;
  questions: StateSetter<Extract<CoreEvent, { type: "question_request" }>[] >;
  workspaceTodoChanged: (workspaceId: string) => void;
  toast: (message: string) => void;
  t: Translator;
  finishWorkspaceTurn?: (roomId: string, agentId: AgentId) => void;
}

/** Adapts normalized ACP events into renderer presentation state. */
export function createRuntimeEventHandler(deps: RuntimeEventHandlerDependencies): (event: CoreEvent) => void {
  return (event) => {
    if (event.type === "application_data_changed") return;
    if (event.type === "agent_connection_check") {
      const id = `connection-check:${event.checkId}`;
      const message = event.status === "checking" ? deps.t("checkingAgentConnection", { name: agentName(event.agentId, deps.agents()) })
        : event.status === "succeeded" ? deps.t("agentConnectionSucceeded", { name: agentName(event.agentId, deps.agents()) })
          : deps.t("agentConnectionFailed", { name: agentName(event.agentId, deps.agents()) });
      deps.updateConversation(event.roomId, (room) => {
        const existing = room.messages.findIndex((item) => item.id === id);
        const update: ChatMessage = { id, kind: "connection_check", agentId: event.agentId, text: message, detail: event.detail, createdAt: existing >= 0 ? room.messages[existing].createdAt : event.at, state: event.status };
        if (existing < 0) return { ...room, messages: [...room.messages, update], updatedAt: Date.now() };
        const messages = [...room.messages];
        messages[existing] = update;
        return { ...room, messages, updatedAt: Date.now() };
      });
      if (event.status === "failed") settleThinking(deps, event.roomId, event.agentId);
      return;
    }
    const workspaceAction = routeWorkspaceRuntimeEvent(event);
    if (workspaceAction) {
      if (workspaceAction.type === "refresh_todos") deps.workspaceTodoChanged(workspaceAction.workspaceId);
      else if (workspaceAction.type === "apply_chat_operation") {
        settleThinking(deps, workspaceAction.event.roomId, workspaceAction.event.agentId);
        deps.conversations((current) => applyWorkspaceMcpOperation(current, workspaceAction.event));
      }
      return;
    }
    if (event.type === "auth_url") return;
    if (event.type === "question_request") { settleThinking(deps, event.roomId, event.agentId); deps.questions((current) => [...current, event]); return; }
    if (event.type === "question_result") { deps.questions((current) => current.filter((question) => question.questionId !== event.questionId)); return; }
    if (event.type === "permission_request") { settleThinking(deps, event.roomId, event.agentId); deps.permissions((current) => [...current, event]); return; }
    if (event.type === "permission_result") {
      const decisionLabel = event.decision === "session" ? deps.t("permissionAllowedSession")
        : event.decision === "allow" ? deps.t("permissionAllowedOnce")
          : event.decision === "deny" ? deps.t("permissionDenied")
            : event.decision === "timed_out" ? deps.t("permissionTimedOut")
            : deps.t("permissionCancelled");
      deps.appendMessage(event.roomId, {
        id: crypto.randomUUID(), kind: "activity", agentId: event.agentId, title: decisionLabel, text: event.target,
        detail: [deps.t("permissionAuditSource", { source: deps.t(event.source === "client-fs" ? "permissionSourceClientFs" : event.source === "remote-command" ? "permissionSourceRemoteCommand" : "permissionSourceHarnessTool") }), event.target].filter(Boolean).join("\n"),
        createdAt: event.at, state: event.decision === "deny" || event.decision === "cancelled" ? "cancelled" : "completed"
      });
      return;
    }
    if (event.type === "agent_status") {
      deps.status((current) => {
        if (!current) return current;
        const previous = current.live[event.agentId];
        const sessions = previous.sessions.filter((session) => session.roomId !== event.roomId);
        sessions.push({ roomId: event.roomId, status: event.status });
        const allStatuses = sessions.map((session) => session.status);
        const state = allStatuses.includes("busy") ? "busy" : allStatuses.includes("online") ? "online" : allStatuses.includes("connecting") ? "connecting" : allStatuses.includes("error") ? "error" : "offline";
        return { ...current, live: { ...current.live, [event.agentId]: { ...previous, state, sessions } } };
      });
      if (event.status === "online") deps.settleAgentActivityMessages(event.roomId, event.agentId, "completed");
      else if (["offline", "error"].includes(event.status)) deps.settleAgentActivityMessages(event.roomId, event.agentId, "failed");
      return;
    }
    if (event.type === "session_update") { handleSessionUpdate(deps, event.roomId, event.agentId, event.update); return; }
    if (event.type === "turn_complete") {
      deps.finishWorkspaceTurn?.(event.roomId, event.agentId);
      settleThinking(deps, event.roomId, event.agentId);
      deps.status((current) => {
        if (!current) return current;
        const previous = current.live[event.agentId];
        const sessions = previous.sessions.map((session) => session.roomId === event.roomId ? { ...session, status: "online" as const } : session);
        const state = sessions.some((session) => session.status === "busy") ? "busy" : sessions.some((session) => session.status === "online") ? "online" : "offline";
        return { ...current, live: { ...current.live, [event.agentId]: { ...previous, state, sessions } } };
      });
      deps.updateConversation(event.roomId, (room) => ({
        ...room, messages: room.messages.map((message) => {
          if (message.agentId !== event.agentId) return message;
          if (message.kind === "assistant" && message.state === "streaming") return { ...message, state: "complete" };
          if (isActivityInProgress(message)) return { ...message, state: "completed" };
          return message;
        }), updatedAt: Date.now()
      }));
      return;
    }
    if (event.type === "agent_error") {
      deps.finishWorkspaceTurn?.(event.roomId, event.agentId);
      settleThinking(deps, event.roomId, event.agentId);
      deps.appendMessage(event.roomId, { id: crypto.randomUUID(), kind: "system", agentId: event.agentId, text: event.message, createdAt: Date.now(), state: "error" });
      deps.updateConversation(event.roomId, (room) => ({
        ...room, messages: room.messages.map((message) => {
          if (message.agentId !== event.agentId) return message;
          if (message.kind === "assistant" && message.state === "streaming") return { ...message, state: "error" };
          if (isActivityInProgress(message)) return { ...message, state: "failed" };
          return message;
        })
      }));
      deps.toast(deps.t("requestFailed", { name: agentName(event.agentId, deps.agents()) }));
      return;
    }
    if (event.type === "file_written") {
      deps.appendMessage(event.roomId, { id: crypto.randomUUID(), kind: "system", agentId: event.agentId, text: deps.t("fileWritten", { path: event.path }), createdAt: Date.now(), state: "complete" });
      deps.toast(deps.t("agentWroteFile", { path: event.path }));
    }
  };
}

function handleSessionUpdate(deps: RuntimeEventHandlerDependencies, roomId: string, agentId: AgentId, update: AcpSessionUpdate): void {
  if (update.kind === "message") {
    settleThinking(deps, roomId, agentId);
    const streamKey = `${roomId}:${agentId}:${update.messageId || "stream"}`;
    const chunk = readableContent(update.content);
    deps.updateConversation(roomId, (room) => {
      const index = room.messages.findIndex((message) => message.streamKey === streamKey);
      if (index < 0) {
        const message: ChatMessage = { id: streamKey, streamKey, kind: "assistant", agentId, text: chunk, createdAt: Date.now(), state: "streaming" };
        return { ...room, messages: [...room.messages, message], updatedAt: Date.now() };
      }
      const messages = [...room.messages];
      const previous = messages[index];
      messages[index] = { ...previous, text: update.mode === "replace" ? chunk : previous.text + chunk, state: "streaming" };
      return { ...room, messages, updatedAt: Date.now() };
    });
    return;
  }
  if (update.kind === "tool_activity") {
    settleThinking(deps, roomId, agentId);
    const toolUpdate = update.activity;
    const toolCallId = typeof toolUpdate.toolCallId === "string" ? toolUpdate.toolCallId : undefined;
    if (isWorkspaceMcpPresentationTool(toolUpdate)) {
      const hiddenActivityId = `tool:${roomId}:${agentId}:${toolCallId || toolUpdate.name || "activity"}`;
      deps.updateConversation(roomId, (room) => {
        const messages = room.messages.filter((message) => message.id !== hiddenActivityId);
        return messages.length === room.messages.length ? room : { ...room, messages, updatedAt: Date.now() };
      });
      return;
    }
    const id = `tool:${roomId}:${agentId}:${toolCallId || toolUpdate.name || "activity"}`;
    const generatedImages = extractGeneratedImageAttachments(toolUpdate.rawOutput, toolUpdate.content);
    deps.updateConversation(roomId, (room) => {
      const existing = room.messages.findIndex((message) => message.id === id);
      const previous = existing >= 0 ? room.messages[existing] : undefined;
      const displayTitle = toolCallDisplayName(toolUpdate, previous?.title, deps.t);
      const output = [toolUpdate.rawOutput, toolUpdate.content];
      if (isUnknownToolDisplayName(displayTitle) && room.messages.some((message) =>
        message.kind === "activity" && message.agentId === agentId && message.workspaceMcp
        && Math.abs(message.createdAt - message.workspaceMcp.startedAt) <= 120_000
        && matchesWorkspaceMcpResultOutput(output, message.workspaceMcp))) return room;
      const traceInput = toolUpdate.rawInput !== undefined ? compactToolOutput(formatTraceValue(toolUpdate.rawInput), 5000) : previous?.traceInput;
      const traceOutput = toolUpdate.rawOutput !== undefined ? compactToolOutput(hideSavedImagePaths(formatTraceValue(toolUpdate.rawOutput), generatedImages.map((image) => image.path)), 5000) : previous?.traceOutput;
      const traceContent = toolUpdate.content !== undefined
        ? compactToolOutput(hideSavedImagePaths(sanitizeTraceText(readableContent(toolUpdate.content) || formatTraceValue(toolUpdate.content)), generatedImages.map((image) => image.path)), 5000)
        : previous?.traceContent;
      const detail = compactToolOutput([
        traceInput ? `${deps.t("traceInput")}\n${traceInput}` : "", traceOutput ? `${deps.t("traceOutput")}\n${traceOutput}` : "",
        traceContent ? `${deps.t("traceContent")}\n${traceContent}` : ""
      ].filter(Boolean).join("\n\n") || deps.t("traceNoDetail"), 12_000);
      const incomingState = typeof toolUpdate.status === "string" ? toolUpdate.status : previous?.state;
      const wasTerminal = previous?.kind === "activity" && isActivityTerminal(previous);
      const requestedState = incomingState || "in_progress";
      const state = wasTerminal && isActivityInProgress({ ...previous, state: requestedState }) ? previous.state : requestedState;
      const activity: ChatMessage = {
        id, kind: "activity", agentId, title: displayTitle, detail,
        traceInput, traceOutput, traceContent, state, text: "", createdAt: previous?.createdAt ?? Date.now()
      };
      if (existing < 0) return { ...room, messages: [...room.messages, activity], updatedAt: Date.now() };
      const messages = [...room.messages];
      messages[existing] = { ...messages[existing], ...activity };
      return { ...room, messages, updatedAt: Date.now() };
    });
    if (generatedImages.length) {
      const toolId = toolCallId || "image-generation";
      deps.updateConversation(roomId, (room) => {
        const existingIds = new Set(room.messages.map((message) => message.id));
        const additions = generatedImages.map((attachment, index): ChatMessage => ({
          id: `generated-image:${roomId}:${agentId}:${toolId}:${index}:${attachment.name}`, kind: "assistant", agentId,
          text: "", createdAt: Date.now(), state: "complete", attachments: [attachment]
        })).filter((message) => !existingIds.has(message.id));
        return additions.length ? { ...room, messages: [...room.messages, ...additions], updatedAt: Date.now() } : room;
      });
    }
    return;
  }
  if (update.kind === "plan") {
    const items = update.entries.map((entry) => {
      const content = entry.content;
      const text = typeof content === "string" ? content : content && typeof content === "object" && "text" in content && typeof content.text === "string" ? content.text : "";
      return { text, done: entry.status === "completed" };
    }).filter((item): item is PlanItem => Boolean(item.text));
    deps.plans((current) => ({ ...current, [agentId]: items }));
  }
}

function settleThinking(deps: RuntimeEventHandlerDependencies, roomId: string, agentId: AgentId): void {
  let settlingIds: string[] = [];
  deps.updateConversation(roomId, (room) => {
    const messages = room.messages.map((message) => {
      if (message.kind !== "thinking" || message.agentId !== agentId || message.state !== "working") return message;
      settlingIds.push(message.id);
      return { ...message, state: "settling" };
    });
    return settlingIds.length ? { ...room, messages, updatedAt: Date.now() } : room;
  });
  if (!settlingIds.length) return;
  const removeIds = new Set(settlingIds);
  setTimeout(() => deps.updateConversation(roomId, (room) => {
    const messages = room.messages.filter((message) => !removeIds.has(message.id));
    return messages.length === room.messages.length ? room : { ...room, messages, updatedAt: Date.now() };
  }), 240);
}

export function isActivityInProgress(message: ChatMessage): boolean {
  return message.kind === "activity" && ["pending", "in_progress", "running", "started", "working"].includes(message.state || "");
}

function isActivityTerminal(message: ChatMessage): boolean {
  return message.kind === "activity" && ["completed", "complete", "done", "failed", "error", "cancelled", "canceled", "rejected"].includes(message.state || "");
}

function isWorkspaceMcpPresentationTool(update: AcpToolActivityUpdate): boolean {
  const nestedTool = update.tool && typeof update.tool === "object" ? update.tool as Record<string, unknown> : {};
  const metadata = update.metadata ?? {};
  const rawInput = parseToolInput(update.rawInput);
  const rawOutput = update.rawOutput ?? update.content;
  if (isWorkspaceTodoOutput(rawOutput)) return true;
  const namedTool = [update.name, update.toolName, update.title, nestedTool.name, nestedTool.toolName, nestedTool.tool_name, metadata.toolName, metadata.tool_name, rawInput.name, rawInput.toolName, rawInput.tool_name, rawInput.tool]
    .find((value) => typeof value === "string" && /(?:list_agents|send_message|ask_user_question|workspace_todo_(create|list|get|update|claim_next|complete|release|reopen|delete)|workspace_remote_(list_directory|read_file|write_file|exec))/.test(value));
  if (namedTool) return true;
  if (typeof rawInput.target_agent_id === "string" && typeof rawInput.message === "string") return true;
  if (typeof rawInput.question === "string") return true;
  if (typeof rawInput.todo_id === "string" || (typeof rawInput.title === "string" && ("description" in rawInput || "status" in rawInput))) return true;
  return isQueuedMessageOutput(rawOutput);
}

function isQueuedMessageOutput(value: unknown): boolean {
  if (typeof value === "string") {
    try { return isQueuedMessageOutput(JSON.parse(value)); }
    catch { return /"status"\s*:\s*"queued"/.test(value) && /"user_reply_required"\s*:\s*false/.test(value); }
  }
  if (!value || typeof value !== "object") return false;
  if (Array.isArray(value)) return value.some(isQueuedMessageOutput);
  const record = value as Record<string, unknown>;
  if (record.status === "queued" && record.user_reply_required === false) return true;
  if (typeof record.text === "string" && isQueuedMessageOutput(record.text)) return true;
  return ["content", "result", "structuredContent", "output"].some((key) => isQueuedMessageOutput(record[key]));
}

function formatTraceValue(value: unknown): string {
  if (typeof value === "string") return sanitizeTraceText(value);
  try { return JSON.stringify(sanitizeTraceValue(value), null, 2) ?? String(value); }
  catch { return String(value); }
}

function sanitizeTraceValue(value: unknown, key = "", seen = new WeakSet<object>(), depth = 0): unknown {
  if (typeof value === "string") return sanitizeTraceText(value, key);
  if (!value || typeof value !== "object") return value;
  if (depth >= 12) return "[tool data too deeply nested; omitted]";
  if (seen.has(value)) return "[circular reference; omitted]";
  seen.add(value);
  if (Array.isArray(value)) {
    const items = value.slice(0, 80).map((item) => sanitizeTraceValue(item, "", seen, depth + 1));
    if (value.length > 80) items.push(`[${value.length - 80} more items omitted]`);
    return items;
  }
  const entries = Object.entries(value as Record<string, unknown>);
  const result: Record<string, unknown> = {};
  for (const [childKey, childValue] of entries.slice(0, 120)) result[childKey] = sanitizeTraceValue(childValue, childKey, seen, depth + 1);
  if (entries.length > 120) result._omittedFields = entries.length - 120;
  return result;
}

function sanitizeTraceText(value: string, key = ""): string {
  let safe = value.replace(/(data:image\/[a-z0-9.+-]+;base64,)[a-z0-9+/=\r\n]{256,}/gi, (_match, prefix: string) => `${prefix}[image Base64 truncated]`);
  safe = safe.replace(/("(?:result|b64_json|base64|image_base64|image_data)"\s*:\s*")([a-z0-9+/=_-]{512,})(")/gi, (_match, prefix: string, payload: string, suffix: string) => `${prefix}[Base64 truncated; ${payload.length} chars]${suffix}`);
  if (safe.length > 512 && /^(?:result|b64_json|base64|image_base64|image_data)$/i.test(key) && /^[a-z0-9+/=_-]{512}/i.test(safe)) return `[Base64 content omitted; ${safe.length} chars]`;
  if (safe.length > 512 && /^[a-z0-9+/=_-]{512}/i.test(safe) && safe.length > 16_000) return `[Base64 content omitted; ${safe.length} chars]`;
  if (safe.length > 16_000) return `${safe.slice(0, 16_000)}\n[tool text truncated; ${safe.length - 16_000} chars omitted]`;
  return safe;
}

function hideSavedImagePaths(value: string, imagePaths: string[] = []): string {
  let hidden = value;
  for (const imagePath of imagePaths) {
    hidden = hidden.split(imagePath).join("[image attached]");
    const escapedPath = imagePath.replace(/\\/g, "\\\\");
    if (escapedPath !== imagePath) hidden = hidden.split(escapedPath).join("[image attached]");
  }
  return hidden.replace(/(["']?saved[_-]?path["']?\s*:\s*)(?:"(?:\\.|[^"\\])*"|'[^']*'|[^\s,}\]]+)/gi, '$1"[image attached]"');
}

function extractGeneratedImageAttachments(...values: unknown[]): AttachmentReference[] {
  const candidates = new Set<string>();
  const visited = new Set<object>();
  const addPath = (value: unknown) => {
    if (typeof value !== "string") return;
    const imagePath = value.trim();
    if (/^(?:[a-z]:[\\/]|\\\\|\/)/i.test(imagePath) && /\.(?:png|jpe?g|webp|gif|avif)$/i.test(imagePath)) candidates.add(imagePath);
  };
  const inspect = (value: unknown): void => {
    if (typeof value === "string") {
      if (!/saved[_-]?path/i.test(value)) return;
      if (value.length <= 1_000_000) { try { inspect(JSON.parse(value)); } catch { /* Harness may wrap a path in plain text. */ } }
      const match = /["']?saved[_-]?path["']?\s*:\s*("(?:\\.|[^"\\])*"|[^\s,}\]]+)/i.exec(value);
      if (match) {
        let savedPath = match[1];
        if (savedPath.startsWith('"')) { try { savedPath = JSON.parse(savedPath) as string; } catch { savedPath = savedPath.slice(1, -1); } }
        addPath(savedPath);
      }
      return;
    }
    if (!value || typeof value !== "object" || visited.has(value)) return;
    visited.add(value);
    if (Array.isArray(value)) { value.forEach(inspect); return; }
    for (const [key, nested] of Object.entries(value)) {
      if (/^saved[_-]?path$/i.test(key)) addPath(nested);
      else inspect(nested);
    }
  };
  values.forEach(inspect);
  return [...candidates].map((imagePath) => ({ name: imagePath.split(/[\\/]/).filter(Boolean).at(-1) || "generated-image", mimeType: imagePath.match(/\.([^.]+)$/)?.[1]?.toLowerCase() === "jpg" ? "image/jpeg" : `image/${imagePath.match(/\.([^.]+)$/)?.[1]?.toLowerCase() ?? "png"}`, path: imagePath, kind: "image" }));
}

function parseToolInput(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  if (typeof value === "string") { try { const parsed: unknown = JSON.parse(value); if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Record<string, unknown>; } catch { /* Opaque tool input. */ } }
  return {};
}

function toolCallDisplayName(update: AcpToolActivityUpdate, previous: string | undefined, t: Translator): string {
  const rawInput = parseToolInput(update.rawInput);
  const nestedTool = update.tool && typeof update.tool === "object" ? update.tool as Record<string, unknown> : {};
  const metadata = update.metadata ?? {};
  const rawOutput = update.rawOutput ?? update.content;
  const candidates = [update.name, update.toolName, nestedTool.name, nestedTool.toolName, nestedTool.tool_name, metadata.toolName, metadata.tool_name, rawInput.name, rawInput.toolName, rawInput.tool_name, rawInput.tool, update.title, rawInput.title];
  for (const value of candidates) {
    if (typeof value !== "string") continue;
    const clean = value.trim();
    if (!clean || isGenericToolTitle(clean) || /^(?:exec|tool|call)-[a-z\d-]{6,}$/i.test(clean)) continue;
    return compactToolOutput(clean, 100).replace(/\s+/g, " ");
  }
  const command = typeof rawInput.command === "string" ? rawInput.command : typeof rawInput.cmd === "string" ? rawInput.cmd : typeof rawInput.script === "string" ? rawInput.script : undefined;
  if (command?.trim()) return compactToolOutput(`${t("command")}: ${command.trim()}`, 100).replace(/\s+/g, " ");
  const action = typeof rawInput.action === "string" ? rawInput.action : undefined;
  if (action?.trim()) return compactToolOutput(action.trim(), 100).replace(/\s+/g, " ");
  const workspaceToolName = inferWorkspaceToolName(rawOutput, t);
  if (workspaceToolName) return workspaceToolName;
  const kind = typeof update.kind === "string" ? update.kind.trim() : "";
  if (previous && !isGenericToolTitle(previous)) return previous;
  if (kind) return kind;
  const callId = typeof update.toolCallId === "string" ? update.toolCallId.slice(0, 12) : t("unspecifiedTool");
  return t("unnamedTool", { id: callId });
}

function isGenericToolTitle(value: string): boolean {
  return /^(?:(?:agent\s*)?工具调用|未命名工具(?:\s*[·.]\s*.*)?|未知工具|tool(?:\s+call|_call)?|unnamed tool(?:\s*[·.]\s*.*)?|unknown tool|名前のないツール(?:\s*[·.]\s*.*)?)$/i.test(value.trim());
}

function isUnknownToolDisplayName(value: string): boolean {
  return isGenericToolTitle(value) || /^(?:不明なツール|unknown_tool)(?:\s*[·.]\s*.*)?$/i.test(value.trim());
}

function inferWorkspaceToolName(rawOutput: unknown, t: Translator): string | undefined {
  const findText = (value: unknown, depth = 0): string[] => {
    if (depth > 5 || value == null) return [];
    if (typeof value === "string") { try { return findText(JSON.parse(value), depth + 1); } catch { return [value]; } }
    if (Array.isArray(value)) return value.flatMap((entry) => findText(entry, depth + 1));
    if (typeof value !== "object") return [];
    const record = value as Record<string, unknown>;
    if (typeof record.text === "string") return [record.text];
    return ["content", "result", "structuredContent", "output"].flatMap((key) => findText(record[key], depth + 1));
  };
  for (const text of findText(rawOutput)) {
    try {
      const parsed: unknown = JSON.parse(text);
      if (Array.isArray(parsed) && parsed.length > 0 && parsed.every((entry) => entry && typeof entry === "object" && "id" in entry && "name" in entry && "status" in entry)) return "list_agents";
    } catch { /* Output may be plain text. */ }
    if (/\bmessage queued\b|\bqueued for\b/i.test(text)) return "send_message";
  }
  return undefined;
}
