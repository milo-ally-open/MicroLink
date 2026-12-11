import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { AlertCircle, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import type { CoreEvent } from "@shared/contracts/events";
import type { AgentId, AgentUpdate, RuntimeStatus } from "@shared/contracts/agent";
import type { HarnessConfiguration, HarnessId } from "@shared/contracts/harness";
import type { AppLanguage } from "@shared/contracts/application";
import type { WorkspaceFolderAssociation } from "@shared/contracts/workspace";
import type { AttachmentReference } from "@shared/contracts/acp";
import type { PluginCatalogSnapshot, PluginIcon } from "@shared/contracts/plugins";
import { AgentRail } from "./components/AgentRail";
import { FileWorkbench } from "./components/workspace/FileWorkbench";
import { InspectorTabs } from "./components/InspectorTabs";
import { InspectorStart } from "./components/InspectorStart";
import { PluginPanel } from "./components/PluginPanel";
import { pluginUiRuntime } from "./plugins/runtime/PluginUiRuntime";
import { AgentInstanceDialog } from "./components/AgentInstanceDialog";
import { AppSidebar } from "./components/AppSidebar";
import { ChatHeader } from "./components/ChatHeader";
import { Composer, type SlashCommandName, type SlashCommandResult } from "./components/Composer";
import { ConfirmDialog, type ConfirmDialogRequest } from "./components/ConfirmDialog";
import { MessageList } from "./components/MessageList";
import { PermissionInbox } from "./components/PermissionInbox";
import { AskUserQuestionCard } from "./components/AskUserQuestionCard";
import { StartupSplash } from "./components/StartupSplash";
import { Toast } from "./components/Toast";
import { SettingsWorkbench } from "./components/SettingsWorkbench";
import { WorkspaceDialog } from "./components/WorkspaceDialog";
import { I18nProvider, useI18n } from "./i18n";
import { activePluginMcpGroups } from "./mcpToolCount";
import { useApplicationData } from "./hooks/useApplicationData";
import { useWorkspaceTodoRevisions } from "./hooks/useWorkspaceTodoRevisions";
import { createRuntimeEventHandler, isActivityInProgress } from "./runtimeEventHandler";
import {
  agentName, createConversation, createSharedContext, createWorkspace, DEFAULT_WORKSPACE_ID, uniqueWorkspaceFolders, workspaceNameFromPath
} from "./model";
import type { ChatMessage, Conversation, PlanItem, ProjectWorkspace, UserProfile } from "./model";
import { captureWorkspaceSnapshot, compareWorkspaceSnapshots, type WorkspaceSnapshot } from "./workspaceTurnDiff";
import type { TurnChangedFile } from "./workspaceTurnDiff";

const EMPTY_PLANS: Record<AgentId, PlanItem[]> = {};
/** Set once the user configured a Harness or explicitly chose to do it later. */
const CONNECTION_SETUP_SEEN_KEY = "vibestudio.harness-setup-seen";

type InspectorTabKind = "start" | "agents" | "files" | "plugin";
interface InspectorTabState {
  id: string;
  kind: InspectorTabKind;
  url?: string;
  code?: string;
  login?: { kind: "codex" | "deepseek"; harnessId: HarnessId };
  pluginId?: string;
  panelId?: string;
  icon?: PluginIcon;
}

interface WorkspaceFileOpenRequest {
  requestId: string;
  tabId: string;
  workspaceId: string;
  folderIndex: number;
  relativePath: string;
}

interface ExternalFileOpenRequest {
  requestId: string;
  tabId: string;
  path: string;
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
  const [language, setLanguageState] = useState<AppLanguage>("zh-CN");
  const setLanguage = useCallback((next: AppLanguage) => {
    setLanguageState(next);
    if (window.vibestudio) void window.core.updateAppData({ type: "set-language", language: next }).catch((error) => console.error("Could not save language preference:", error));
  }, []);
  return <I18nProvider language={language} setLanguage={setLanguage}><AppContent language={language} /></I18nProvider>;
}

function AppContent({ language }: { language: AppLanguage }) {
  const { t, setLanguage } = useI18n();
  const [status, setStatus] = useState<RuntimeStatus | null>(null);
  const [pluginCatalog, setPluginCatalog] = useState<PluginCatalogSnapshot>({ revision: 0, plugins: [] });
  const statusRef = useRef<RuntimeStatus | null>(null);
  const runtimeEventHandlerRef = useRef<(event: CoreEvent) => void>(() => undefined);
  const workspaceTurnSnapshots = useRef(new Map<string, { workspaceId: string; snapshot: WorkspaceSnapshot }>());
  const agentCreationWorkspaceRef = useRef<string | null>(null);
  const [plans, setPlans] = useState<Record<AgentId, PlanItem[]>>(EMPTY_PLANS);
  const [agentDialogHarnessId, setAgentDialogHarnessId] = useState<HarnessId | null>(null);
  const [editingAgentId, setEditingAgentId] = useState<AgentId | null>(null);
  const [harnessSettingsId, setHarnessSettingsId] = useState<HarnessId | null>(null);
  const [inspectorTabs, setInspectorTabs] = useState<InspectorTabState[]>(() => [{ id: "start-home", kind: "start" }]);
  const [activeInspectorTab, setActiveInspectorTab] = useState<string>("start-home");
  const [fileOpenRequest, setFileOpenRequest] = useState<WorkspaceFileOpenRequest | null>(null);
  const [externalFileOpenRequest, setExternalFileOpenRequest] = useState<ExternalFileOpenRequest | null>(null);
  const [fileChangesRequest, setFileChangesRequest] = useState<{ requestId: string; workspaceId: string; files: TurnChangedFile[]; selectedKey?: string } | null>(null);
  const [composerWorkspaceFileRequest, setComposerWorkspaceFileRequest] = useState<{ id: string; workspaceId: string; folderIndex: number; relativePath: string } | null>(null);
  const [composerPathRequest, setComposerPathRequest] = useState<{ id: string; text: string } | null>(null);
  const connectionSetupEvaluated = useRef(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [settingsInitialSection, setSettingsInitialSection] = useState<"profile" | "agents">("profile");
  const [firstSendAnimationRoomId, setFirstSendAnimationRoomId] = useState<string | null>(null);
  const [workspaceDialogOpen, setWorkspaceDialogOpen] = useState(false);
  const [editingWorkspaceId, setEditingWorkspaceId] = useState<string | null>(null);
  const [confirmDialogRequest, setConfirmDialogRequest] = useState<ConfirmDialogRequest | null>(null);
  const [pluginComposerDraft, setPluginComposerDraft] = useState<{ id: string; text: string; agentId: AgentId; skill?: import("@shared/contracts/skills").AgentSkillDescriptor } | null>(null);
  const [theme, setTheme] = useState<"light" | "dark">(() => readMigratedPreference("vibestudio.theme", "tongpin.theme") === "dark" ? "dark" : "light");
  const [terminalHeight, setTerminalHeight] = useState(() => {
    const stored = Number(localStorage.getItem("vibestudio.terminal-height"));
    return Number.isFinite(stored) && stored >= 180 ? Math.min(900, stored) : 280;
  });
  const [zoomLevel, setZoomLevel] = useState(loadZoomLevel);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sidebarWidth, setSidebarWidth] = useState(() => loadPanelWidth("vibestudio.sidebar-width", "tongpin.sidebar-width", 248, 200, 420));
  const [inspectorWidth, setInspectorWidth] = useState(() => loadPanelWidth("vibestudio.inspector-width", "tongpin.inspector-width", 286, 240, 1200));
  // While a divider is dragged the width lives here and in the shell's CSS
  // variable, so pointer moves never re-render the whole app.
  const sidebarWidthLive = useRef<number | null>(null);
  const inspectorWidthLive = useRef<number | null>(null);
  const [toastMessage, setToastMessage] = useState("");
  const [permissions, setPermissions] = useState<Extract<CoreEvent, { type: "permission_request" }>[]>([]);
  const [questions, setQuestions] = useState<Extract<CoreEvent, { type: "question_request" }>[]>([]);
  const [permissionInboxAgentId, setPermissionInboxAgentId] = useState<AgentId | null>(null);
  const [runtimeError, setRuntimeError] = useState("");
  const {
    workspaces, setWorkspaces, workspacesRef, conversations, setConversations,
    activeId, setActiveId, activeWorkspaceIdRef, userProfile, setUserProfile,
    dataHydrated, waitForPendingWrites
  } = useApplicationData({ language, setLanguage, translate: t, statusRef, setRuntimeError });
  useEffect(() => window.vibestudio.onAppDataFlushRequested((requestId) => {
    void waitForPendingWrites().finally(() => window.vibestudio.completeAppDataFlush(requestId));
  }), [waitForPendingWrites]);
  const { revisions: workspaceTodoRevisions, markWorkspaceTodoChanged } = useWorkspaceTodoRevisions();

  useEffect(() => { void pluginUiRuntime.sync(pluginCatalog); }, [pluginCatalog]);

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
  const runningConversationIds = useMemo(() => new Set(
    status?.agents.flatMap((agent) => status.live[agent.id]?.sessions.filter((session) => session.status === "busy").map((session) => session.roomId) ?? []) ?? []
  ), [status]);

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

  function settleThinkingMessages(roomId: string, agentId: AgentId) {
    let settlingIds: string[] = [];
    updateConversation(roomId, (room) => {
      const messages = room.messages.map((message) => {
        if (message.kind !== "thinking" || message.agentId !== agentId || message.state !== "working") return message;
        settlingIds.push(message.id);
        return { ...message, state: "settling" };
      });
      return settlingIds.length ? { ...room, messages, updatedAt: Date.now() } : room;
    });
    if (settlingIds.length) {
      const removeIds = new Set(settlingIds);
      window.setTimeout(() => updateConversation(roomId, (room) => {
        const messages = room.messages.filter((message) => !removeIds.has(message.id));
        return messages.length === room.messages.length ? room : { ...room, messages, updatedAt: Date.now() };
      }), 240);
    }
  }

  function finishWorkspaceTurn(roomId: string, agentId: AgentId) {
    const key = `${roomId}\0${agentId}`;
    const baseline = workspaceTurnSnapshots.current.get(key);
    if (!baseline) return;
    workspaceTurnSnapshots.current.delete(key);
    const baselineWorkspace = workspaces.find((workspace) => workspace.id === baseline.workspaceId);
    void captureWorkspaceSnapshot(baseline.workspaceId, baselineWorkspace?.folderAssociations?.length ?? baselineWorkspace?.folders.length ?? 0)
      .then((snapshot) => {
        const changes = compareWorkspaceSnapshots(baseline.snapshot, snapshot);
        if (!changes.length) return;
        appendMessage(roomId, {
          id: `turn-changes:${roomId}:${agentId}:${Date.now()}`,
          kind: "turn_changes",
          agentId,
          text: "",
          createdAt: Date.now(),
          turnWorkspaceId: baseline.workspaceId,
          turnChanges: changes
        });
      })
      .catch((error: unknown) => console.warn("Could not collect Agent turn file changes.", error));
  }

  // Keep the IPC subscription stable while refreshing its state adapter after
  // each render so events always use the current language and workspace.
  const runtimeEventHandler = createRuntimeEventHandler({
    agents: () => status?.agents,
    status: setStatus,
    conversations: setConversations,
    updateConversation,
    appendMessage,
    settleAgentActivityMessages,
    plans: setPlans,
    permissions: setPermissions,
    questions: setQuestions,
    workspaceTodoChanged: markWorkspaceTodoChanged,
    toast,
    t,
    finishWorkspaceTurn
  });
  runtimeEventHandlerRef.current = (event) => {
    if (event.type === "plugin_catalog_changed") setPluginCatalog(event.catalog);
    if (event.type === "plugin_browser_open_request") {
      openVibeStudioBrowser(event.pluginId, event.url);
      return;
    }
    runtimeEventHandler(event);
  };

  useEffect(() => {
    localStorage.setItem("vibestudio.theme", theme);
    window.vibestudio?.setTheme(theme);
  }, [theme]);

  useEffect(() => {
    const stopSound = window.vibestudio?.onNotificationSound((source) => {
      const audio = new Audio(source);
      audio.volume = 0.8;
      void audio.play().catch((error: unknown) => console.warn("Could not play the notification sound:", error));
    });
    const stopOpen = window.vibestudio?.onNotificationOpen((roomId) => selectConversation(roomId));
    return () => { stopSound?.(); stopOpen?.(); };
  }, []);

  useEffect(() => {
    localStorage.setItem("vibestudio.zoom-level", String(zoomLevel));
    window.vibestudio?.setZoomLevel(zoomLevel);
  }, [zoomLevel]);

  useEffect(() => { localStorage.setItem("vibestudio.sidebar-width", String(sidebarWidth)); }, [sidebarWidth]);
  useEffect(() => { localStorage.setItem("vibestudio.inspector-width", String(inspectorWidth)); }, [inspectorWidth]);
  useEffect(() => { localStorage.setItem("vibestudio.terminal-height", String(terminalHeight)); }, [terminalHeight]);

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
    // Application data is initialized or imported into Core by useApplicationData.
    // Connect only after that one-time hydration so the initial Core snapshot is
    // complete and cannot race the legacy-data migration.
    if (!dataHydrated) return;
    if (!window.vibestudio) {
      setRuntimeError(t("electronRequired"));
      return;
    }
    window.core.connectCore((envelope) => runtimeEventHandlerRef.current(envelope.event)).then((snapshot) => {
      if (disposed) return;
      const value = snapshot.runtime;
      setPluginCatalog(snapshot.pluginCatalog ?? { revision: 0, plugins: [] });
      statusRef.current = value;
      setStatus(value);
      for (const pending of snapshot.pendingPermissions) runtimeEventHandlerRef.current(pending);
      for (const pending of snapshot.pendingQuestions) runtimeEventHandlerRef.current(pending);
      const known = workspacesRef.current;
      setConversations((current) => current.map((room) => {
        if (room.messages.length > 0 || room.agentIds.length > 0) return room;
        const workspace = known.find((item) => item.id === room.workspaceId) ?? known[0];
        return { ...room, agentIds: value.agents.filter((agent) => agent.configured && (!workspace?.memberAgentIds || workspace.memberAgentIds.includes(agent.id))).map((agent) => agent.id) };
      }));
      if (!known.length) {
        const seeded = createWorkspace(workspaceNameFromPath(value.workspace), [value.workspace], DEFAULT_WORKSPACE_ID, "", value.agents.map((agent) => agent.id));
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
    return () => {
      disposed = true;
      void window.core.disconnectCore();
    };
    // Event handling uses the current React setters and is registered once per window lifetime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataHydrated]);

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
      setSettingsInitialSection("agents");
      setProfileOpen(true);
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
      if (event.key === "Escape") {
        // Approvals are non-blocking now; Escape must not reject a request while
        // the user is typing or closing an unrelated dialog.
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function appendMessage(roomId: string, message: ChatMessage) {
    updateConversation(roomId, (room) => ({ ...room, messages: [...room.messages, message], updatedAt: Date.now() }));
  }

  function createNewConversation() {
    createConversationInWorkspace(activeWorkspaceIdRef.current || workspacesRef.current[0]?.id || DEFAULT_WORKSPACE_ID);
  }

  async function askAgentToCreatePlugin(agentId: AgentId) {
    const workspaceId = activeWorkspaceIdRef.current || workspacesRef.current[0]?.id || DEFAULT_WORKSPACE_ID;
    const workspace = workspacesRef.current.find((item) => item.id === workspaceId);
    const agent = status?.agents.find((item) => item.id === agentId && item.configured && (!workspace?.memberAgentIds || workspace.memberAgentIds.includes(item.id)));
    if (!agent) { toast(t("settingsPluginAgentUnavailable")); return; }
    if (!workspace?.folders.length) { toast(t("settingsPluginWorkspaceRequired")); return; }
    createConversationInWorkspace(workspaceId);
    const draft: { id: string; text: string; agentId: AgentId; skill?: import("@shared/contracts/skills").AgentSkillDescriptor } = {
      id: crypto.randomUUID(),
      agentId,
      text: t("settingsPluginCreatePrompt")
    };
    try { draft.skill = (await window.core.listAgentSkills(workspaceId, [agentId])).find((skill) => skill.name.toLowerCase() === "vibestudio plugin"); }
    catch { /* The composer still opens with the plugin brief if Skill discovery is unavailable. */ }
    setPluginComposerDraft(draft);
  }

  function requestPluginRemoval(pluginId: string) {
    const plugin = pluginCatalog.plugins.find((item) => item.id === pluginId);
    if (!plugin) return;
    setConfirmDialogRequest({
      title: t("settingsPluginDelete"),
      message: t("settingsPluginDeleteConfirm", { name: plugin.name }),
      confirmLabel: t("delete"),
      destructive: true,
      onConfirm: async () => {
        try { setPluginCatalog(await window.core.removePlugin(pluginId)); }
        catch (error) { toast(error instanceof Error ? error.message : String(error)); }
      }
    });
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
          await window.core.deleteConversation(id);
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

  function createNewWorkspace(name: string, description: string, folders: string[], memberAgentIds: AgentId[], folderAssociations: WorkspaceFolderAssociation[]) {
    const workspace = createWorkspace(name, folders, crypto.randomUUID(), description, memberAgentIds, folderAssociations);
    const next = [...workspacesRef.current, workspace];
    setWorkspaces(next);
    createConversationInWorkspace(workspace.id);
  }

  function editWorkspace(workspaceId: string) {
    setEditingWorkspaceId(workspaceId);
    setWorkspaceDialogOpen(true);
  }

  async function saveWorkspace(workspaceId: string, name: string, description: string, folders: string[], memberAgentIds: AgentId[], folderAssociations: WorkspaceFolderAssociation[]) {
    const knownAgentIds = new Set(status?.agents.map((agent) => agent.id) ?? []);
    const members = [...new Set(memberAgentIds)].filter((id) => knownAgentIds.has(id));
    const next = workspacesRef.current.map((workspace) => workspace.id === workspaceId
      ? { ...workspace, name, description, folders: uniqueWorkspaceFolders(folders), folderAssociations, memberAgentIds: members, updatedAt: Date.now() }
      : workspace);
    const availableMembers = members.filter((id) => status?.agents.some((agent) => agent.id === id && agent.configured));
    const nextConversations = conversations.map((room) => {
      if (room.workspaceId !== workspaceId) return room;
      return { ...room, agentIds: availableMembers, updatedAt: Date.now() };
    });
    setWorkspaces(next);
    setConversations(nextConversations);
    toast(t("workspaceSaved"));
  }

  async function addWorkspaceFolders(workspaceId: string) {
    try {
      const selected = await window.vibestudio.chooseWorkspaceFolders();
      if (!selected?.length) return;
      const next = workspacesRef.current.map((workspace) => workspace.id !== workspaceId ? workspace : {
        ...workspace,
        folders: uniqueWorkspaceFolders([...workspace.folders, ...selected]),
        folderAssociations: [...(workspace.folderAssociations ?? workspace.folders.map((folder, index) => ({ id: `local-${index}`, kind: "local" as const, path: folder }))), ...selected.filter((folder) => !workspace.folders.includes(folder)).map((folder) => ({ id: crypto.randomUUID(), kind: "local" as const, path: folder }))],
        updatedAt: Date.now()
      });
      setWorkspaces(next);
      toast(t("foldersAdded", { count: selected.length }));
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error));
    }
  }

  async function chooseWorkspaceFolders() {
    try { return await window.vibestudio.chooseWorkspaceFolders(); }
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
      await window.core.cancelAgent(activeConversation.id, id);
      toast(t("stopRequested", { name: agentName(id, status?.agents) }));
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error));
    }
  }

  async function sendMessage(text: string, attachments: Array<AttachmentReference & { previewUrl?: string }>, targets?: AgentId[], skillSelections?: import("@shared/contracts/skills").AgentSkillSelections) {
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
    const workspaceAgentIds = status?.agents
      .filter((agent) => agent.configured && (!activeWorkspace.memberAgentIds || activeWorkspace.memberAgentIds.includes(agent.id)))
      .map((agent) => agent.id) ?? recipients;
    const context = createSharedContext(activeConversation, agentText, displayProfile.name, status?.agents ?? [], language);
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
    const thinkingMessages: ChatMessage[] = recipients.map((agentId) => ({ id: `thinking:${activeConversation.id}:${agentId}:${crypto.randomUUID()}`, kind: "thinking", agentId, text: "", createdAt: Date.now(), state: "working" }));
    updateConversation(activeConversation.id, (room) => ({
      ...room,
      title: room.messages.length === 0 && text && !room.titleManuallySet ? text.replace(/\s+/g, " ").slice(0, 32) : room.title,
      messages: [...room.messages, userMessage, ...thinkingMessages],
      updatedAt: Date.now()
    }));
    setRuntimeError("");
    try {
      const baseline = await captureWorkspaceSnapshot(activeWorkspace.id, activeWorkspace.folderAssociations?.length ?? activeWorkspace.folders.length);
      for (const agentId of recipients) workspaceTurnSnapshots.current.set(`${activeConversation.id}\0${agentId}`, { workspaceId: activeWorkspace.id, snapshot: baseline });
      await window.core.prompt({ roomId: activeConversation.id, workspaceId: activeWorkspace.id, workspaceName: activeWorkspace.name, workspaceAgentIds, agentIds: recipients, text: context, userName: displayProfile.name, language, workspaceFolders: activeWorkspace.folders, attachments: attachmentReferences, skillSelections });
    } catch (error) {
      for (const agentId of recipients) workspaceTurnSnapshots.current.delete(`${activeConversation.id}\0${agentId}`);
      const message = error instanceof Error ? error.message : String(error);
      for (const agentId of recipients) { settleAgentActivityMessages(activeConversation.id, agentId, "failed"); settleThinkingMessages(activeConversation.id, agentId); }
      appendMessage(activeConversation.id, { id: crypto.randomUUID(), kind: "system", text: message, createdAt: Date.now() });
      toast(message);
    }
  }

  async function executeSlashCommand(command: SlashCommandName): Promise<SlashCommandResult> {
    const currentRoomId = activeConversation?.id;
    const freshStatus = await window.core.getStatus();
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
      currentAgents: currentRegistrations.map((item) => agentNameById.get(item.agentId) ?? item.agentId),
    };
  }

  async function startCommunicationFromSlash(): Promise<Extract<SlashCommandResult, { command: "mcp" }>> {
    await window.core.startCommunication();
    const freshStatus = await window.core.getStatus();
    setStatus(freshStatus);
    const mcp = freshStatus.communicationMcp;
    const currentRegistrations = mcp.registrations.filter((item) => item.roomId === activeConversation?.id);
    const agentNameById = new Map(freshStatus.agents.map((agent) => [agent.id, agent.name]));
    return {
      command: "mcp",
      running: mcp.running,
      endpoint: mcp.endpoint,
      registeredSessions: mcp.registrations.length,
      currentAgents: currentRegistrations.map((item) => agentNameById.get(item.agentId) ?? item.agentId),
    };
  }

  async function saveAgents(updates: AgentUpdate[], activateAgentId?: AgentId, successMessage = activateAgentId ? t("addAgentCreated") : t("settingsSaved"), harnesses?: HarnessConfiguration[]) {
    const configured = await window.core.configureAgents(updates);
    // Persist connection parameters after the Agent edits made in the same form.
    if (harnesses) await window.core.configureHarnesses(harnesses);
    const nextStatus = await window.core.getStatus();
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
    setSettingsInitialSection("agents");
    setProfileOpen(true);
  }

  function ensureBrowserInspectorWidth() {
    const preferred = Math.min(920, Math.round(window.innerWidth * 0.52));
    setInspectorWidth((width) => Math.max(width, preferred));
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

  function openTurnChanges(message: ChatMessage, file?: TurnChangedFile) {
    if (!message.turnChanges?.length || !message.turnWorkspaceId) return;
    openFilesTab();
    setFileChangesRequest({ requestId: crypto.randomUUID(), workspaceId: message.turnWorkspaceId, files: message.turnChanges, selectedKey: file ? `${file.folderIndex}:${file.path}` : undefined });
  }

  function openPluginTab(pluginId: string, panelId: string) {
    const plugin = pluginCatalog.plugins.find((item) => item.id === pluginId && item.enabled && item.status === "running");
    const panel = plugin?.panels.find((item) => item.id === panelId);
    if (!plugin || !panel) return;
    const id = `plugin:${pluginId}/${panelId}`;
    setInspectorTabs((current) => current.some((tab) => tab.id === id) ? current : [...current, { id, kind: "plugin", pluginId, panelId, icon: panel.icon }]);
    setActiveInspectorTab(id);
    setInspectorOpen(true);
    if (pluginId === "browser") ensureBrowserInspectorWidth();
  }

  function openInternalBrowser(value: string) {
    let url: URL;
    try { url = new URL(value); } catch { toast(t("pluginInvalidUrl")); return; }
    if (!new Set(["https:", "http:"]).has(url.protocol) || url.username || url.password) { toast(t("pluginInvalidUrl")); return; }
    const browser = pluginCatalog.plugins.find((plugin) => plugin.id === "browser" && plugin.enabled && plugin.status === "running");
    if (!browser?.panels.some((panel) => panel.id === "browser")) { toast(t("pluginUnavailable")); return; }
    const existing = inspectorTabs.find((tab) => tab.kind === "plugin" && tab.pluginId === "browser" && tab.panelId === "browser" && !tab.login);
    const tabId = existing?.id ?? newInspectorTabId("plugin");
    setInspectorTabs((current) => current.some((tab) => tab.id === tabId)
      ? current.map((tab) => tab.id === tabId ? { ...tab, url: url.href } : tab)
      : [...current, { id: tabId, kind: "plugin", pluginId: "browser", panelId: "browser", icon: "globe", url: url.href }]);
    setActiveInspectorTab(tabId);
    setInspectorOpen(true);
    ensureBrowserInspectorWidth();
  }

  function openVibeStudioBrowser(sourcePluginId: string, value: string) {
    const source = pluginCatalog.plugins.find((plugin) => plugin.id === sourcePluginId && plugin.enabled && plugin.status === "running");
    let url: URL;
    try { url = new URL(value); } catch { toast(t("pluginInvalidUrl")); return; }
    if (!source?.browserOrigins?.includes(url.origin) || url.protocol !== "https:" || url.username || url.password) { toast(t("pluginInvalidUrl")); return; }
    openInternalBrowser(url.href);
  }

  function selectInspectorTab(id: string) {
    setActiveInspectorTab(id);
  }

  async function openWorkspaceReference(path: string, preferredWorkspaceId?: string, displayName?: string) {
    const normalizedTarget = slashPath(path);
    const absolute = isAbsoluteFilePath(path);
    const targets = localFilePathVariants(normalizedTarget);
    const preferredWorkspace = workspaces.find((workspace) => workspace.id === preferredWorkspaceId);
    const orderedWorkspaces = [...new Map([preferredWorkspace, activeWorkspace, ...workspaces].filter((workspace): workspace is ProjectWorkspace => Boolean(workspace)).map((workspace) => [workspace.id, workspace])).values()];
    let match: { workspaceId: string; folderIndex: number; relativePath: string } | undefined;
    if (absolute) {
      for (const workspace of orderedWorkspaces) {
        let workspaceMatch: { workspaceId: string; folderIndex: number; relativePath: string } | undefined;
        let matchedRootLength = -1;
        const roots = workspace.folderAssociations
          ? workspace.folderAssociations.flatMap((association, folderIndex) => association.kind === "local" ? [{ folderIndex, path: association.path }] : [])
          : workspace.folders.map((path, folderIndex) => ({ folderIndex, path }));
        for (const { folderIndex, path: rootPath } of roots) {
          const folder = slashPath(rootPath);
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
    } else {
      const rawRelativePath = normalizedTarget.replace(/^\.\//, "");
      const relativeCandidates = [...new Set([rawRelativePath, rawRelativePath.replace(/[.,;:!?)}\]]+$/, "")].filter(Boolean))];
      const relativeWorkspaces = preferredWorkspace ? [preferredWorkspace] : activeWorkspace ? [activeWorkspace] : [];
      for (const candidate of relativeCandidates) {
        const segments = candidate.split("/").filter(Boolean);
        if (!segments.length || segments.some((segment) => segment === ".." || segment.includes(":") || segment.includes("\\"))) continue;
        const parentPath = segments.slice(0, -1).join("/");
        const fileName = segments.at(-1)!;
        for (const workspace of relativeWorkspaces) {
          const folderCount = workspace.folderAssociations?.length ?? workspace.folders.length;
          for (let folderIndex = 0; folderIndex < folderCount; folderIndex += 1) {
            try {
              const entries = await window.core.listWorkspaceDirectory(workspace.id, folderIndex, parentPath);
              if (entries.some((entry) => entry.name.toLocaleLowerCase() === fileName.toLocaleLowerCase())) {
                match = { workspaceId: workspace.id, folderIndex, relativePath: segments.join("/") };
                break;
              }
            } catch { /* Keep checking the remaining linked roots in this conversation's workspace. */ }
          }
          if (match) break;
        }
        if (match) break;
      }
      if (!match && !relativeCandidates.length) {
        toast(t("workbenchFileReferenceOutsideWorkspace"));
        return;
      }
    }
    if (!match && !absolute) {
      const fallbackName = (displayName?.trim().split(/[\\/]/).at(-1) || normalizedTarget.split("/").filter(Boolean).at(-1) || "").replace(/[.,;:!?)}\]]+$/, "").toLocaleLowerCase();
      if (fallbackName) {
        for (const workspace of orderedWorkspaces) {
          const folderCount = workspace.folderAssociations?.length ?? workspace.folders.length;
          const matchingPaths: Array<{ workspaceId: string; folderIndex: number; relativePath: string }> = [];
          for (let folderIndex = 0; folderIndex < folderCount; folderIndex += 1) {
            const directories = [{ path: "", depth: 0 }];
            let visited = 0;
            while (directories.length && visited < 3000) {
              const directory = directories.shift()!;
              let entries;
              try { entries = await window.core.listWorkspaceDirectory(workspace.id, folderIndex, directory.path); }
              catch { continue; }
              for (const entry of entries) {
                visited += 1;
                if (entry.kind === "directory" && directory.depth < 12) directories.push({ path: entry.relativePath, depth: directory.depth + 1 });
                else if (entry.kind !== "directory" && entry.name.toLocaleLowerCase() === fallbackName) matchingPaths.push({ workspaceId: workspace.id, folderIndex, relativePath: entry.relativePath });
                if (visited >= 3000) break;
              }
            }
          }
          const preferredSuffix = normalizedTarget.replace(/\\/g, "/").split("/").filter(Boolean).slice(-2).join("/").toLocaleLowerCase();
          const suffixMatches = preferredSuffix ? matchingPaths.filter((candidate) => candidate.relativePath.toLocaleLowerCase().endsWith(preferredSuffix)) : [];
          const resolved = suffixMatches.length === 1 ? suffixMatches[0] : matchingPaths.length === 1 ? matchingPaths[0] : undefined;
          if (resolved) { match = resolved; break; }
        }
      }
    }
    if (!match) {
      if (absolute) {
        const tabId = openFilesTab();
        setExternalFileOpenRequest({ requestId: crypto.randomUUID(), tabId, path });
        return;
      }
      toast(t("workbenchFileReferenceOutsideWorkspace"));
      return;
    }
    const tabId = openFilesTab();
    setFileOpenRequest({ ...match, tabId, requestId: crypto.randomUUID() });
  }

  async function openWorkspaceReferenceInExplorer(path: string, preferredWorkspaceId?: string) {
    const normalizedTarget = slashPath(path);
    const preferredWorkspace = workspaces.find((workspace) => workspace.id === preferredWorkspaceId);
    const orderedWorkspaces = [...new Map([preferredWorkspace, activeWorkspace, ...workspaces].filter((workspace): workspace is ProjectWorkspace => Boolean(workspace)).map((workspace) => [workspace.id, workspace])).values()];
    let match: { workspaceId: string; folderIndex: number; relativePath: string } | undefined;
    if (isAbsoluteFilePath(path)) {
      const targets = localFilePathVariants(normalizedTarget);
      for (const workspace of orderedWorkspaces) {
        const roots = workspace.folderAssociations
          ? workspace.folderAssociations.flatMap((association, folderIndex) => association.kind === "local" ? [{ folderIndex, path: association.path }] : [])
          : workspace.folders.map((rootPath, folderIndex) => ({ folderIndex, path: rootPath }));
        for (const { folderIndex, path: rootPath } of roots) {
          for (const rootVariant of localFilePathVariants(slashPath(rootPath))) {
            const root = /^[a-zA-Z]:$/.test(rootVariant) ? `${rootVariant}/` : rootVariant;
            const prefix = root.endsWith("/") ? root : `${root}/`;
            const windows = /^(?:[a-zA-Z]:\/|\/\/)/.test(root);
            const comparablePrefix = windows ? prefix.toLowerCase() : prefix;
            const comparableRoot = windows ? root.replace(/\/+$/, "").toLowerCase() : root.replace(/\/+$/, "");
            for (const target of targets) {
              if (windows !== /^(?:[a-zA-Z]:\/|\/\/)/.test(target)) continue;
              const comparableTarget = windows ? target.toLowerCase() : target;
              if (comparableTarget === comparableRoot) {
                match = { workspaceId: workspace.id, folderIndex, relativePath: "" };
                break;
              }
              if (comparableTarget.startsWith(comparablePrefix)) {
                match = { workspaceId: workspace.id, folderIndex, relativePath: target.slice(prefix.length) };
                break;
              }
            }
            if (match) break;
          }
          if (match) break;
        }
        if (match) break;
      }
    } else {
      const segments = normalizedTarget.replace(/^\.\//, "").split("/").filter(Boolean);
      if (segments.length && !segments.some((segment) => segment === ".." || segment.includes(":") || segment.includes("\\"))) {
        for (const workspace of orderedWorkspaces) {
          const folderCount = workspace.folderAssociations?.length ?? workspace.folders.length;
          for (let folderIndex = 0; folderIndex < folderCount; folderIndex += 1) {
            const parent = segments.slice(0, -1).join("/");
            try {
              const entries = await window.core.listWorkspaceDirectory(workspace.id, folderIndex, parent);
              if (entries.some((entry) => entry.name.toLocaleLowerCase() === segments.at(-1)!.toLocaleLowerCase())) {
                match = { workspaceId: workspace.id, folderIndex, relativePath: segments.join("/") };
                break;
              }
            } catch { /* Continue searching the remaining workspace roots. */ }
          }
          if (match) break;
        }
      }
    }
    // Harnesses often emit a display link whose href is shortened to a basename,
    // or includes a shell-specific prefix. Resolve that basename inside the
    // linked roots before reporting it as external to the workspace.
    if (!match) {
      const fileName = normalizedTarget.split(/[\\/]/).filter(Boolean).at(-1)?.replace(/[.,;:!?)}\]]+$/, "").toLocaleLowerCase();
      if (fileName) {
        const suffix = normalizedTarget.replace(/\\/g, "/").split("/").filter(Boolean).slice(-2).join("/").toLocaleLowerCase();
        for (const workspace of orderedWorkspaces) {
          const folderCount = workspace.folderAssociations?.length ?? workspace.folders.length;
          const candidates: Array<{ workspaceId: string; folderIndex: number; relativePath: string }> = [];
          for (let folderIndex = 0; folderIndex < folderCount; folderIndex += 1) {
            if (workspace.folderAssociations?.[folderIndex]?.kind === "remote") continue;
            const directories = [{ path: "", depth: 0 }];
            let visited = 0;
            while (directories.length && visited < 3000) {
              const directory = directories.shift()!;
              let entries;
              try { entries = await window.core.listWorkspaceDirectory(workspace.id, folderIndex, directory.path); }
              catch { continue; }
              for (const entry of entries) {
                visited += 1;
                if (entry.kind === "directory" && directory.depth < 12) directories.push({ path: entry.relativePath, depth: directory.depth + 1 });
                else if (entry.kind !== "directory" && entry.name.toLocaleLowerCase() === fileName) {
                  candidates.push({ workspaceId: workspace.id, folderIndex, relativePath: entry.relativePath });
                }
                if (visited >= 3000) break;
              }
            }
          }
          const suffixMatches = suffix ? candidates.filter((candidate) => candidate.relativePath.toLocaleLowerCase().endsWith(suffix)) : [];
          const resolved = suffixMatches.length === 1 ? suffixMatches[0] : candidates.length === 1 ? candidates[0] : undefined;
          if (resolved) { match = resolved; break; }
        }
      }
    }
    if (!match) { toast(t("workbenchFileReferenceOutsideWorkspace")); return; }
    try { await window.core.openWorkspacePathInExplorer(match.workspaceId, match.folderIndex, match.relativePath); }
    catch (error) { toast(error instanceof Error ? error.message : String(error)); }
  }

  /** Opens (or reuses) a browser tab for a sign-in page. */
  function openLoginBrowser(url: string, kind: "codex" | "deepseek", harnessId: HarnessId, code?: string) {
    const owner = inspectorTabs.find((tab) => tab.login?.kind === kind && tab.login.harnessId === harnessId);
    const target = owner ?? inspectorTabs.find((tab) => tab.kind === "plugin" && tab.pluginId === "browser" && tab.panelId === "browser" && !tab.login && !tab.url);
    const browser = pluginCatalog.plugins.find((plugin) => plugin.id === "browser" && plugin.enabled && plugin.status === "running");
    if (!browser?.panels.some((panel) => panel.id === "browser")) { toast(t("pluginUnavailable")); return; }
    if (target) {
      setInspectorTabs((current) => current.map((tab) => tab.id === target.id
        ? { ...tab, kind: "plugin", pluginId: "browser", panelId: "browser", url, code, login: { kind, harnessId } }
        : tab));
      setActiveInspectorTab(target.id);
    } else {
      const id = "plugin:browser/browser";
      setInspectorTabs((current) => current.some((tab) => tab.id === id)
        ? current.map((tab) => tab.id === id ? { ...tab, url, code, login: { kind, harnessId } } : tab)
        : [...current, { id, kind: "plugin", pluginId: "browser", panelId: "browser", icon: "globe", url, code, login: { kind, harnessId } }]);
      setActiveInspectorTab(id);
    }
    localStorage.setItem(CONNECTION_SETUP_SEEN_KEY, "1");
    setProfileOpen(false);
    setInspectorOpen(true);
    ensureBrowserInspectorWidth();
  }

  async function closeInspectorTab(id: string) {
    const tab = inspectorTabs.find((candidate) => candidate.id === id);
    const remaining = inspectorTabs.filter((candidate) => candidate.id !== id);
    const next = remaining.length ? remaining : [{ id: newInspectorTabId("start"), kind: "start" as const }];
    setInspectorTabs(next);
    if (activeInspectorTab === id) setActiveInspectorTab(next[next.length - 1].id);
    if (!tab?.login) return;
    try {
      if (tab.login.kind === "codex") await window.core.cancelCodexLogin(tab.login.harnessId);
      else await window.core.cancelDeepSeekLogin(tab.login.harnessId);
    } catch { /* already finished */ }
  }

  function toggleInspector() {
    if (!inspectorOpen && pendingAttentionTotal) {
      const agentsTab = inspectorTabs.find((tab) => tab.kind === "agents");
      if (agentsTab) setActiveInspectorTab(agentsTab.id);
    }
    setInspectorOpen((open) => !open);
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
      await window.core.respondPermission(approvalId, optionId);
      setPermissions((current) => current.filter((item) => item.approvalId !== approvalId));
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error));
    }
  }

  async function answerQuestion(questionId: string, action: "accept" | "cancel", answer?: string) {
    const request = questions.find((item) => item.questionId === questionId);
    setQuestions((current) => current.filter((item) => item.questionId !== questionId));
    try {
      await window.core.answerQuestion(questionId, action, answer);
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
  const activeQuestions = questions.filter((item) => item.roomId === activeConversation.id);

  return (
    <div data-theme={theme} className={`app-shell ${sidebarOpen ? "sidebar-open" : "sidebar-closed"} ${inspectorOpen ? "inspector-open" : "inspector-closed"}`} style={{ "--sidebar-width": `${sidebarWidthLive.current ?? sidebarWidth}px`, "--inspector-width": `${inspectorWidthLive.current ?? inspectorWidth}px` } as CSSProperties}>
      <StartupSplash ready={dataHydrated} />
    <AppSidebar workspaces={workspaces} conversations={conversations} runningConversationIds={runningConversationIds} activeId={activeConversation.id} activeWorkspaceId={activeWorkspace?.id ?? activeWorkspaceIdRef.current} isOpen={sidebarOpen} onNew={(workspaceId) => workspaceId ? createConversationInWorkspace(workspaceId) : createNewConversation()} onSelect={selectConversation} onDeleteConversation={(id) => void deleteConversation(id)} onRenameConversation={renameConversation} onSelectWorkspace={selectWorkspace} onRemoveWorkspace={(id) => void removeWorkspace(id)} onAddFolders={(id) => void addWorkspaceFolders(id)} onEditWorkspace={editWorkspace} onCreateWorkspace={() => { setEditingWorkspaceId(null); setWorkspaceDialogOpen(true); }} onEditProfile={() => { setSettingsInitialSection("profile"); setHarnessSettingsId(null); setProfileOpen(true); }} />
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
            busyAgents={busyAgents}
            onStopAgent={(id) => void stopAgent(id)}
            onToast={toast}
            onOpenWorkspaceFile={openWorkspaceReference}
            onOpenInExplorer={openWorkspaceReferenceInExplorer}
            onOpenWebLink={openInternalBrowser}
            onViewChanges={openTurnChanges}
            trailing={activeQuestions.length
              ? <AskUserQuestionCard questions={activeQuestions} agents={status?.agents ?? []} onAnswer={(...args) => void answerQuestion(...args)} />
              : null}
            trailingKey={activeQuestions[0]?.questionId}
          />
          <Composer roomId={activeConversation.id} workspaceId={activeWorkspace?.id ?? ""} waitForPendingWrites={waitForPendingWrites} workspaceName={activeWorkspace?.name ?? t("workspaces")} workspaceFolders={activeWorkspace?.folders ?? []} selectedAgents={activeConversation.agentIds} pluginCatalog={pluginCatalog} pluginGroups={activePluginMcpGroups(pluginCatalog.plugins)} availableAgents={status?.agents.filter((agent) => agent.configured && (!activeWorkspace?.memberAgentIds || activeWorkspace.memberAgentIds.includes(agent.id) || busyAgents.includes(agent.id))) ?? []} busyAgents={busyAgents} draftRequest={pluginComposerDraft} workspaceFileRequest={composerWorkspaceFileRequest} pathRequest={composerPathRequest} onWorkspaceFileRequestConsumed={(id) => setComposerWorkspaceFileRequest((current) => current?.id === id ? null : current)} onPathRequestConsumed={(id) => setComposerPathRequest((current) => current?.id === id ? null : current)} onDraftConsumed={(id) => setPluginComposerDraft((current) => current?.id === id ? null : current)} onSend={(value, files, targets, skills) => void sendMessage(value, files, targets, skills)} onStopAgent={(id) => void stopAgent(id)} onToast={toast} onSlashCommand={executeSlashCommand} onEditAgent={openAgentEditor} onOpenHarnessSettings={openHarnessSettings} onStartCommunication={startCommunicationFromSlash} onSetAgentPermission={setAgentPermission} />
        </div>
      </main>

      <PanelResizer side="right" variable="--inspector-width" value={inspectorWidth} liveRef={inspectorWidthLive} disabled={!inspectorOpen} onResize={setInspectorWidth} availableWidth={() => window.innerWidth - (sidebarOpen && window.innerWidth > 760 ? sidebarWidth + 6 : 0) - 6 - Math.max(360, Math.round(window.innerWidth * 0.2))} />
      {inspectorOpen && <div className="inspector-panel">
        <InspectorTabs
          active={activeInspectorTab}
          onSelect={selectInspectorTab}
          onNewTab={openStartTab}
          badges={agentsTabId ? { [agentsTabId]: pendingAttentionTotal } : {}}
          tabs={[
            ...inspectorTabs.map((tab) => ({
              id: tab.id,
              kind: tab.kind,
              label: tab.kind === "plugin" ? pluginCatalog.plugins.find((plugin) => plugin.id === tab.pluginId)?.panels.find((panel) => panel.id === tab.panelId)?.title ?? t("pluginUnavailable") : tab.kind === "start" ? t("startTab") : tab.kind === "agents" ? t("agentsTab") : t("fileWorkbench"),
              icon: tab.icon,
              onClose: () => void closeInspectorTab(tab.id)
            }))
          ]}
        />
        <div className="inspector-panel-body">
          {inspectorTabs.map((tab) => <div className="inspector-pane" key={tab.id} hidden={activeInspectorTab !== tab.id}>
            {tab.kind === "start"
              ? <InspectorStart onOpenAgents={openAgentsTab} onOpenFiles={openFilesTab} plugins={pluginCatalog.plugins} onOpenPlugin={openPluginTab} />
              : tab.kind === "agents"
                ? <AgentRail status={status} roomId={activeConversation.id} selected={activeConversation.agentIds} workspace={activeWorkspace} todoRevision={workspaceTodoRevisions[activeWorkspace?.id ?? ""] ?? 0} onToast={toast} onToggleAgent={toggleAgent} onStopAgent={(id) => void stopAgent(id)} onAddAgent={openWorkspaceAgentCreator} onEditAgent={openAgentEditor} onDeleteAgent={(id) => void deleteAgentInstance(id)} onOpenHarnessSettings={openHarnessSettings} pendingCounts={attentionCounts} onOpenPending={(agentId) => {
                  const question = questions.find((item) => item.agentId === agentId);
                  if (question) { selectConversation(question.roomId); return; }
                  setPermissionInboxAgentId(agentId);
                }} />
                : tab.kind === "plugin" ? (() => {
                  const plugin = pluginCatalog.plugins.find((item) => item.id === tab.pluginId && item.enabled && item.status === "running");
                  const panel = plugin?.panels.find((item) => item.id === tab.panelId);
                  if (!plugin || !panel) return <div className="inspector-plugin-unavailable">{t("pluginUnavailable")}</div>;
                  return <PluginPanel plugin={plugin} panel={panel} url={tab.url ?? ""} code={tab.code} onNavigate={(url) => setInspectorTabs((current) => current.map((candidate) => candidate.id === tab.id ? { ...candidate, url } : candidate))} terminal={{ open: activeInspectorTab === tab.id, theme, cwd: activeWorkspace?.folders[0], height: terminalHeight, onHeightChange: setTerminalHeight, onClose: () => void closeInspectorTab(tab.id) }} onOpenLink={(url) => void window.vibestudio.openExternal(url)} onRefresh={async (pluginId) => { setPluginCatalog(await window.vibestudio.refreshPlugin(pluginId)); }} />;
                })()
                : <FileWorkbench workspaces={workspaces} activeWorkspace={activeWorkspace} openRequest={fileOpenRequest?.tabId === tab.id ? fileOpenRequest : null} externalOpenRequest={externalFileOpenRequest?.tabId === tab.id ? externalFileOpenRequest : null} changesRequest={tab.kind === "files" ? fileChangesRequest : null} onAddFileToChat={setComposerWorkspaceFileRequest} onInsertPathToChat={setComposerPathRequest} onToast={toast} />}
          </div>)}
        </div>
      </div>}

      <AgentInstanceDialog open={agentDialogHarnessId !== null} harnessId={agentDialogHarnessId} mode={editingAgentId ? "edit" : "create"} agentToEdit={editingAgentId ? status?.agents.find((agent) => agent.id === editingAgentId) ?? null : null} baseAgent={agentDialogHarnessId ? status?.agents.find((agent) => agent.harnessId === agentDialogHarnessId) ?? status?.agentTemplates.find((agent) => agent.harnessId === agentDialogHarnessId) ?? null : null} existingCount={agentDialogHarnessId ? status?.agents.filter((agent) => agent.harnessId === agentDialogHarnessId).length ?? 0 : 0} workspaceFolders={activeWorkspace?.folders ?? []} workspaceAssociations={activeWorkspace?.folderAssociations ?? (activeWorkspace?.folders ?? []).map((folder, index) => ({ id: `local-${index}`, kind: "local" as const, path: folder }))} onClose={() => { agentCreationWorkspaceRef.current = null; setAgentDialogHarnessId(null); setEditingAgentId(null); }} onConfirm={saveAgentInstance} />
      <SettingsWorkbench open={profileOpen} initialSection={settingsInitialSection} profile={userProfile} workspaces={workspaces} status={status} pluginAgents={status?.agents.filter((agent) => agent.configured && (!activeWorkspace?.memberAgentIds || activeWorkspace.memberAgentIds.includes(agent.id))) ?? []} agentSettingsHarnessId={harnessSettingsId} theme={theme} zoomLevel={zoomLevel} pluginCatalog={pluginCatalog} onSetPluginEnabled={async (pluginId, enabled) => setPluginCatalog(await window.core.setPluginEnabled(pluginId, enabled))} onOpenPluginDirectory={() => window.vibestudio.openPluginDirectory()} onOpenPluginFolder={(pluginId) => window.vibestudio.openPluginDirectory(pluginId)} onRequestDeletePlugin={requestPluginRemoval} onCreatePluginWithAgent={askAgentToCreatePlugin} onThemeChange={setTheme} onZoomChange={setZoomLevel} onClose={() => { if (settingsInitialSection === "agents") localStorage.setItem(CONNECTION_SETUP_SEEN_KEY, "1"); setProfileOpen(false); }} onSave={saveProfile} onSaveAgentSettings={async (updates, harnesses) => { await saveAgents(updates, undefined, t("settingsSaved"), harnesses); localStorage.setItem(CONNECTION_SETUP_SEEN_KEY, "1"); }} onOpenBrowser={openLoginBrowser} onEditWorkspace={editWorkspace} />
      <WorkspaceDialog open={workspaceDialogOpen} workspace={editingWorkspaceId ? workspaces.find((item) => item.id === editingWorkspaceId) ?? null : null} agents={status?.agents ?? []} harnesses={status?.harnesses ?? []} onClose={() => setWorkspaceDialogOpen(false)} onChooseFolders={chooseWorkspaceFolders} onCreate={createNewWorkspace} onSave={saveWorkspace} />
      <PermissionInbox open={permissionInboxAgentId !== null} requests={permissionInboxAgentId ? permissions.filter((request) => request.agentId === permissionInboxAgentId) : []} agents={status?.agents ?? []} onAnswer={answerPermission} onClose={() => setPermissionInboxAgentId(null)} />
      <ConfirmDialog request={confirmDialogRequest} onClose={() => setConfirmDialogRequest(null)} onConfirm={(request) => { setConfirmDialogRequest(null); void request.onConfirm(); }} />
      <Toast message={toastMessage} />
    </div>
  );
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
  const saved = Number(readMigratedPreference("vibestudio.zoom-level", "tongpin.zoom-level"));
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
