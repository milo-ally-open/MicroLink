import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { AlertCircle, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import type { AcpEvent, AgentId, AgentUpdate, AppLanguage, AttachmentReference, HarnessConfiguration, HarnessId, PersistedAppData, RuntimeStatus } from "@shared/types";
import { AgentRail } from "./components/AgentRail";
import { BrowserPanel } from "./components/BrowserPanel";
import { FileWorkbench } from "./components/workspace/FileWorkbench";
import { InspectorTabs } from "./components/InspectorTabs";
import { InspectorStart } from "./components/InspectorStart";
import { AgentInstanceDialog } from "./components/AgentInstanceDialog";
import { AppSidebar } from "./components/AppSidebar";
import { ChatHeader } from "./components/ChatHeader";
import { Composer, type SlashCommandName, type SlashCommandResult } from "./components/Composer";
import { ConfirmDialog, type ConfirmDialogRequest } from "./components/ConfirmDialog";
import { MessageList } from "./components/MessageList";
import { PermissionInbox } from "./components/PermissionInbox";
import { AskUserQuestionCard } from "./components/AskUserQuestionCard";
import { RecruitMembersDialog } from "./components/RecruitMembersDialog";
import { SettingsDialog } from "./components/SettingsDialog";
import { StartupSplash } from "./components/StartupSplash";
import { Toast } from "./components/Toast";
import { UserProfileDialog } from "./components/UserProfileDialog";
import { WorkspaceDialog } from "./components/WorkspaceDialog";
import { I18nProvider, useI18n } from "./i18n";
import {
  agentName, clearLegacyApplicationStorage, compactToolOutput, createConversation, createSharedContext, createWorkspace, DEFAULT_WORKSPACE_ID, loadConversations, loadUserProfile, loadWorkspaces, readLegacyLanguage, readableContent, uniqueWorkspaceFolders, workspaceNameFromPath
} from "./model";
import type { ChatMessage, Conversation, PlanItem, ProjectWorkspace, UserProfile } from "./model";

const EMPTY_PLANS: Record<AgentId, PlanItem[]> = {};
/** Set once the user configured a Harness or explicitly chose to do it later. */
const CONNECTION_SETUP_SEEN_KEY = "microlink.harness-setup-seen";

type InspectorTabKind = "start" | "agents" | "browser" | "files";
interface InspectorTabState {
  id: string;
  kind: InspectorTabKind;
  url?: string;
  code?: string;
  login?: { kind: "codex" | "deepseek"; harnessId: HarnessId };
}

interface WorkspaceFileOpenRequest {
  requestId: string;
  tabId: string;
  workspaceId: string;
  folderIndex: number;
  relativePath: string;
}

function slashPath(value: string): string {
  const normalized = value.replace(/\\/g, "/").replace(/\/{2,}/g, (slashes) => slashes.startsWith("//") ? "//" : "/");
  if (normalized === "/" || /^[a-zA-Z]:\/$/.test(normalized)) return normalized;
  return normalized.replace(/\/$/, "");
}

function isAbsoluteFilePath(value: string): boolean {
  return /^[a-zA-Z]:[\\/]/.test(value) || value.startsWith("/") || value.startsWith("\\\\");
}

function localFilePathVariants(value: string): string[] {
  const normalized = slashPath(value);
  const variants = [normalized];
  const wslPath = /^\/mnt\/([a-z])(?:\/(.*))?$/i.exec(normalized);
  if (wslPath) variants.push(`${wslPath[1].toUpperCase()}:/${wslPath[2] ?? ""}`);
  else {
    const windowsPath = /^([a-z]):\/(.*)$/i.exec(normalized);
    if (windowsPath) variants.push(`/mnt/${windowsPath[1].toLowerCase()}/${windowsPath[2]}`);
  }
  return [...new Set(variants)];
}

function newInspectorTabId(kind: InspectorTabKind): string {
  return `${kind}-${crypto.randomUUID()}`;
}

export function App() {
  const [language, setLanguage] = useState<AppLanguage>("zh-CN");
  return <I18nProvider language={language} setLanguage={setLanguage}><AppContent language={language} /></I18nProvider>;
}

function AppContent({ language }: { language: AppLanguage }) {
  const { t, setLanguage } = useI18n();
  const [workspaces, setWorkspaces] = useState<ProjectWorkspace[]>(loadWorkspaces);
  const workspacesRef = useRef(workspaces);
  const [conversations, setConversations] = useState<Conversation[]>(loadConversations);
  const [activeId, setActiveId] = useState(conversations[0]?.id ?? "");
  const activeWorkspaceIdRef = useRef(conversations[0]?.workspaceId ?? DEFAULT_WORKSPACE_ID);
  const [status, setStatus] = useState<RuntimeStatus | null>(null);
  const statusRef = useRef<RuntimeStatus | null>(null);
  const agentCreationWorkspaceRef = useRef<string | null>(null);
  const [plans, setPlans] = useState<Record<AgentId, PlanItem[]>>(EMPTY_PLANS);
  const [userProfile, setUserProfile] = useState<UserProfile>(loadUserProfile);
  const [agentDialogHarnessId, setAgentDialogHarnessId] = useState<HarnessId | null>(null);
  const [editingAgentId, setEditingAgentId] = useState<AgentId | null>(null);
  const [harnessSettingsId, setHarnessSettingsId] = useState<HarnessId | null>(null);
  const [harnessSettingsOpen, setHarnessSettingsOpen] = useState(false);
  const [inspectorTabs, setInspectorTabs] = useState<InspectorTabState[]>(() => [{ id: "start-home", kind: "start" }]);
  const [activeInspectorTab, setActiveInspectorTab] = useState<string>("start-home");
  const [fileOpenRequest, setFileOpenRequest] = useState<WorkspaceFileOpenRequest | null>(null);
  const connectionSetupEvaluated = useRef(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [recruitMembersOpen, setRecruitMembersOpen] = useState(false);
  const [firstSendAnimationRoomId, setFirstSendAnimationRoomId] = useState<string | null>(null);
  const [workspaceDialogOpen, setWorkspaceDialogOpen] = useState(false);
  const [editingWorkspaceId, setEditingWorkspaceId] = useState<string | null>(null);
  const [confirmDialogRequest, setConfirmDialogRequest] = useState<ConfirmDialogRequest | null>(null);
  const [theme, setTheme] = useState<"light" | "dark">(() => readMigratedPreference("microlink.theme", "tongpin.theme") === "dark" ? "dark" : "light");
  const [zoomLevel, setZoomLevel] = useState(loadZoomLevel);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sidebarWidth, setSidebarWidth] = useState(() => loadPanelWidth("microlink.sidebar-width", "tongpin.sidebar-width", 248, 200, 420));
  const [inspectorWidth, setInspectorWidth] = useState(() => loadPanelWidth("microlink.inspector-width", "tongpin.inspector-width", 286, 240, 1200));
  // While a divider is dragged the width lives here and in the shell's CSS
  // variable, so pointer moves never re-render the whole app.
  const sidebarWidthLive = useRef<number | null>(null);
  const inspectorWidthLive = useRef<number | null>(null);
  const [toastMessage, setToastMessage] = useState("");
  const [permissions, setPermissions] = useState<Extract<AcpEvent, { type: "permission_request" }>[]>([]);
  const [questions, setQuestions] = useState<Extract<AcpEvent, { type: "question_request" }>[]>([]);
  const [permissionInboxAgentId, setPermissionInboxAgentId] = useState<AgentId | null>(null);
  const [runtimeError, setRuntimeError] = useState("");
  const [dataHydrated, setDataHydrated] = useState(false);
  const saveQueue = useRef<Promise<void>>(Promise.resolve());

  const activeConversation = useMemo(
    () => conversations.find((room) => room.id === activeId) ?? conversations[0],
    [conversations, activeId]
  );
  const activeWorkspace = workspaces.find((workspace) => workspace.id === activeConversation?.workspaceId) ?? workspaces[0] ?? null;
  const displayProfile = useMemo(() => ({
    ...userProfile,
    name: ["本机用户", "Local user", "ローカルユーザー"].includes(userProfile.name) ? t("localUser") : userProfile.name
  }), [userProfile, t]);
  const permissionCounts = useMemo(() => {
    const counts: Record<AgentId, number> = {};
    for (const request of permissions) counts[request.agentId] = (counts[request.agentId] ?? 0) + 1;
    return counts;
  }, [permissions]);
  const questionCounts = useMemo(() => {
    const counts: Record<AgentId, number> = {};
    for (const request of questions) counts[request.agentId] = (counts[request.agentId] ?? 0) + 1;
    return counts;
  }, [questions]);
  const attentionCounts = useMemo(() => {
    const counts: Record<AgentId, number> = { ...permissionCounts };
    for (const [agentId, count] of Object.entries(questionCounts)) counts[agentId as AgentId] = (counts[agentId as AgentId] ?? 0) + count;
    return counts;
  }, [permissionCounts, questionCounts]);
  const pendingPermissionTotal = permissions.length;
  const pendingAttentionTotal = permissions.length + questions.length;
  const agentsTabId = inspectorTabs.find((tab) => tab.kind === "agents")?.id ?? "";

  // A pending approval must never be invisible: make sure the agent tab exists
  // so its badge can show, even when the inspector is on the start or browser tab.
  useEffect(() => {
    if (!pendingAttentionTotal) return;
    setInspectorTabs((current) => current.some((tab) => tab.kind === "agents")
      ? current
      : [...current, { id: newInspectorTabId("agents"), kind: "agents" }]);
  }, [pendingAttentionTotal, inspectorTabs]);

  // Close the inbox once its queue is empty.
  useEffect(() => {
    if (!permissionInboxAgentId) return;
    if (!permissions.some((request) => request.agentId === permissionInboxAgentId)) setPermissionInboxAgentId(null);
  }, [permissionInboxAgentId, permissions]);
  const busyAgents = useMemo(() => {
    if (!activeConversation || !status) return [];
    return status.agents.filter((agent) => status.live[agent.id]?.sessions.some((session) => session.roomId === activeConversation.id && session.status === "busy")).map((agent) => agent.id);
  }, [activeConversation, status]);

  const toast = useCallback((message: string) => setToastMessage(message), []);

  const updateConversation = useCallback((id: string, update: (room: Conversation) => Conversation) => {
    setConversations((current) => current.map((room) => room.id === id ? update(room) : room));
  }, []);

  function settleAgentActivityMessages(roomId: string, agentId: AgentId, state: "completed" | "failed" | "cancelled") {
    updateConversation(roomId, (room) => ({
      ...room,
      messages: room.messages.map((message) => {
        if (message.agentId !== agentId) return message;
        if (message.kind === "assistant" && message.state === "streaming") return { ...message, state: state === "failed" ? "error" : "complete" };
        if (message.kind === "activity" && isActivityInProgress(message)) return { ...message, state };
        return message;
      }),
      updatedAt: Date.now()
    }));
  }

  const persistSnapshot = useCallback((snapshot: PersistedAppData): Promise<void> => {
    const task = saveQueue.current.then(() => window.microlink.saveAppData(snapshot));
    saveQueue.current = task.catch((error: unknown) => {
      setRuntimeError(t("databaseSaveError", { error: error instanceof Error ? error.message : String(error) }));
    });
    return task;
  }, [t]);

  useEffect(() => {
    let disposed = false;
    const hydrate = async () => {
      try {
        const stored = await window.microlink.loadAppData();
        const data: PersistedAppData = stored ?? {
          workspaces: loadWorkspaces(),
          conversations: loadConversations(),
          userProfile: loadUserProfile(),
          language: readLegacyLanguage()
        };
        let restoredWorkspaces = Array.isArray(data.workspaces) ? data.workspaces as ProjectWorkspace[] : [];
        let restoredConversations = Array.isArray(data.conversations) && data.conversations.length ? data.conversations as Conversation[] : [createConversation(DEFAULT_WORKSPACE_ID)];
        if (!restoredWorkspaces.length && statusRef.current) {
          restoredWorkspaces = [createWorkspace(workspaceNameFromPath(statusRef.current.workspace), [statusRef.current.workspace], DEFAULT_WORKSPACE_ID)];
        }
        if (restoredWorkspaces.length) {
          const workspaceIds = new Set(restoredWorkspaces.map((workspace) => workspace.id));
          restoredConversations = restoredConversations.map((room) => workspaceIds.has(room.workspaceId) ? room : { ...room, workspaceId: restoredWorkspaces[0].id });
        }
        const restoredProfile = data.userProfile && typeof data.userProfile.name === "string" ? data.userProfile : loadUserProfile();
        if (!stored) {
          await window.microlink.saveAppData({ ...data, workspaces: restoredWorkspaces, conversations: restoredConversations, userProfile: restoredProfile });
          clearLegacyApplicationStorage();
        }
        if (disposed) return;
        workspacesRef.current = restoredWorkspaces;
        setWorkspaces(restoredWorkspaces);
        setConversations(restoredConversations);
        setActiveId(restoredConversations[0]?.id ?? "");
        activeWorkspaceIdRef.current = restoredConversations[0]?.workspaceId ?? restoredWorkspaces[0]?.id ?? DEFAULT_WORKSPACE_ID;
        setUserProfile(restoredProfile);
        setLanguage(data.language === "ja" || data.language === "en" ? data.language : "zh-CN");
        setDataHydrated(true);
      } catch (error) {
        if (disposed) return;
        setRuntimeError(t("databaseLoadError", { error: error instanceof Error ? error.message : String(error) }));
        setDataHydrated(true);
      }
    };
    void hydrate();
    return () => { disposed = true; };
  }, [setLanguage]);

  useEffect(() => {
    workspacesRef.current = workspaces;
  }, [workspaces]);

  useEffect(() => {
    if (!dataHydrated) return;
    const snapshot: PersistedAppData = { workspaces, conversations, userProfile, language };
    void persistSnapshot(snapshot).catch(() => undefined);
  }, [conversations, workspaces, userProfile, language, dataHydrated, persistSnapshot]);

  useEffect(() => {
    localStorage.setItem("microlink.theme", theme);
    window.microlink?.setTheme(theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem("microlink.zoom-level", String(zoomLevel));
    window.microlink?.setZoomLevel(zoomLevel);
  }, [zoomLevel]);

  useEffect(() => { localStorage.setItem("microlink.sidebar-width", String(sidebarWidth)); }, [sidebarWidth]);
  useEffect(() => { localStorage.setItem("microlink.inspector-width", String(inspectorWidth)); }, [inspectorWidth]);

  useEffect(() => {
    const fitPanelWidths = () => {
      const viewportWidth = window.innerWidth;
      // Allow the right inspector to grow to roughly 60% of the window (a
      // 2:2:6 feel) while the chat column keeps at least 20% / 360px.
      const chatMin = Math.max(360, Math.round(viewportWidth * 0.2));
      const leftVisible = sidebarOpen && viewportWidth > 760;
      const rightVisible = inspectorOpen && viewportWidth > 980;
      if (leftVisible) {
        const maxLeft = viewportWidth - (rightVisible ? inspectorWidth + 6 : 0) - 6 - chatMin;
        setSidebarWidth((width) => Math.min(width, Math.max(200, maxLeft)));
      }
      if (rightVisible) {
        const maxRight = viewportWidth - (leftVisible ? sidebarWidth + 6 : 0) - 6 - chatMin;
        setInspectorWidth((width) => Math.min(width, Math.max(240, maxRight)));
      }
    };
    fitPanelWidths();
    window.addEventListener("resize", fitPanelWidths);
    return () => window.removeEventListener("resize", fitPanelWidths);
  }, [sidebarOpen, inspectorOpen, sidebarWidth, inspectorWidth]);

  useEffect(() => {
    let disposed = false;
    if (!window.microlink) {
      setRuntimeError(t("electronRequired"));
      return;
    }
    window.microlink.getStatus().then((value) => {
      if (disposed) return;
      statusRef.current = value;
      setStatus(value);
      const known = workspacesRef.current;
      setConversations((current) => current.map((room) => {
        if (room.messages.length > 0 || room.agentIds.length > 0) return room;
        const workspace = known.find((item) => item.id === room.workspaceId) ?? known[0];
        return { ...room, agentIds: value.agents.filter((agent) => agent.configured && (!workspace?.memberAgentIds || workspace.memberAgentIds.includes(agent.id))).map((agent) => agent.id) };
      }));
      if (!known.length) {
        const seeded = createWorkspace(workspaceNameFromPath(value.workspace), [value.workspace], DEFAULT_WORKSPACE_ID, "", value.agents.map((agent) => agent.id));
        workspacesRef.current = [seeded];
        setWorkspaces([seeded]);
        activeWorkspaceIdRef.current = seeded.id;
        setConversations((current) => current.map((room) => ({ ...room, workspaceId: seeded.id })));
      } else {
        const ids = new Set(known.map((workspace) => workspace.id));
        setConversations((current) => current.map((room) => ids.has(room.workspaceId) ? room : { ...room, workspaceId: known[0].id }));
      }
    }).catch((error: unknown) => {
      if (!disposed) setRuntimeError(error instanceof Error ? error.message : String(error));
    });
    const unsubscribe = window.microlink.onEvent((event) => handleRuntimeEvent(event));
    return () => { disposed = true; unsubscribe(); };
    // Event handling uses the current React setters and is registered once per window lifetime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(""), 2600);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  // A fresh install opens the existing fixed-connection settings once. There
  // is no separate Harness setup flow or user-defined Harness registry.
  useEffect(() => {
    if (!status || connectionSetupEvaluated.current) return;
    connectionSetupEvaluated.current = true;
    const usable = status.agents.some((agent) => agent.configured) || status.harnesses.some((harness) => harness.verification?.ok);
    if (!usable && localStorage.getItem(CONNECTION_SETUP_SEEN_KEY) !== "1") {
      setHarnessSettingsId(null);
      setHarnessSettingsOpen(true);
    }
  }, [status]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const command = event.ctrlKey || event.metaKey;
      if (command && (event.key === "+" || event.key === "=" || event.code === "NumpadAdd")) {
        event.preventDefault();
        setZoomLevel((current) => Math.min(4, current + 0.5));
        return;
      }
      if (command && (event.key === "-" || event.code === "NumpadSubtract")) {
        event.preventDefault();
        setZoomLevel((current) => Math.max(-4, current - 0.5));
        return;
      }
      if (command && event.key === "0") {
        event.preventDefault();
        setZoomLevel(0);
        return;
      }
      if (command && event.key.toLowerCase() === "n") {
        event.preventDefault();
        createNewConversation();
      }
      if (event.key === "Escape") {
        // Approvals are non-blocking now; Escape must not reject a request while
        // the user is typing or closing an unrelated dialog.
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleRuntimeEvent(event: AcpEvent) {
    if (event.type === "auth_url") return;
    if (event.type === "question_request") { setQuestions((current) => [...current, event]); return; }
    if (event.type === "permission_request") {
      setPermissions((current) => [...current, event]);
      return;
    }
    if (event.type === "permission_result") {
      // Persist the decision in the conversation so it is clear who allowed or
      // denied the request, independent of the transient dialog.
      const decisionLabel = event.decision === "session" ? t("permissionAllowedSession")
        : event.decision === "allow" ? t("permissionAllowedOnce")
          : event.decision === "deny" ? t("permissionDenied")
            : t("permissionCancelled");
      appendMessage(event.roomId, {
        id: crypto.randomUUID(),
        kind: "activity",
        agentId: event.agentId,
        title: decisionLabel,
        text: event.target,
        detail: [t("permissionAuditSource", { source: t(event.source === "client-fs" ? "permissionSourceClientFs" : "permissionSourceHarnessTool") }), event.target].filter(Boolean).join("\n"),
        createdAt: event.at,
        state: event.decision === "deny" || event.decision === "cancelled" ? "cancelled" : "completed"
      });
      return;
    }
    if (event.type === "agent_status") {
      setStatus((current) => {
        if (!current) return current;
        const previous = current.live[event.agentId];
        const sessions = previous.sessions.filter((session) => session.roomId !== event.roomId);
        sessions.push({ roomId: event.roomId, status: event.status });
        const allStatuses = sessions.map((session) => session.status);
        const state = allStatuses.includes("busy") ? "busy" : allStatuses.includes("online") ? "online" : allStatuses.includes("connecting") ? "connecting" : allStatuses.includes("error") ? "error" : "offline";
        return { ...current, live: { ...current.live, [event.agentId]: { ...previous, state, sessions } } };
      });
      if (event.status === "online") settleAgentActivityMessages(event.roomId, event.agentId, "completed");
      else if (event.status === "offline" || event.status === "error" || event.status === "connecting") settleAgentActivityMessages(event.roomId, event.agentId, "failed");
      return;
    }
    if (event.type === "session_update") {
      handleSessionUpdate(event.roomId, event.agentId, event.update);
      return;
    }
    if (event.type === "turn_complete") {
      setStatus((current) => {
        if (!current) return current;
        const previous = current.live[event.agentId];
        const sessions = previous.sessions.map((session) => session.roomId === event.roomId ? { ...session, status: "online" as const } : session);
        const state = sessions.some((session) => session.status === "busy") ? "busy" : sessions.some((session) => session.status === "online") ? "online" : "offline";
        return { ...current, live: { ...current.live, [event.agentId]: { ...previous, state, sessions } } };
      });
      updateConversation(event.roomId, (room) => ({
        ...room,
        messages: room.messages.map((message) => {
          if (message.agentId !== event.agentId) return message;
          if (message.kind === "assistant" && message.state === "streaming") return { ...message, state: "complete" };
          if (message.kind === "activity" && isActivityInProgress(message)) return { ...message, state: "completed" };
          return message;
        }),
        updatedAt: Date.now()
      }));
      return;
    }
    if (event.type === "agent_error") {
      appendMessage(event.roomId, { id: crypto.randomUUID(), kind: "system", agentId: event.agentId, text: event.message, createdAt: Date.now(), state: "error" });
      updateConversation(event.roomId, (room) => ({
        ...room,
        messages: room.messages.map((message) => {
          if (message.agentId !== event.agentId) return message;
          if (message.kind === "assistant" && message.state === "streaming") return { ...message, state: "error" };
          if (message.kind === "activity" && isActivityInProgress(message)) return { ...message, state: "failed" };
          return message;
        })
      }));
      toast(t("requestFailed", { name: agentName(event.agentId, status?.agents) }));
      return;
    }
    if (event.type === "file_written") {
      appendMessage(event.roomId, { id: crypto.randomUUID(), kind: "system", agentId: event.agentId, text: t("fileWritten", { path: event.path }), createdAt: Date.now(), state: "complete" });
      toast(t("agentWroteFile", { path: event.path }));
    }
  }

  function handleSessionUpdate(roomId: string, agentId: AgentId, update: Record<string, any>) {
    const kind = update.sessionUpdate;
    if (kind === "agent_message_chunk" || kind === "agent_message") {
      const streamKey = `${roomId}:${agentId}:${update.messageId || "stream"}`;
      const chunk = readableContent(update.content);
      updateConversation(roomId, (room) => {
        const index = room.messages.findIndex((message) => message.streamKey === streamKey);
        if (index < 0) {
          const message: ChatMessage = { id: streamKey, streamKey, kind: "assistant", agentId, text: chunk, createdAt: Date.now(), state: "streaming" };
          return { ...room, messages: [...room.messages, message], updatedAt: Date.now() };
        }
        const messages = [...room.messages];
        const previous = messages[index];
        messages[index] = { ...previous, text: kind === "agent_message" ? chunk : previous.text + chunk, state: "streaming" };
        return { ...room, messages, updatedAt: Date.now() };
      });
      return;
    }

    if (kind === "tool_call" || kind === "tool_call_update") {
      const id = `tool:${roomId}:${agentId}:${update.toolCallId || update.name || "activity"}`;
      const generatedImages = extractGeneratedImageAttachments(update.rawOutput, update.content);
      updateConversation(roomId, (room) => {
        const existing = room.messages.findIndex((message) => message.id === id);
        const previous = existing >= 0 ? room.messages[existing] : undefined;
        const traceInput = update.rawInput !== undefined ? compactToolOutput(formatTraceValue(update.rawInput), 5000) : previous?.traceInput;
        const traceOutput = update.rawOutput !== undefined ? compactToolOutput(hideSavedImagePaths(formatTraceValue(update.rawOutput), generatedImages.map((image) => image.path)), 5000) : previous?.traceOutput;
        const traceContent = update.content !== undefined
          ? compactToolOutput(hideSavedImagePaths(sanitizeTraceText(readableContent(update.content) || formatTraceValue(update.content)), generatedImages.map((image) => image.path)), 5000)
          : previous?.traceContent;
        const detail = compactToolOutput([
          traceInput ? `${t("traceInput")}\n${traceInput}` : "",
          traceOutput ? `${t("traceOutput")}\n${traceOutput}` : "",
          traceContent ? `${t("traceContent")}\n${traceContent}` : ""
        ].filter(Boolean).join("\n\n") || t("traceNoDetail"), 12_000);
        const incomingState = typeof update.status === "string" ? update.status : previous?.state;
        const wasTerminal = previous?.kind === "activity" && isActivityTerminal(previous);
        const requestedState = incomingState || "in_progress";
        const state = wasTerminal && isActivityInProgress({ ...previous, state: requestedState }) ? previous.state : requestedState;
        const activity: ChatMessage = {
          id,
          kind: "activity",
          agentId,
          title: toolCallDisplayName(update, previous?.title, t),
          detail,
          traceInput,
          traceOutput,
          traceContent,
          state,
          text: "",
          createdAt: previous?.createdAt ?? Date.now()
        };
        if (existing < 0) return { ...room, messages: [...room.messages, activity], updatedAt: Date.now() };
        const messages = [...room.messages];
        messages[existing] = { ...messages[existing], ...activity };
        return { ...room, messages, updatedAt: Date.now() };
      });
      if (generatedImages.length) {
        const toolId = typeof update.toolCallId === "string" ? update.toolCallId : typeof update.name === "string" ? update.name : "image-generation";
        updateConversation(roomId, (room) => {
          const existingIds = new Set(room.messages.map((message) => message.id));
          const additions = generatedImages.map((attachment, index): ChatMessage => ({
            id: `generated-image:${roomId}:${agentId}:${toolId}:${index}:${attachment.name}`,
            kind: "assistant",
            agentId,
            text: "",
            createdAt: Date.now(),
            state: "complete",
            attachments: [attachment]
          })).filter((message) => !existingIds.has(message.id));
          return additions.length ? { ...room, messages: [...room.messages, ...additions], updatedAt: Date.now() } : room;
        });
      }
      return;
    }

    if (kind === "plan" || kind === "plan_update") {
      const entries = Array.isArray(update.entries) ? update.entries : [];
      const items = entries.map((entry: any) => ({ text: typeof entry.content === "string" ? entry.content : entry.content?.text, done: entry.status === "completed" })).filter((item: PlanItem) => Boolean(item.text));
      setPlans((current) => ({ ...current, [agentId]: items }));
    }
  }

  function appendMessage(roomId: string, message: ChatMessage) {
    updateConversation(roomId, (room) => ({ ...room, messages: [...room.messages, message], updatedAt: Date.now() }));
  }

  function createNewConversation() {
    createConversationInWorkspace(activeWorkspaceIdRef.current || workspacesRef.current[0]?.id || DEFAULT_WORKSPACE_ID);
  }

  function createConversationInWorkspace(workspaceId: string) {
    const room = createConversation(workspaceId, workspaceParticipantIds(workspaceId));
    setConversations((current) => [room, ...current]);
    setActiveId(room.id);
    activeWorkspaceIdRef.current = workspaceId;
    setPlans(EMPTY_PLANS);
  }

  function workspaceParticipantIds(workspaceId: string): AgentId[] {
    const workspace = workspacesRef.current.find((item) => item.id === workspaceId);
    return (status?.agents ?? [])
      .filter((agent) => agent.configured && (!workspace?.memberAgentIds || workspace.memberAgentIds.includes(agent.id)))
      .map((agent) => agent.id);
  }

  function renameConversation(id: string, title: string) {
    const cleanTitle = title.trim().slice(0, 80);
    if (!cleanTitle) return;
    updateConversation(id, (room) => ({ ...room, title: cleanTitle, titleManuallySet: true, updatedAt: Date.now() }));
    toast(t("conversationSaved"));
  }

  function selectConversation(id: string) {
    setActiveId(id);
    const selected = conversations.find((room) => room.id === id);
    if (selected) activeWorkspaceIdRef.current = selected.workspaceId;
    setPlans(EMPTY_PLANS);
  }

  function deleteConversation(id: string) {
    const target = conversations.find((room) => room.id === id);
    const targetTitle = target && !target.titleManuallySet && target.messages.length === 0 && target.title === "新的协作"
      ? t("unnamedConversation")
      : target?.title || t("unnamedConversation");
    if (!target) return;
    setConfirmDialogRequest({
      title: t("confirmActionTitle"),
      message: t("deleteConversationConfirm", { title: targetTitle }),
      confirmLabel: t("delete"),
      destructive: true,
      onConfirm: async () => {
        const remaining = conversations.filter((room) => room.id !== id);
        const replacement = remaining.length ? null : createConversation(target.workspaceId, workspaceParticipantIds(target.workspaceId));
        const next = replacement ? [replacement] : remaining;
        try {
          await window.microlink.deleteConversation(id);
          await persistSnapshot({ workspaces, conversations: next, userProfile, language });
        } catch (error) {
          toast(error instanceof Error ? error.message : String(error));
          return;
        }
        setPermissions((current) => current.filter((request) => request.roomId !== id));
        setConversations(next);
        if (activeId === id && next.length) {
          const nextActive = remaining.find((room) => room.workspaceId === target.workspaceId) ?? next[0];
          setActiveId(nextActive.id);
          activeWorkspaceIdRef.current = nextActive.workspaceId;
          setPlans(EMPTY_PLANS);
        }
        toast(t("conversationDeleted"));
      }
    });
  }

  function removeWorkspace(id: string) {
    const removed = workspacesRef.current.find((workspace) => workspace.id === id);
    if (!removed) return;
    let nextWorkspaces = workspacesRef.current.filter((workspace) => workspace.id !== id);
    let fallback = nextWorkspaces[0];
    if (!fallback) {
      // Keep the app usable after removing the last workspace; only the app's
      // workspace record changes, and the referenced local folders stay put.
      fallback = createWorkspace(t("defaultWorkspaceName"), removed.folders, DEFAULT_WORKSPACE_ID);
      nextWorkspaces = [fallback];
    }
    setConfirmDialogRequest({
      title: t("confirmActionTitle"),
      message: t("removeWorkspaceConfirm", { name: removed.name, target: fallback.name }),
      confirmLabel: t("removeWorkspace"),
      destructive: true,
      onConfirm: async () => {
        const nextConversations = conversations.map((room) => room.workspaceId === id
          ? { ...room, workspaceId: fallback!.id, updatedAt: Date.now() }
          : room);
        try {
          await persistSnapshot({ workspaces: nextWorkspaces, conversations: nextConversations, userProfile, language });
        } catch (error) {
          toast(error instanceof Error ? error.message : String(error));
          return;
        }
        workspacesRef.current = nextWorkspaces;
        setWorkspaces(nextWorkspaces);
        setConversations(nextConversations);
        activeWorkspaceIdRef.current = nextConversations.find((room) => room.id === activeId)?.workspaceId ?? fallback.id;
        toast(t("workspaceRemoved"));
      }
    });
  }

  function selectWorkspace(workspaceId: string) {
    activeWorkspaceIdRef.current = workspaceId;
    const newest = conversations.filter((room) => room.workspaceId === workspaceId).sort((a, b) => b.updatedAt - a.updatedAt)[0];
    if (newest) selectConversation(newest.id);
    else createConversationInWorkspace(workspaceId);
  }

  function createNewWorkspace(name: string, description: string, folders: string[], memberAgentIds: AgentId[]) {
    const workspace = createWorkspace(name, folders, crypto.randomUUID(), description, memberAgentIds);
    const next = [...workspacesRef.current, workspace];
    workspacesRef.current = next;
    setWorkspaces(next);
    createConversationInWorkspace(workspace.id);
  }

  function editWorkspace(workspaceId: string) {
    setEditingWorkspaceId(workspaceId);
    setWorkspaceDialogOpen(true);
  }

  async function saveWorkspace(workspaceId: string, name: string, description: string, folders: string[], memberAgentIds: AgentId[]) {
    const knownAgentIds = new Set(status?.agents.map((agent) => agent.id) ?? []);
    const members = [...new Set(memberAgentIds)].filter((id) => knownAgentIds.has(id));
    const next = workspacesRef.current.map((workspace) => workspace.id === workspaceId
      ? { ...workspace, name, description, folders: uniqueWorkspaceFolders(folders), memberAgentIds: members, updatedAt: Date.now() }
      : workspace);
    const availableMembers = members.filter((id) => status?.agents.some((agent) => agent.id === id && agent.configured));
    const nextConversations = conversations.map((room) => {
      if (room.workspaceId !== workspaceId) return room;
      return { ...room, agentIds: availableMembers, updatedAt: Date.now() };
    });
    try {
      await persistSnapshot({ workspaces: next, conversations: nextConversations, userProfile, language });
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error));
      return;
    }
    workspacesRef.current = next;
    setWorkspaces(next);
    setConversations(nextConversations);
    toast(t("workspaceSaved"));
  }

  async function addWorkspaceFolders(workspaceId: string) {
    try {
      const selected = await window.microlink.chooseWorkspaceFolders();
      if (!selected?.length) return;
      const next = workspacesRef.current.map((workspace) => workspace.id !== workspaceId ? workspace : {
        ...workspace,
        folders: uniqueWorkspaceFolders([...workspace.folders, ...selected]),
        updatedAt: Date.now()
      });
      await persistSnapshot({ workspaces: next, conversations, userProfile, language });
      workspacesRef.current = next;
      setWorkspaces(next);
      toast(t("foldersAdded", { count: selected.length }));
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error));
    }
  }

  async function chooseWorkspaceFolders() {
    try { return await window.microlink.chooseWorkspaceFolders(); }
    catch (error) { toast(error instanceof Error ? error.message : String(error)); return null; }
  }

  function toggleAgent(id: AgentId) {
    if (!activeConversation) return;
    updateConversation(activeConversation.id, (room) => {
      const isIncluded = room.agentIds.includes(id);
      const agentIds = isIncluded ? room.agentIds.filter((item) => item !== id) : [...room.agentIds, id];
      return { ...room, agentIds };
    });
  }

  async function stopAgent(id: AgentId) {
    if (!activeConversation) return;
    try {
      settleAgentActivityMessages(activeConversation.id, id, "cancelled");
      setStatus((current) => {
        const live = current?.live[id];
        if (!current || !live) return current;
        const sessions = live.sessions.map((session) => session.roomId === activeConversation.id ? { ...session, status: "online" as const } : session);
        const state = sessions.some((session) => session.status === "busy") ? "busy" : sessions.some((session) => session.status === "online") ? "online" : "offline";
        return { ...current, live: { ...current.live, [id]: { ...live, sessions, state } } };
      });
      await window.microlink.cancelAgent(activeConversation.id, id);
      toast(t("stopRequested", { name: agentName(id, status?.agents) }));
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error));
    }
  }

  async function stopConversation(roomId: string) {
    const runningIds = status?.agents.filter((agent) => status.live[agent.id]?.sessions.some((session) => session.roomId === roomId && session.status === "busy")).map((agent) => agent.id) ?? [];
    for (const agentId of runningIds) settleAgentActivityMessages(roomId, agentId, "cancelled");
    setStatus((current) => current ? {
      ...current,
      live: Object.fromEntries(Object.entries(current.live).map(([agentId, agent]) => {
        const sessions = agent.sessions.map((session) => session.roomId === roomId && session.status === "busy" ? { ...session, status: "online" as const } : session);
        const state = sessions.some((session) => session.status === "busy") ? "busy" : sessions.some((session) => session.status === "online") ? "online" : "offline";
        return [agentId, { ...agent, sessions, state }];
      }))
    } : current);
    try { await window.microlink.cancel(roomId); }
    catch (error) { toast(error instanceof Error ? error.message : t("requestFailed", { name: t("agents") })); }
  }

  async function sendMessage(text: string, attachments: Array<AttachmentReference & { previewUrl?: string }>, targets?: AgentId[]) {
    if (!activeConversation) return;
    if (!activeWorkspace?.folders.length) {
      toast(t("needWorkspaceFolder"));
      return;
    }
    const promptText = text.trim() || (attachments.length ? t("emptyAttachmentPrompt") : "");
    const attachmentReferences: AttachmentReference[] = attachments.map(({ name, mimeType, path, kind }) => ({ name, mimeType, path, kind }));
    const attachmentNotes = attachments.map((attachment) => t("attachmentLabel", { name: attachment.name, type: attachment.kind === "image" ? t("imageType") : attachment.mimeType, path: attachment.path }));
    const shownText = promptText;
    const agentText = [promptText, ...attachmentNotes].filter(Boolean).join("\n\n");
    const recipients = targets?.length ? targets : activeConversation.agentIds;
    const context = createSharedContext(activeConversation, agentText, displayProfile.name, status?.agents ?? []);
    if (!activeConversation.messages.length) {
      const roomId = activeConversation.id;
      setFirstSendAnimationRoomId(roomId);
      window.setTimeout(() => setFirstSendAnimationRoomId((current) => current === roomId ? null : current), 720);
    }
    const userMessage: ChatMessage = {
      id: crypto.randomUUID(),
      kind: "user",
      text: shownText,
      createdAt: Date.now(),
      attachments
    };
    updateConversation(activeConversation.id, (room) => ({
      ...room,
      title: room.messages.length === 0 && text && !room.titleManuallySet ? text.replace(/\s+/g, " ").slice(0, 32) : room.title,
      messages: [...room.messages, userMessage],
      updatedAt: Date.now()
    }));
    setRuntimeError("");
    try {
      await window.microlink.prompt({ roomId: activeConversation.id, agentIds: recipients, text: context, userName: displayProfile.name, workspaceFolders: activeWorkspace.folders, attachments: attachmentReferences });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      appendMessage(activeConversation.id, { id: crypto.randomUUID(), kind: "system", text: message, createdAt: Date.now() });
      toast(message);
    }
  }

  async function executeSlashCommand(command: SlashCommandName): Promise<SlashCommandResult> {
    const currentRoomId = activeConversation?.id;
    const freshStatus = await window.microlink.getStatus();
    setStatus(freshStatus);
    if (command === "harness") {
      return {
        command,
        harnesses: freshStatus.harnesses.map((harness) => ({
          harnessId: harness.id,
          name: harness.name,
          profile: harness.capabilityProfile,
          agentCount: freshStatus.agents.filter((agent) => agent.harnessId === harness.id).length
        }))
      };
    }

    if (command === "agents") {
      return {
        command,
        harnesses: freshStatus.harnesses.map((harness) => ({
          harnessId: harness.id,
          name: harness.name,
          agents: freshStatus.agents.filter((agent) => agent.harnessId === harness.id).map((agent) => ({
            id: agent.id,
            harnessId: agent.harnessId,
            name: agent.name,
            avatar: agent.avatar
          }))
        }))
      };
    }

    if (command === "permission") {
      return {
        command,
        agents: freshStatus.agents.map((agent) => ({
          id: agent.id,
          name: agent.name,
          mode: agent.harnessProfile === "codex" ? `codex-${agent.permission.codexMode ?? "ask"}` : agent.permission.mode,
          profile: agent.harnessProfile,
          readOnlyFolders: [...agent.permission.readOnlyFolders]
        }))
      };
    }

    const mcp = freshStatus.communicationMcp;
    const currentRegistrations = mcp.registrations.filter((item) => item.roomId === currentRoomId);
    const agentNameById = new Map(freshStatus.agents.map((agent) => [agent.id, agent.name]));
    return {
      command,
      running: mcp.running,
      endpoint: mcp.endpoint,
      registeredSessions: mcp.registrations.length,
      currentAgents: currentRegistrations.map((item) => agentNameById.get(item.agentId) ?? item.agentId)
    };
  }

  async function startCommunicationFromSlash(): Promise<Extract<SlashCommandResult, { command: "mcp" }>> {
    await window.microlink.startCommunication();
    const freshStatus = await window.microlink.getStatus();
    setStatus(freshStatus);
    const mcp = freshStatus.communicationMcp;
    const currentRegistrations = mcp.registrations.filter((item) => item.roomId === activeConversation?.id);
    const agentNameById = new Map(freshStatus.agents.map((agent) => [agent.id, agent.name]));
    return {
      command: "mcp",
      running: mcp.running,
      endpoint: mcp.endpoint,
      registeredSessions: mcp.registrations.length,
      currentAgents: currentRegistrations.map((item) => agentNameById.get(item.agentId) ?? item.agentId)
    };
  }

  async function saveAgents(updates: AgentUpdate[], activateAgentId?: AgentId, successMessage = activateAgentId ? t("addAgentCreated") : t("settingsSaved"), harnesses?: HarnessConfiguration[]) {
    const configured = await window.microlink.configureAgents(updates);
    // Persist connection parameters after the Agent edits made in the same form.
    if (harnesses) await window.microlink.configureHarnesses(harnesses);
    const nextStatus = await window.microlink.getStatus();
    setStatus(nextStatus);
    const retained = new Set(configured.filter((agent) => agent.configured).map((agent) => agent.id));
    setConversations((current) => current.map((room) => {
      const agentIds = room.agentIds.filter((id) => retained.has(id));
      const workspace = workspacesRef.current.find((item) => item.id === room.workspaceId);
      const belongsToWorkspace = !workspace?.memberAgentIds || workspace.memberAgentIds.includes(activateAgentId ?? "") || workspace.id === agentCreationWorkspaceRef.current;
      if (activateAgentId && room.id === activeConversation?.id && retained.has(activateAgentId) && belongsToWorkspace && !agentIds.includes(activateAgentId)) agentIds.push(activateAgentId);
      return { ...room, agentIds };
    }));
    toast(successMessage);
  }

  async function setAgentPermission(agentId: AgentId, mode: "read-only" | "workspace-write" | "danger-full-access" | "codex-ask" | "codex-auto" | "codex-full") {
    if (!status) return;
    const updates: AgentUpdate[] = status.agents.map(({ id, harnessId, name, role, description, instructions, avatar, model, reasoningEffort, capabilities, permission }) => ({
      id, harnessId, name, role, description, instructions, avatar, model, reasoningEffort, capabilities, permission
    }));
    const target = updates.find((update) => update.id === agentId);
    if (!target) return;
    const current = status.agents.find((agent) => agent.id === agentId)?.permission;
    target.permission = mode.startsWith("codex-")
      ? { ...(current ?? { mode: "workspace-write", readOnlyFolders: [] }), codexMode: mode.slice(6) as "ask" | "auto" | "full" }
      : { ...(current ?? { mode: "workspace-write", readOnlyFolders: [] }), mode: mode as "read-only" | "workspace-write" | "danger-full-access" };
    await saveAgents(updates);
  }

  async function saveAgentInstance(agent: AgentUpdate) {
    if (!status) throw new Error(t("agentStatusNotReady"));
    const updates: AgentUpdate[] = status.agents.map(({ id, harnessId, name, role, description, instructions, avatar, model, reasoningEffort, capabilities, permission }) => ({
        id, harnessId, name, role, description, instructions, avatar, model, reasoningEffort, capabilities, permission
    }));
    const isEditing = editingAgentId !== null;
    if (isEditing) {
      const index = updates.findIndex(({ id }) => id === editingAgentId);
      if (index < 0) throw new Error(t("agentNotFound"));
      updates[index] = agent;
    } else {
      updates.push(agent);
    }
    const enrollWorkspaceId = isEditing ? null : agentCreationWorkspaceRef.current;
    await saveAgents(updates, isEditing ? undefined : agent.id, isEditing ? t("agentUpdated") : undefined);
    if (enrollWorkspaceId) {
      const nextWorkspaces = workspacesRef.current.map((workspace) => workspace.id !== enrollWorkspaceId || !Array.isArray(workspace.memberAgentIds)
        ? workspace
        : { ...workspace, memberAgentIds: [...new Set([...workspace.memberAgentIds, agent.id])], updatedAt: Date.now() });
      workspacesRef.current = nextWorkspaces;
      setWorkspaces(nextWorkspaces);
    }
    agentCreationWorkspaceRef.current = null;
  }

  function deleteAgentInstance(agentId: AgentId) {
    const agent = status?.agents.find((item) => item.id === agentId);
    if (!status || !agent) return;
    setConfirmDialogRequest({
      title: t("confirmActionTitle"),
      message: t("deleteAgentConfirm", { name: agent.name, defaultNote: "" }),
      confirmLabel: t("delete"),
      destructive: true,
      onConfirm: async () => {
        const remaining = status.agents.filter((item) => item.id !== agentId);
        const updates: AgentUpdate[] = remaining
          .map(({ id, harnessId, name, role, description, instructions, avatar, model, reasoningEffort, capabilities, permission }) => ({ id, harnessId, name, role, description, instructions, avatar, model, reasoningEffort, capabilities, permission }));
        if (editingAgentId === agentId) {
          setAgentDialogHarnessId(null);
          setEditingAgentId(null);
        }
        try {
          await saveAgents(updates, undefined, t("agentDeleted"));
          const nextWorkspaces = workspacesRef.current.map((workspace) => Array.isArray(workspace.memberAgentIds)
            ? { ...workspace, memberAgentIds: workspace.memberAgentIds.filter((id) => id !== agentId), updatedAt: Date.now() }
            : workspace);
          workspacesRef.current = nextWorkspaces;
          setWorkspaces(nextWorkspaces);
        } catch (error) {
          toast(error instanceof Error ? error.message : String(error));
        }
      }
    });
  }

  /** `null` opens settings for the two fixed local ACP connections. */
  function openHarnessSettings(id: HarnessId | null) {
    setHarnessSettingsId(id);
    setHarnessSettingsOpen(true);
  }

  function closeHarnessSettings() {
    localStorage.setItem(CONNECTION_SETUP_SEEN_KEY, "1");
    setHarnessSettingsOpen(false);
  }

  /** Adds a tab and brings it to the front. */
  function addInspectorTab(kind: InspectorTabKind, patch: Partial<InspectorTabState> = {}) {
    const tab: InspectorTabState = { id: newInspectorTabId(kind), kind, ...patch };
    setInspectorTabs((current) => [...current, tab]);
    setActiveInspectorTab(tab.id);
    setInspectorOpen(true);
    return tab;
  }

  function openStartTab() {
    addInspectorTab("start");
  }

  function openAgentsTab() {
    const existing = inspectorTabs.find((tab) => tab.kind === "agents");
    if (existing) {
      setActiveInspectorTab(existing.id);
      setInspectorOpen(true);
      return;
    }
    addInspectorTab("agents");
  }

  function openBrowserTab() {
    const blank = inspectorTabs.find((tab) => tab.kind === "browser" && !tab.url && !tab.login);
    if (blank) {
      setActiveInspectorTab(blank.id);
      setInspectorOpen(true);
      return;
    }
    addInspectorTab("browser", { url: "" });
  }

  function openFilesTab() {
    const existing = inspectorTabs.find((tab) => tab.kind === "files");
    let tabId: string;
    if (existing) {
      tabId = existing.id;
      setActiveInspectorTab(existing.id);
      setInspectorOpen(true);
    } else {
      tabId = addInspectorTab("files").id;
    }
    setInspectorWidth((width) => Math.max(width, Math.min(920, Math.round(window.innerWidth * 0.52))));
    return tabId;
  }

  function openWorkspaceReference(path: string) {
    const normalizedTarget = slashPath(path);
    const absolute = isAbsoluteFilePath(path);
    const targets = localFilePathVariants(normalizedTarget);
    const orderedWorkspaces = activeWorkspace
      ? [activeWorkspace, ...workspaces.filter((workspace) => workspace.id !== activeWorkspace.id)]
      : workspaces;
    let match: { workspaceId: string; folderIndex: number; relativePath: string } | undefined;
    if (absolute) {
      for (const workspace of orderedWorkspaces) {
        let workspaceMatch: { workspaceId: string; folderIndex: number; relativePath: string } | undefined;
        let matchedRootLength = -1;
        for (let folderIndex = 0; folderIndex < workspace.folders.length; folderIndex += 1) {
          const folder = slashPath(workspace.folders[folderIndex]);
          if (!folder) continue;
          for (const rootVariant of localFilePathVariants(folder)) {
            const root = /^[a-zA-Z]:$/.test(rootVariant) ? `${rootVariant}/` : rootVariant;
            const rootPrefix = root.endsWith("/") ? root : `${root}/`;
            for (const targetPath of targets) {
              const rootIsWindows = /^(?:[a-zA-Z]:\/|\/\/)/.test(root);
              const targetIsWindows = /^(?:[a-zA-Z]:\/|\/\/)/.test(targetPath);
              if (rootIsWindows !== targetIsWindows) continue;
              const comparableRoot = rootIsWindows ? root.toLowerCase() : root;
              const comparablePrefix = rootIsWindows ? rootPrefix.toLowerCase() : rootPrefix;
              const comparableTarget = rootIsWindows ? targetPath.toLowerCase() : targetPath;
              if (!comparableTarget.startsWith(comparablePrefix)) continue;
              const relativePath = targetPath.slice(rootPrefix.length);
              if (!relativePath || comparableRoot.length <= matchedRootLength) continue;
              workspaceMatch = { workspaceId: workspace.id, folderIndex, relativePath };
              matchedRootLength = comparableRoot.length;
            }
          }
        }
        if (workspaceMatch) { match = workspaceMatch; break; }
      }
    } else if (activeWorkspace?.folders.length) {
      match = { workspaceId: activeWorkspace.id, folderIndex: 0, relativePath: normalizedTarget.replace(/^\.\//, "") };
    }
    if (!match) {
      toast(t("workbenchFileReferenceOutsideWorkspace"));
      return;
    }
    const tabId = openFilesTab();
    setFileOpenRequest({ ...match, tabId, requestId: crypto.randomUUID() });
  }

  /** Opens (or reuses) a browser tab for a sign-in page. */
  function openLoginBrowser(url: string, kind: "codex" | "deepseek", harnessId: HarnessId, code?: string) {
    const owner = inspectorTabs.find((tab) => tab.login?.kind === kind && tab.login.harnessId === harnessId);
    const target = owner ?? inspectorTabs.find((tab) => tab.kind === "browser" && !tab.login && !tab.url);
    if (target) {
      setInspectorTabs((current) => current.map((tab) => tab.id === target.id
        ? { ...tab, kind: "browser", url, code, login: { kind, harnessId } }
        : tab));
      setActiveInspectorTab(target.id);
    } else {
      const id = newInspectorTabId("browser");
      setInspectorTabs((current) => [...current, { id, kind: "browser", url, code, login: { kind, harnessId } }]);
      setActiveInspectorTab(id);
    }
    setHarnessSettingsOpen(false);
    setRecruitMembersOpen(false);
    setInspectorOpen(true);
  }

  async function closeInspectorTab(id: string) {
    const tab = inspectorTabs.find((candidate) => candidate.id === id);
    const remaining = inspectorTabs.filter((candidate) => candidate.id !== id);
    const next = remaining.length ? remaining : [{ id: newInspectorTabId("start"), kind: "start" as const }];
    setInspectorTabs(next);
    if (activeInspectorTab === id) setActiveInspectorTab(next[next.length - 1].id);
    if (!tab?.login) return;
    try {
      if (tab.login.kind === "codex") await window.microlink.cancelCodexLogin(tab.login.harnessId);
      else await window.microlink.cancelDeepSeekLogin(tab.login.harnessId);
    } catch { /* already finished */ }
  }

  function toggleInspector() {
    if (!inspectorOpen && pendingAttentionTotal) {
      const agentsTab = inspectorTabs.find((tab) => tab.kind === "agents");
      if (agentsTab) setActiveInspectorTab(agentsTab.id);
    }
    setInspectorOpen((open) => !open);
  }

  function openAgentCreator(harnessId: HarnessId) {
    agentCreationWorkspaceRef.current = null;
    setEditingAgentId(null);
    setAgentDialogHarnessId(harnessId);
  }

  function openWorkspaceAgentCreator(harnessId: HarnessId) {
    agentCreationWorkspaceRef.current = activeWorkspace?.id ?? null;
    setEditingAgentId(null);
    setAgentDialogHarnessId(harnessId);
  }

  function openAgentEditor(agentId: AgentId) {
    const agent = status?.agents.find((item) => item.id === agentId);
    if (!agent) return;
    setEditingAgentId(agent.id);
    setAgentDialogHarnessId(agent.harnessId);
  }

  function saveProfile(profile: UserProfile) {
    setUserProfile(profile);
    toast(t("profileSaved"));
  }

  async function answerPermission(approvalId: string, optionId: string) {
    try {
      await window.microlink.respondPermission(approvalId, optionId);
      setPermissions((current) => current.filter((item) => item.approvalId !== approvalId));
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error));
    }
  }

  async function answerQuestion(questionId: string, action: "accept" | "cancel", answer?: string) {
    const request = questions.find((item) => item.questionId === questionId);
    setQuestions((current) => current.filter((item) => item.questionId !== questionId));
    try {
      await window.microlink.answerQuestion(questionId, action, answer);
      if (!request) return;
      if (action === "accept" && answer) {
        appendMessage(request.roomId, {
          id: crypto.randomUUID(),
          kind: "system",
          agentId: request.agentId,
          text: t("formAnswerSubmitted", { summary: answer }),
          createdAt: Date.now(),
          state: "complete"
        });
      } else {
        toast(t("formAnswerCancelled"));
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error));
    }
  }

  if (!activeConversation) return null;
  const readyAgents = status?.agents.filter((agent) => agent.configured).length ?? 0;
  const activeQuestions = questions.filter((item) => item.roomId === activeConversation.id);

  return (
    <div data-theme={theme} className={`app-shell ${sidebarOpen ? "sidebar-open" : "sidebar-closed"} ${inspectorOpen ? "inspector-open" : "inspector-closed"}`} style={{ "--sidebar-width": `${sidebarWidthLive.current ?? sidebarWidth}px`, "--inspector-width": `${inspectorWidthLive.current ?? inspectorWidth}px` } as CSSProperties}>
      <StartupSplash ready={dataHydrated} />
      <AppSidebar workspaces={workspaces} conversations={conversations} activeId={activeConversation.id} activeWorkspaceId={activeWorkspace?.id ?? activeWorkspaceIdRef.current} connectedAgents={readyAgents} profile={displayProfile} isOpen={sidebarOpen} onNew={(workspaceId) => workspaceId ? createConversationInWorkspace(workspaceId) : createNewConversation()} onSelect={selectConversation} onDeleteConversation={(id) => void deleteConversation(id)} onRenameConversation={renameConversation} onSelectWorkspace={selectWorkspace} onRemoveWorkspace={(id) => void removeWorkspace(id)} onAddFolders={(id) => void addWorkspaceFolders(id)} onEditWorkspace={editWorkspace} onCreateWorkspace={() => { setEditingWorkspaceId(null); setWorkspaceDialogOpen(true); }} onEditProfile={() => setProfileOpen(true)} onRecruitMembers={() => setRecruitMembersOpen(true)} />
      <PanelResizer side="left" variable="--sidebar-width" value={sidebarWidth} liveRef={sidebarWidthLive} disabled={!sidebarOpen} onResize={setSidebarWidth} availableWidth={() => window.innerWidth - (inspectorOpen && window.innerWidth > 980 ? inspectorWidth + 6 : 0) - 6 - Math.max(360, Math.round(window.innerWidth * 0.2))} />

      <main className="conversation-main">
        <div className="window-controls-row">
          <button className="window-sidebar-toggle" onClick={() => setSidebarOpen((open) => !open)} aria-label={sidebarOpen ? t("hideSidebar") : t("showSidebar")}>{sidebarOpen ? <PanelLeftClose size={15} /> : <PanelLeftOpen size={15} />}</button>
          {runtimeError && <span className="runtime-alert"><AlertCircle size={13} />{runtimeError}</span>}
        </div>
        <ChatHeader conversation={activeConversation} workspaceName={activeWorkspace?.name ?? t("workspaces")} theme={theme} onToggleTheme={() => setTheme((current) => current === "dark" ? "light" : "dark")} inspectorOpen={inspectorOpen} pendingPermissions={pendingAttentionTotal} onToggleInspector={toggleInspector} />
        <div className={`chat-stage${activeConversation.messages.length === 0 ? " is-empty" : ""}${firstSendAnimationRoomId === activeConversation.id ? " is-first-send" : ""}`}>
          <MessageList
            conversation={activeConversation}
            agents={status?.agents ?? []}
            userProfile={displayProfile}
            onToast={toast}
            onOpenWorkspaceFile={openWorkspaceReference}
            trailing={activeQuestions.length
              ? <AskUserQuestionCard questions={activeQuestions} agents={status?.agents ?? []} onAnswer={(...args) => void answerQuestion(...args)} />
              : null}
            trailingKey={activeQuestions[0]?.questionId}
          />
          <Composer roomId={activeConversation.id} workspaceName={activeWorkspace?.name ?? t("workspaces")} workspaceFolders={activeWorkspace?.folders ?? []} selectedAgents={activeConversation.agentIds} availableAgents={status?.agents.filter((agent) => agent.configured && (!activeWorkspace?.memberAgentIds || activeWorkspace.memberAgentIds.includes(agent.id))) ?? []} busyAgents={busyAgents} onSend={(value, files, targets) => void sendMessage(value, files, targets)} onCancel={() => void stopConversation(activeConversation.id)} onToast={toast} onSlashCommand={executeSlashCommand} onEditAgent={openAgentEditor} onOpenHarnessSettings={openHarnessSettings} onStartCommunication={startCommunicationFromSlash} onSetAgentPermission={setAgentPermission} />
        </div>
      </main>

      <PanelResizer side="right" variable="--inspector-width" value={inspectorWidth} liveRef={inspectorWidthLive} disabled={!inspectorOpen} onResize={setInspectorWidth} availableWidth={() => window.innerWidth - (sidebarOpen && window.innerWidth > 760 ? sidebarWidth + 6 : 0) - 6 - Math.max(360, Math.round(window.innerWidth * 0.2))} />
      {inspectorOpen && <div className="inspector-panel">
        <InspectorTabs
          active={activeInspectorTab}
          onSelect={setActiveInspectorTab}
          onNewTab={openStartTab}
          badges={agentsTabId ? { [agentsTabId]: pendingAttentionTotal } : {}}
          tabs={inspectorTabs.map((tab) => ({
            id: tab.id,
            kind: tab.kind,
            label: tab.kind === "start" ? t("startTab") : tab.kind === "agents" ? t("agentsTab") : tab.kind === "files" ? t("fileWorkbench") : t("browserTab"),
            onClose: () => void closeInspectorTab(tab.id)
          }))}
        />
        <div className="inspector-panel-body">
          {inspectorTabs.map((tab) => <div className="inspector-pane" key={tab.id} hidden={activeInspectorTab !== tab.id}>
            {tab.kind === "start"
              ? <InspectorStart onOpenAgents={openAgentsTab} onOpenBrowser={openBrowserTab} onOpenFiles={openFilesTab} />
              : tab.kind === "agents"
                ? <AgentRail status={status} roomId={activeConversation.id} selected={activeConversation.agentIds} workspace={activeWorkspace} onToggleAgent={toggleAgent} onStopAgent={(id) => void stopAgent(id)} onAddAgent={openWorkspaceAgentCreator} onEditAgent={openAgentEditor} onDeleteAgent={(id) => void deleteAgentInstance(id)} onOpenHarnessSettings={openHarnessSettings} pendingCounts={attentionCounts} onOpenPending={(agentId) => {
                  const question = questions.find((item) => item.agentId === agentId);
                  if (question) { selectConversation(question.roomId); return; }
                  setPermissionInboxAgentId(agentId);
                }} />
                : tab.kind === "browser" ? <BrowserPanel
                  url={tab.url ?? ""}
                  code={tab.code}
                  onNavigate={(url) => setInspectorTabs((current) => current.map((candidate) => candidate.id === tab.id ? { ...candidate, url } : candidate))}
                /> : <FileWorkbench workspaces={workspaces} activeWorkspace={activeWorkspace} openRequest={fileOpenRequest?.tabId === tab.id ? fileOpenRequest : null} />}
          </div>)}
        </div>
      </div>}

      <RecruitMembersDialog open={recruitMembersOpen} agents={status?.agents ?? []} harnesses={status?.harnesses ?? []} ready={Boolean(status)} onClose={() => setRecruitMembersOpen(false)} onCreate={openAgentCreator} onEdit={openAgentEditor} onDelete={(id) => void deleteAgentInstance(id)} onOpenHarnessSettings={(id) => { setRecruitMembersOpen(false); openHarnessSettings(id); }} />
      <AgentInstanceDialog open={agentDialogHarnessId !== null} harnessId={agentDialogHarnessId} mode={editingAgentId ? "edit" : "create"} agentToEdit={editingAgentId ? status?.agents.find((agent) => agent.id === editingAgentId) ?? null : null} baseAgent={agentDialogHarnessId ? status?.agents.find((agent) => agent.harnessId === agentDialogHarnessId) ?? status?.agentTemplates.find((agent) => agent.harnessId === agentDialogHarnessId) ?? null : null} existingCount={agentDialogHarnessId ? status?.agents.filter((agent) => agent.harnessId === agentDialogHarnessId).length ?? 0 : 0} workspaceFolders={activeWorkspace?.folders ?? []} onClose={() => { agentCreationWorkspaceRef.current = null; setAgentDialogHarnessId(null); setEditingAgentId(null); }} onConfirm={saveAgentInstance} />
      <SettingsDialog open={harnessSettingsOpen} harnessId={harnessSettingsId} status={status} onClose={closeHarnessSettings} onOpenBrowser={openLoginBrowser} onSave={async (updates, harnesses) => { await saveAgents(updates, undefined, t("settingsSaved"), harnesses); closeHarnessSettings(); }} />
      <UserProfileDialog open={profileOpen} profile={userProfile} onClose={() => setProfileOpen(false)} onSave={saveProfile} />
      <WorkspaceDialog open={workspaceDialogOpen} workspace={editingWorkspaceId ? workspaces.find((item) => item.id === editingWorkspaceId) ?? null : null} agents={status?.agents ?? []} harnesses={status?.harnesses ?? []} onClose={() => setWorkspaceDialogOpen(false)} onChooseFolders={chooseWorkspaceFolders} onCreate={createNewWorkspace} onSave={saveWorkspace} />
      <PermissionInbox open={permissionInboxAgentId !== null} requests={permissionInboxAgentId ? permissions.filter((request) => request.agentId === permissionInboxAgentId) : []} agents={status?.agents ?? []} onAnswer={answerPermission} onClose={() => setPermissionInboxAgentId(null)} />
      <ConfirmDialog request={confirmDialogRequest} onClose={() => setConfirmDialogRequest(null)} onConfirm={(request) => { setConfirmDialogRequest(null); void request.onConfirm(); }} />
      <Toast message={toastMessage} />
    </div>
  );
}

function isActivityInProgress(message: ChatMessage): boolean {
  return message.kind === "activity" && ["pending", "in_progress", "running", "started", "working"].includes(message.state || "");
}

function isActivityTerminal(message: ChatMessage): boolean {
  return message.kind === "activity" && ["completed", "complete", "done", "failed", "error", "cancelled", "canceled", "rejected"].includes(message.state || "");
}

function readMigratedPreference(key: string, legacyKey: string): string | null {
  const current = localStorage.getItem(key);
  if (current !== null) {
    localStorage.removeItem(legacyKey);
    return current;
  }
  const legacy = localStorage.getItem(legacyKey);
  if (legacy !== null) {
    localStorage.setItem(key, legacy);
    localStorage.removeItem(legacyKey);
  }
  return legacy;
}

function loadPanelWidth(key: string, legacyKey: string, fallback: number, min: number, max: number): number {
  const saved = Number(readMigratedPreference(key, legacyKey));
  return Number.isFinite(saved) && saved >= min && saved <= max ? saved : fallback;
}

function loadZoomLevel(): number {
  const saved = Number(readMigratedPreference("microlink.zoom-level", "tongpin.zoom-level"));
  return Number.isFinite(saved) ? Math.max(-4, Math.min(4, saved)) : 0;
}

function PanelResizer({ side, variable, value, liveRef, disabled, onResize, availableWidth }: {
  side: "left" | "right";
  variable: "--sidebar-width" | "--inspector-width";
  value: number;
  liveRef: { current: number | null };
  disabled: boolean;
  onResize: (next: number) => void;
  availableWidth: () => number;
}) {
  const { t } = useI18n();
  const dragStart = useRef<{ x: number; width: number } | null>(null);
  const frame = useRef<number | null>(null);
  const pendingWidth = useRef<number | null>(null);
  const shell = useRef<HTMLElement | null>(null);
  const windowListeners = useRef<{ move: (event: PointerEvent) => void; up: () => void; cancel: () => void } | null>(null);
  const min = side === "left" ? 200 : 240;
  const max = side === "left" ? 420 : Math.max(min, availableWidth());
  const clamp = (width: number) => Math.min(max, Math.max(min, Math.min(availableWidth(), width)));

  const stopWindowListeners = () => {
    const listeners = windowListeners.current;
    if (!listeners) return;
    windowListeners.current = null;
    window.removeEventListener("pointermove", listeners.move, true);
    window.removeEventListener("pointerup", listeners.up, true);
    window.removeEventListener("pointercancel", listeners.cancel, true);
    window.removeEventListener("blur", listeners.cancel);
  };

  useEffect(() => () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    stopWindowListeners();
    document.body.classList.remove("is-panel-resizing");
  }, []);

  // Paint at most once per frame: the width goes straight to the shell's CSS
  // variable, so dragging never re-renders the app tree.
  const paint = () => {
    frame.current = null;
    const next = pendingWidth.current;
    if (next === null || !shell.current) return;
    liveRef.current = next;
    shell.current.style.setProperty(variable, `${next}px`);
  };

  const finishDrag = (commit: boolean) => {
    if (frame.current !== null) { cancelAnimationFrame(frame.current); frame.current = null; }
    stopWindowListeners();
    const dragging = dragStart.current !== null;
    const next = pendingWidth.current;
    dragStart.current = null;
    pendingWidth.current = null;
    document.body.classList.remove("is-panel-resizing");
    if (!dragging) return;
    const element = shell.current;
    shell.current = null;
    if (commit && next !== null) {
      liveRef.current = null;
      onResize(next);
    } else {
      liveRef.current = null;
      element?.style.setProperty(variable, `${value}px`);
    }
  };

  return <div
    className={`panel-resizer ${side}-panel-resizer${disabled ? " is-disabled" : ""}`}
    role="separator"
    aria-label={side === "left" ? t("sidebarWidth") : t("traceWidth")}
    aria-orientation="vertical"
    aria-valuemin={min}
    aria-valuemax={Math.max(min, Math.min(max, availableWidth()))}
    aria-valuenow={value}
    tabIndex={disabled ? -1 : 0}
    onPointerDown={(event) => {
      if (disabled) return;
      event.preventDefault();
      dragStart.current = { x: event.clientX, width: value };
      pendingWidth.current = value;
      shell.current = event.currentTarget.closest(".app-shell") as HTMLElement | null;
      document.body.classList.add("is-panel-resizing");
      event.currentTarget.setPointerCapture(event.pointerId);
      // Pointer capture can be dropped (window blur, a release the element
      // never sees), so the drag is tracked on the window instead.
      const track = (event: PointerEvent) => {
        if (!dragStart.current || disabled) return;
        const direction = side === "left" ? 1 : -1;
        pendingWidth.current = clamp(dragStart.current.width + (event.clientX - dragStart.current.x) * direction);
        if (frame.current === null) frame.current = requestAnimationFrame(paint);
      };
      const up = () => finishDrag(true);
      const cancel = () => finishDrag(false);
      windowListeners.current = { move: track, up, cancel };
      window.addEventListener("pointermove", track, true);
      window.addEventListener("pointerup", up, true);
      window.addEventListener("pointercancel", cancel, true);
      window.addEventListener("blur", cancel);
    }}
    onPointerUp={() => finishDrag(true)}
    onPointerCancel={() => finishDrag(false)}
    onLostPointerCapture={() => finishDrag(true)}
    onKeyDown={(event) => {
      if (disabled || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
      event.preventDefault();
      const direction = event.key === "ArrowRight" ? 1 : -1;
      onResize(clamp(value + direction * (side === "left" ? 8 : -8)));
    }}
  />;
}

function formatTraceValue(value: unknown): string {
  if (typeof value === "string") return sanitizeTraceText(value);
  try { return JSON.stringify(sanitizeTraceValue(value), null, 2) ?? String(value); }
  catch { return String(value); }
}

function sanitizeTraceValue(value: unknown, key = "", seen = new WeakSet<object>(), depth = 0): unknown {
  if (typeof value === "string") return sanitizeTraceText(value, key);
  if (!value || typeof value !== "object") return value;
  if (depth >= 12) return "[工具数据层级过深，已省略]";
  if (seen.has(value)) return "[循环引用，已省略]";
  seen.add(value);
  if (Array.isArray(value)) {
    const items = value.slice(0, 80).map((item) => sanitizeTraceValue(item, "", seen, depth + 1));
    if (value.length > 80) items.push(`[其余 ${value.length - 80} 项已省略]`);
    return items;
  }
  const entries = Object.entries(value as Record<string, unknown>);
  const result: Record<string, unknown> = {};
  for (const [childKey, childValue] of entries.slice(0, 120)) result[childKey] = sanitizeTraceValue(childValue, childKey, seen, depth + 1);
  if (entries.length > 120) result._omittedFields = entries.length - 120;
  return result;
}

function sanitizeTraceText(value: string, key = ""): string {
  let safe = value.replace(
    /(data:image\/[a-z0-9.+-]+;base64,)[a-z0-9+/=\r\n]{256,}/gi,
    (_match, prefix: string) => `${prefix}[图片 Base64 已截断]`
  );
  safe = safe.replace(
    /("(?:result|b64_json|base64|image_base64|image_data)"\s*:\s*")([a-z0-9+/=_-]{512,})(")/gi,
    (_match, prefix: string, payload: string, suffix: string) => `${prefix}[Base64 已截断，原长 ${payload.length} 字符]${suffix}`
  );
  if (safe.length > 512 && /^(?:result|b64_json|base64|image_base64|image_data)$/i.test(key) && /^[a-z0-9+/=_-]{512}/i.test(safe)) {
    return `[Base64 内容已省略，原长 ${safe.length} 字符]`;
  }
  if (safe.length > 512 && /^[a-z0-9+/=_-]{512}/i.test(safe) && safe.length > 16_000) {
    return `[Base64 内容已省略，原长 ${safe.length} 字符]`;
  }
  if (safe.length > 16_000) return `${safe.slice(0, 16_000)}\n[工具文本过长，已省略 ${safe.length - 16_000} 个字符]`;
  return safe;
}

function hideSavedImagePaths(value: string, imagePaths: string[] = []): string {
  let hidden = value;
  for (const imagePath of imagePaths) {
    hidden = hidden.split(imagePath).join("[图片已附加]");
    const escapedPath = imagePath.replace(/\\/g, "\\\\");
    if (escapedPath !== imagePath) hidden = hidden.split(escapedPath).join("[图片已附加]");
  }
  return hidden.replace(/(["']?saved[_-]?path["']?\s*:\s*)(?:"(?:\\.|[^"\\])*"|'[^']*'|[^\s,}\]]+)/gi, '$1"[图片已附加]"');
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
      if (value.length <= 1_000_000) {
        try { inspect(JSON.parse(value)); } catch { /* Some harnesses wrap the saved path in plain text. */ }
      }
      const match = /["']?saved[_-]?path["']?\s*:\s*("(?:\\.|[^"\\])*"|[^\s,}\]]+)/i.exec(value);
      if (match) {
        let savedPath = match[1];
        if (savedPath.startsWith('"')) {
          try { savedPath = JSON.parse(savedPath) as string; } catch { savedPath = savedPath.slice(1, -1); }
        }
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
  return [...candidates].map((imagePath) => ({
    name: imagePath.split(/[\\/]/).filter(Boolean).at(-1) || "generated-image",
    mimeType: imagePath.match(/\.([^.]+)$/)?.[1]?.toLowerCase() === "jpg" ? "image/jpeg" : `image/${imagePath.match(/\.([^.]+)$/)?.[1]?.toLowerCase() ?? "png"}`,
    path: imagePath,
    kind: "image"
  }));
}

function toolCallDisplayName(update: Record<string, any>, previous: string | undefined, t: (key: string, values?: Record<string, string | number>) => string): string {
  const rawInput = update.rawInput && typeof update.rawInput === "object" ? update.rawInput as Record<string, unknown> : {};
  const nestedTool = update.tool && typeof update.tool === "object" ? update.tool as Record<string, unknown> : {};
  const nestedCall = update.toolCall && typeof update.toolCall === "object" ? update.toolCall as Record<string, unknown> : {};
  const metadata = update._meta && typeof update._meta === "object" ? update._meta as Record<string, unknown> : {};
  const candidates = [
    update.name,
    update.toolName,
    update.tool_name,
    nestedTool.name,
    nestedTool.toolName,
    nestedTool.tool_name,
    nestedCall.name,
    nestedCall.toolName,
    nestedCall.tool_name,
    metadata.toolName,
    metadata.tool_name,
    rawInput.toolName,
    rawInput.tool_name,
    rawInput.tool,
    update.title,
    rawInput.title,
    previous
  ];
  for (const value of candidates) {
    if (typeof value !== "string") continue;
    const clean = value.trim();
    if (!clean || /^(?:(?:agent\s*)?工具调用|tool(?:\s+call|_call)?|unknown tool|未知工具)$/i.test(clean)) continue;
    return compactToolOutput(clean, 100).replace(/\s+/g, " ");
  }
  const command = typeof rawInput.command === "string" ? rawInput.command : typeof rawInput.cmd === "string" ? rawInput.cmd : undefined;
  if (command?.trim()) return compactToolOutput(`${t("command")}: ${command.trim()}`, 100).replace(/\s+/g, " ");
  const action = typeof rawInput.action === "string" ? rawInput.action : undefined;
  if (action?.trim()) return compactToolOutput(action.trim(), 100).replace(/\s+/g, " ");
  const kind = typeof update.kind === "string" ? update.kind.trim() : "";
  if (kind && kind !== "other") {
    const kindLabels: Record<string, string> = {
      read: t("toolKindRead"), edit: t("toolKindEdit"), delete: t("toolKindDelete"), move: t("toolKindMove"),
      search: t("toolKindSearch"), execute: t("toolKindExecute"), fetch: t("toolKindFetch"), switch_mode: t("toolKindMode")
    };
    return t("toolKind", { kind: kindLabels[kind.toLowerCase()] ?? kind });
  }
  const callId = typeof update.toolCallId === "string" ? update.toolCallId.slice(0, 12) : t("unspecifiedTool");
  return t("unnamedTool", { id: callId });
}
