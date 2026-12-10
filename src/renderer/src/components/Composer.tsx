import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent } from "react";
import { AlertCircle, AtSign, FileImage, FileText, LoaderCircle, Paperclip, Plus, Send, Server, Share2, ShieldAlert, SlidersHorizontal, Square, Users, X } from "lucide-react";
import type { AgentConfiguration, AgentId } from "@shared/contracts/agent";
import type { HarnessCapabilityProfile, HarnessId } from "@shared/contracts/harness";
import type { AttachmentReference } from "@shared/contracts/acp";
import type { AgentSkillDescriptor, AgentSkillSelection, AgentSkillSelections } from "@shared/contracts/skills";
import { WORKSPACE_MCP_TOOL_GROUPS, type WorkspaceMcpToolId } from "@shared/workspaceMcpTools";
import { AgentAvatar } from "./AgentAvatar";
import type { PluginCatalogSnapshot } from "@shared/contracts/plugins";
import { PluginUiSlot } from "../plugins/runtime/PluginUiMount";
import { AgentBrandLogo } from "./AgentBrandLogo";
import { HarnessUsagePanel } from "./HarnessUsagePanel";
import { useI18n } from "../i18n";
import { moveSkillPickerIndex } from "../skillPickerNavigation";
import { addAgentSkillSelection, removeAgentSkillSelection } from "../skillPickerSelection";
import { countBuiltInMcpTools, countPluginMcpTools, countWorkspaceMcpTools, type ActivePluginMcpGroup } from "../mcpToolCount";

interface Props {
  roomId: string;
  workspaceId: string;
  waitForPendingWrites: () => Promise<void>;
  workspaceName: string;
  workspaceFolders: string[];
  selectedAgents: AgentId[];
  pluginGroups: ActivePluginMcpGroup[];
  pluginCatalog: PluginCatalogSnapshot;
  availableAgents: AgentConfiguration[];
  busyAgents: AgentId[];
  draftRequest?: { id: string; text: string; agentId: AgentId; skill?: AgentSkillDescriptor } | null;
  workspaceFileRequest?: { id: string; workspaceId: string; folderIndex: number; relativePath: string } | null;
  pathRequest?: { id: string; text: string } | null;
  onWorkspaceFileRequestConsumed?: (id: string) => void;
  onPathRequestConsumed?: (id: string) => void;
  onDraftConsumed?: (id: string) => void;
  onSend: (text: string, attachments: Array<AttachmentReference & { previewUrl?: string }>, targets: AgentId[], skills: AgentSkillSelections) => void;
  onStopAgent: (id: AgentId) => void;
  onToast: (text: string) => void;
  onSlashCommand: (command: SlashCommandName) => Promise<SlashCommandResult>;
  onEditAgent: (id: AgentId) => void;
  onOpenHarnessSettings: (id: HarnessId) => void;
  onStartCommunication: () => Promise<Extract<SlashCommandResult, { command: "mcp" }>>;
  onSetAgentPermission: (agentId: AgentId, mode: "read-only" | "workspace-write" | "danger-full-access" | "codex-ask" | "codex-auto" | "codex-full") => Promise<void>;
}

const MAX_ATTACHMENTS = 10;
const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;
const MAX_TOTAL_ATTACHMENT_BYTES = 50 * 1024 * 1024;
const MAX_VISIBLE_SKILLS_PER_AGENT = 30;

const WORKSPACE_MCP_TOOL_LABELS: Record<WorkspaceMcpToolId, string> = {
  list_agents: "workspaceMcpToolAgents",
  send_message: "workspaceMcpToolSend",
  ask_user_question: "workspaceMcpToolAskQuestion",
  workspace_todo_create: "workspaceMcpToolTodoCreate",
  workspace_todo_list: "workspaceMcpToolTodoList",
  workspace_todo_get: "workspaceMcpToolTodoGet",
  workspace_todo_update: "workspaceMcpToolTodoUpdate",
  workspace_todo_claim_next: "workspaceMcpToolTodoClaimNext",
  workspace_todo_complete: "workspaceMcpToolTodoComplete",
  workspace_todo_release: "workspaceMcpToolTodoRelease",
  workspace_todo_reopen: "workspaceMcpToolTodoReopen",
  workspace_todo_delete: "workspaceMcpToolTodoDelete",
  workspace_remote_list_directory: "workspaceMcpToolRemoteList",
  workspace_remote_read_file: "workspaceMcpToolRemoteRead",
  workspace_remote_write_file: "workspaceMcpToolRemoteWrite",
  workspace_remote_exec: "workspaceMcpToolRemoteExec",
  vibestudio_plugin_list: "workspaceMcpToolPluginList",
  vibestudio_plugin_get: "workspaceMcpToolPluginGet",
  vibestudio_plugin_create: "workspaceMcpToolPluginCreate",
  vibestudio_plugin_update: "workspaceMcpToolPluginUpdate",
  vibestudio_plugin_set_enabled: "workspaceMcpToolPluginEnable",
  vibestudio_plugin_remove: "workspaceMcpToolPluginRemove",
  vibestudio_plugin_refresh: "workspaceMcpToolPluginRefresh"
};

const WORKSPACE_MCP_GROUP_LABELS: Record<string, string> = {
  "vibe-studio-plan": "workspaceMcpGroupPlan",
  "vibe-studio-execute": "workspaceMcpGroupExecute",
  "vibe-studio-remote": "workspaceMcpGroupRemoteControl",
  "vibe-studio-plugin": "workspaceMcpGroupPlugin"
} as const;

interface PendingAttachment extends AttachmentReference {
  id: string;
  previewUrl?: string;
  byteSize: number;
}

export type SlashCommandName = "harness" | "agents" | "mcp" | "permission";
export type SlashHarnessAgent = Pick<AgentConfiguration, "id" | "harnessId" | "name" | "avatar">;
export type SlashCommandResult =
  | { command: "harness"; harnesses: Array<{ harnessId: HarnessId; name: string; profile: HarnessCapabilityProfile; agentCount: number }> }
  | { command: "agents"; harnesses: Array<{ harnessId: HarnessId; name: string; agents: SlashHarnessAgent[] }> }
  | { command: "permission"; agents: Array<{ id: AgentId; name: string; profile: HarnessCapabilityProfile; mode: "read-only" | "workspace-write" | "danger-full-access" | "codex-ask" | "codex-auto" | "codex-full"; readOnlyFolders: string[] }> }
  | { command: "mcp"; running: boolean; endpoint: string | null; registeredSessions: number; currentAgents: string[] };
interface SlashCommandPanelState {
  command: SlashCommandName;
  loading: boolean;
  result?: SlashCommandResult;
  error?: string;
}

const PERMISSION_MODES = ["read-only", "workspace-write", "danger-full-access"] as const;
const PERMISSION_MODE_KEYS: Record<(typeof PERMISSION_MODES)[number], string> = {
  "read-only": "permissionModeReadOnly",
  "workspace-write": "permissionModeWorkspace",
  "danger-full-access": "permissionModeFull"
};

const SLASH_COMMANDS: Array<{ name: SlashCommandName; descriptionKey: string; icon: typeof Server }> = [
  { name: "harness", descriptionKey: "slashHarnessDescription", icon: Server },
  { name: "agents", descriptionKey: "slashAgentsDescription", icon: Users },
  { name: "permission", descriptionKey: "slashPermissionDescription", icon: ShieldAlert },
  { name: "mcp", descriptionKey: "slashMcpDescription", icon: Share2 }
];

export function Composer({ roomId, workspaceId, waitForPendingWrites, workspaceName, workspaceFolders, selectedAgents, pluginGroups, pluginCatalog, availableAgents, busyAgents, draftRequest, workspaceFileRequest, pathRequest, onWorkspaceFileRequestConsumed, onPathRequestConsumed, onDraftConsumed, onSend, onStopAgent, onToast, onSlashCommand, onEditAgent, onOpenHarnessSettings, onStartCommunication, onSetAgentPermission }: Props) {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [fileDragOver, setFileDragOver] = useState(false);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [mentionTags, setMentionTags] = useState<AgentId[]>([]);
  const [mentionOpen, setMentionOpen] = useState(false);
  const [mentionQuery, setMentionQuery] = useState("");
  const [activeMention, setActiveMention] = useState(0);
  const [slashOpen, setSlashOpen] = useState(false);
  const [slashQuery, setSlashQuery] = useState("");
  const [activeSlashCommand, setActiveSlashCommand] = useState(0);
  const [commandPanel, setCommandPanel] = useState<SlashCommandPanelState | null>(null);
  const [skillOpen, setSkillOpen] = useState(false);
  const [skillPickerStage, setSkillPickerStage] = useState<"agents" | "skills">("agents");
  const [skillPickerAgentId, setSkillPickerAgentId] = useState<AgentId | null>(null);
  const [skillQuery, setSkillQuery] = useState("");
  const [activeSkill, setActiveSkill] = useState(0);
  const [skillCatalog, setSkillCatalog] = useState<AgentSkillDescriptor[]>([]);
  const [skillSelections, setSkillSelections] = useState<Record<AgentId, AgentSkillSelection[]>>({});
  const [selectedSkillDescriptors, setSelectedSkillDescriptors] = useState<AgentSkillDescriptor[]>([]);
  const [skillsLoading, setSkillsLoading] = useState(false);
  const mentionRange = useRef<{ start: number; end: number } | null>(null);
  const skillTriggerRange = useRef<{ start: number; end: number } | null>(null);
  const slashRequestId = useRef(0);
  const skillCatalogRequestId = useRef(0);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const skillPopoverRef = useRef<HTMLDivElement>(null);
  const addMenuRef = useRef<HTMLDivElement>(null);
  const onDraftConsumedRef = useRef(onDraftConsumed);
  onDraftConsumedRef.current = onDraftConsumed;
  const fileRef = useRef<HTMLInputElement>(null);
  const fileDragDepth = useRef(0);
  useEffect(() => {
    if (!addMenuOpen) return;
    const closeOnOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !addMenuRef.current?.contains(event.target)) setAddMenuOpen(false);
    };
    window.addEventListener("pointerdown", closeOnOutside);
    return () => window.removeEventListener("pointerdown", closeOnOutside);
  }, [addMenuOpen]);
  const options = useMemo(
    () => availableAgents.filter((agent) => agent.name.toLowerCase().includes(mentionQuery.trim().toLowerCase())),
    [availableAgents, mentionQuery]
  );
  const slashOptions = SLASH_COMMANDS.filter((command) => command.name.startsWith(slashQuery.toLowerCase()));
  const mentionedAgents = availableAgents.filter((agent) => text.includes(`@${agent.name}`));
  const mentionedIds = mentionedAgents.map((agent) => agent.id);
  const mentionTagAgents = mentionTags.map((id) => availableAgents.find((agent) => agent.id === id)).filter((agent): agent is AgentConfiguration => Boolean(agent));
  const explicitMentionIds = [...new Set([...mentionTagAgents.map((agent) => agent.id), ...mentionedIds])];
  const effectiveTargets = explicitMentionIds.length ? explicitMentionIds : selectedAgents;
  const skillTargetAgentIds = [...new Set(effectiveTargets)];
  const skillTargetAgents = skillTargetAgentIds.map((id) => availableAgents.find((agent) => agent.id === id)).filter((agent): agent is AgentConfiguration => Boolean(agent));
  const skillTargetKey = JSON.stringify(skillTargetAgentIds);
  const selectedSkillAgent = skillTargetAgents.find((agent) => agent.id === skillPickerAgentId);
  const filteredSkillAgents = skillTargetAgents.filter((agent) => agent.name.toLowerCase().includes(skillQuery.trim().toLowerCase()));
  const filteredSkills = skillCatalog.filter((skill) => skill.agentId === skillPickerAgentId && skill.name.toLowerCase().includes(skillQuery.trim().toLowerCase()));
  const skillGroups = selectedSkillAgent ? [selectedSkillAgent].map((agent) => {
    const matches = filteredSkills.filter((skill) => skill.agentId === agent.id);
    return { agent, matches, visible: matches.slice(0, MAX_VISIBLE_SKILLS_PER_AGENT) };
  }).filter((group) => group.matches.length > 0) : [];
  const visibleSkills = skillGroups.flatMap((group) => group.visible);
  const hasMoreSkillResults = skillGroups.some((group) => group.matches.length > group.visible.length);
  const skillPickerOptionCount = skillPickerStage === "agents" ? filteredSkillAgents.length : visibleSkills.length;

  useEffect(() => {
    slashRequestId.current += 1;
    setCommandPanel(null);
    setMentionTags([]);
    setAddMenuOpen(false);
    setSkillSelections({});
    setSelectedSkillDescriptors([]);
    setSkillCatalog([]);
    skillCatalogRequestId.current += 1;
    skillTriggerRange.current = null;
  }, [roomId]);

  useEffect(() => {
    if (!draftRequest) return;
    setText(draftRequest.text);
    setMentionTags(availableAgents.some((agent) => agent.id === draftRequest.agentId) ? [draftRequest.agentId] : []);
    if (draftRequest.skill?.agentId === draftRequest.agentId) {
      setSkillSelections({ [draftRequest.agentId]: [{ id: draftRequest.skill.id, contentHash: draftRequest.skill.contentHash }] });
      setSelectedSkillDescriptors([draftRequest.skill]);
    }
    requestAnimationFrame(() => inputRef.current?.focus());
    onDraftConsumedRef.current?.(draftRequest.id);
  }, [draftRequest?.id, roomId]);

  useEffect(() => {
    setSkillCatalog([]);
    setSkillSelections({});
    setSelectedSkillDescriptors([]);
    setSkillOpen(false);
    setMentionTags([]);
    setAddMenuOpen(false);
    skillCatalogRequestId.current += 1;
  }, [workspaceId]);

  useEffect(() => {
    if (!skillOpen || skillPickerStage !== "skills" || !skillPickerAgentId || !skillTargetAgentIds.includes(skillPickerAgentId)) return;
    const requestId = ++skillCatalogRequestId.current;
    setSkillsLoading(true);
    void waitForPendingWrites().then(() => window.core.listAgentSkills(workspaceId, [skillPickerAgentId])).then((catalog) => {
      if (skillCatalogRequestId.current !== requestId) return;
      setSkillCatalog(catalog);
    }).catch((error: unknown) => {
      if (skillCatalogRequestId.current === requestId) onToast(error instanceof Error ? error.message : t("skillCatalogFailed"));
    }).finally(() => {
      if (skillCatalogRequestId.current === requestId) setSkillsLoading(false);
    });
    return () => {
      if (skillCatalogRequestId.current === requestId) skillCatalogRequestId.current += 1;
    };
  }, [skillOpen, skillPickerStage, skillPickerAgentId, skillTargetKey, workspaceId, waitForPendingWrites, onToast, t]);

  useEffect(() => {
    if (skillPickerAgentId && !skillTargetAgentIds.includes(skillPickerAgentId)) {
      setSkillPickerAgentId(null);
      setSkillPickerStage("agents");
      setSkillQuery("");
      setActiveSkill(0);
    }
  }, [skillPickerAgentId, skillTargetKey]);

  useEffect(() => {
    if (!skillOpen) return;
    skillPopoverRef.current?.querySelector<HTMLElement>(`[data-picker-index="${activeSkill}"]`)?.scrollIntoView({ block: "nearest" });
  }, [skillOpen, activeSkill, skillPickerStage, skillPickerOptionCount]);

  const addFiles = async (files: FileList | File[] | null) => {
    if (!files?.length) return;
    if (!workspaceFolders.length) { onToast(t("attachmentNeedsFolder")); return; }
    const accepted: PendingAttachment[] = [];
    let totalBytes = attachments.reduce((sum, attachment) => sum + attachment.byteSize, 0);
    for (const file of Array.from(files)) {
      if (attachments.length + accepted.length >= MAX_ATTACHMENTS) { onToast(t("attachLimit", { count: MAX_ATTACHMENTS })); break; }
      if (file.size > MAX_ATTACHMENT_BYTES) { onToast(t("fileTooLarge", { name: file.name || t("attachment") })); continue; }
      if (totalBytes + file.size > MAX_TOTAL_ATTACHMENT_BYTES) { onToast(t("totalAttachmentLimit")); continue; }
      const mimeType = getMimeType(file);
      const name = file.name || `attachment-${accepted.length + 1}${extensionForMime(mimeType)}`;
      try {
        const bytes = await file.arrayBuffer();
        const uploadId = await window.core.startAttachmentUpload({ name, mimeType, byteSize: file.size, workspaceFolders });
        let completed = false;
        try {
          const chunkSize = 768 * 1024;
          for (let offset = 0, index = 0; offset < bytes.byteLength; offset += chunkSize, index += 1) {
            const chunkBytes = bytes.slice(offset, Math.min(offset + chunkSize, bytes.byteLength));
            await window.core.writeAttachmentUploadChunk(uploadId, index, new Uint8Array(chunkBytes));
          }
          const reference = await window.core.finishAttachmentUpload(uploadId);
          const previewUrl = reference.kind === "image" ? URL.createObjectURL(file) : undefined;
          accepted.push({ ...reference, id: crypto.randomUUID(), previewUrl, byteSize: file.size });
          totalBytes += file.size;
          completed = true;
        } finally {
          if (!completed) await window.core.abortAttachmentUpload(uploadId).catch(() => undefined);
        }
      } catch (error) {
        onToast(error instanceof Error ? `${name}: ${error.message}` : t("errorWhileSaving", { name }));
      }
    }
    if (accepted.length) setAttachments((current) => [...current, ...accepted].slice(0, MAX_ATTACHMENTS));
  };

  useEffect(() => {
    if (!workspaceFileRequest) return;
    let cancelled = false;
    const { id, workspaceId: requestWorkspaceId, folderIndex, relativePath } = workspaceFileRequest;
    void (async () => {
      try {
        const result = await window.core.readWorkspaceFileForChat(requestWorkspaceId, folderIndex, relativePath);
        if (!cancelled) {
          const bytes = result.bytes.slice().buffer as ArrayBuffer;
          await addFiles([new File([bytes], result.name, { type: result.mimeType })]);
        }
      } catch (error) {
        if (!cancelled) onToast(error instanceof Error ? error.message : String(error));
      } finally {
        if (!cancelled) onWorkspaceFileRequestConsumed?.(id);
      }
    })();
    return () => { cancelled = true; };
  }, [workspaceFileRequest?.id]);

  useEffect(() => {
    if (!pathRequest) return;
    setText((current) => current ? `${current}${current.endsWith("\n") ? "" : "\n"}${pathRequest.text}` : pathRequest.text);
    requestAnimationFrame(() => inputRef.current?.focus());
    onPathRequestConsumed?.(pathRequest.id);
  }, [pathRequest?.id]);

  const handleFileDragEnter = (event: DragEvent<HTMLDivElement>) => {
    if (!Array.from(event.dataTransfer.types).includes("Files")) return;
    event.preventDefault();
    fileDragDepth.current += 1;
    setFileDragOver(true);
  };

  const handleFileDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (!Array.from(event.dataTransfer.types).includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  };

  const handleFileDragLeave = (event: DragEvent<HTMLDivElement>) => {
    if (!Array.from(event.dataTransfer.types).includes("Files")) return;
    event.preventDefault();
    fileDragDepth.current = Math.max(0, fileDragDepth.current - 1);
    if (fileDragDepth.current === 0) setFileDragOver(false);
  };

  const handleFileDrop = (event: DragEvent<HTMLDivElement>) => {
    if (!Array.from(event.dataTransfer.types).includes("Files")) return;
    event.preventDefault();
    fileDragDepth.current = 0;
    setFileDragOver(false);
    void addFiles(event.dataTransfer.files);
  };

  const submit = () => {
    const typedCommand = mentionTagAgents.length ? null : /^\/(harness|agents|mcp)$/i.exec(text.trim());
    if (typedCommand) { runSlashCommand(typedCommand[1] as SlashCommandName); return; }
    if (!mentionTagAgents.length && /^\/\S+$/.test(text.trim())) { onToast(t("unknownCommand", { name: text.trim() })); return; }
    const mentionText = mentionTagAgents.map((agent) => `@${agent.name}`).join(" ");
    const value = [mentionText, text.trim()].filter(Boolean).join(" ") || (attachments.length ? t("emptyAttachmentPrompt") : "");
    if ((!value && !attachments.length) || !effectiveTargets.length) return;
    const scopedSkills = Object.fromEntries(effectiveTargets.flatMap((agentId) => skillSelections[agentId]?.length ? [[agentId, skillSelections[agentId]]] : []));
    onSend(value, attachments.map(({ name, mimeType, path, kind, previewUrl }) => ({ name, mimeType, path, kind, previewUrl })), effectiveTargets, scopedSkills);
    setText("");
    setMentionTags([]);
    setSkillSelections({});
    setSelectedSkillDescriptors([]);
    setSkillOpen(false);
    setAttachments([]);
    setMentionOpen(false);
    setMentionQuery("");
    setSlashOpen(false);
    setSlashQuery("");
    mentionRange.current = null;
    if (inputRef.current) inputRef.current.style.height = "auto";
  };

  const runSlashCommand = (command: SlashCommandName) => {
    const requestId = ++slashRequestId.current;
    setCommandPanel({ command, loading: true });
    void onSlashCommand(command).then((result) => {
      if (slashRequestId.current === requestId) setCommandPanel({ command, loading: false, result });
    }).catch((error: unknown) => {
      if (slashRequestId.current === requestId) setCommandPanel({ command, loading: false, error: error instanceof Error ? error.message : String(error) });
    });
    setText("");
    setMentionTags([]);
    setSlashOpen(false);
    setSlashQuery("");
    setMentionOpen(false);
    setMentionQuery("");
    mentionRange.current = null;
    if (inputRef.current) inputRef.current.style.height = "auto";
  };

  const startCommunicationFromPanel = () => {
    const requestId = slashRequestId.current;
    setCommandPanel({ command: "mcp", loading: true });
    void onStartCommunication().then((result) => {
      if (slashRequestId.current === requestId) setCommandPanel({ command: "mcp", loading: false, result });
    }).catch((error: unknown) => {
      if (slashRequestId.current === requestId) setCommandPanel({ command: "mcp", loading: false, error: error instanceof Error ? error.message : String(error) });
    });
  };

  const editAgentFromPanel = (id: AgentId) => {
    slashRequestId.current += 1;
    setCommandPanel(null);
    onEditAgent(id);
  };

  const updateText = (value: string, cursor: number) => {
    setText(value);
    if (value) setCommandPanel(null);
    const slashMatch = /^\/([^\s/]*)$/.exec(value.trim());
    if (slashMatch) {
      mentionRange.current = null;
      setMentionOpen(false);
      setMentionQuery("");
      setSlashQuery(slashMatch[1]);
      setActiveSlashCommand(0);
      setSlashOpen(true);
      return;
    }
    setSlashOpen(false);
    setSlashQuery("");
    const prefix = value.slice(0, cursor);
    const skillMatch = /(^|\s)\$([^\s$]*)$/.exec(prefix);
    if (skillMatch) {
      if (!skillTargetAgents.length) {
        skillTriggerRange.current = null;
        setSkillOpen(false);
      } else {
        const start = cursor - skillMatch[0].length + skillMatch[1].length;
        skillTriggerRange.current = { start, end: cursor };
        setMentionOpen(false);
        void openSkillPicker(skillMatch[2], true);
        return;
      }
    }
    skillTriggerRange.current = null;
    setSkillOpen(false);
    const match = /(^|[^A-Za-z0-9_])@([^\s@]*)$/.exec(prefix);
    if (!match) {
      mentionRange.current = null;
      setMentionOpen(false);
      setMentionQuery("");
      return;
    }
    const start = cursor - match[0].length + match[1].length;
    mentionRange.current = { start, end: cursor };
    setMentionQuery(match[2]);
    setActiveMention(0);
    setMentionOpen(true);
  };

  const openMentionPicker = () => {
    const input = inputRef.current;
    const start = input?.selectionStart ?? text.length;
    const end = input?.selectionEnd ?? start;
    const next = `${text.slice(0, start)}@${text.slice(end)}`;
    setSlashOpen(false);
    setSlashQuery("");
    mentionRange.current = { start, end: start + 1 };
    setText(next);
    setMentionQuery("");
    setActiveMention(0);
    setMentionOpen(true);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(start + 1, start + 1);
    });
  };

  const openSkillPicker = async (query = "", fromInput = false) => {
    if (!skillTargetAgents.length) {
      setSkillOpen(false);
      return;
    }
    if (!fromInput || !skillOpen) {
      setSkillPickerAgentId(null);
      setSkillPickerStage("agents");
    }
    if (!fromInput) skillTriggerRange.current = null;
    setMentionOpen(false);
    setSlashOpen(false);
    setSkillQuery(query);
    setActiveSkill(0);
    setSkillOpen(true);
  };

  const openSkillPickerFromToolbar = () => {
    if (!skillTargetAgents.length) return;
    if (skillOpen) {
      returnToSkillAgentPicker();
      return;
    }
    const input = inputRef.current;
    const start = input?.selectionStart ?? text.length;
    const end = input?.selectionEnd ?? start;
    setText((current) => current.slice(0, start) + "$" + current.slice(end));
    skillTriggerRange.current = { start, end: start + 1 };
    setSkillPickerAgentId(null);
    setSkillPickerStage("agents");
    setSkillQuery("");
    setActiveSkill(0);
    setSkillOpen(true);
    setMentionOpen(false);
    setSlashOpen(false);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(start + 1, start + 1);
    });
  };

  const chooseSkillAgent = (agent: AgentConfiguration) => {
    setSkillPickerAgentId(agent.id);
    setSkillPickerStage("skills");
    setSkillQuery("");
    setActiveSkill(0);
    const trigger = skillTriggerRange.current;
    if (!trigger) return;
    setText((current) => current.slice(0, trigger.start + 1) + current.slice(trigger.end));
    skillTriggerRange.current = { start: trigger.start, end: trigger.start + 1 };
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(trigger.start + 1, trigger.start + 1);
    });
  };

  const returnToSkillAgentPicker = () => {
    setSkillPickerAgentId(null);
    setSkillPickerStage("agents");
    setSkillQuery("");
    setActiveSkill(0);
  };

  const selectSkill = (skill: AgentSkillDescriptor) => {
    setSkillSelections((current) => addAgentSkillSelection(current, skill.agentId, { id: skill.id, contentHash: skill.contentHash }));
    setSelectedSkillDescriptors((current) => current.some((entry) => entry.agentId === skill.agentId && entry.id === skill.id)
      ? current
      : [...current, skill]);
    const trigger = skillTriggerRange.current;
    if (trigger) {
      skillTriggerRange.current = null;
      setText((current) => current.slice(0, trigger.start) + current.slice(trigger.end));
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.setSelectionRange(trigger.start, trigger.start);
      });
    }
    setSkillOpen(false);
  };

  const removeSelectedSkill = (agentId: AgentId, skillId: string) => {
    setSkillSelections((current) => removeAgentSkillSelection(current, agentId, skillId));
    setSelectedSkillDescriptors((current) => current.filter((entry) => entry.agentId !== agentId || entry.id !== skillId));
  };

  const insertPastedText = (pastedText: string) => {
    const input = inputRef.current;
    const start = input?.selectionStart ?? text.length;
    const end = input?.selectionEnd ?? start;
    const next = text.slice(0, start) + pastedText + text.slice(end);
    const cursor = start + pastedText.length;
    updateText(next, cursor);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(cursor, cursor);
      if (inputRef.current) {
        inputRef.current.style.height = "auto";
        inputRef.current.style.height = `${Math.min(inputRef.current.scrollHeight, 164)}px`;
      }
    });
  };

  const handlePaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const fromItems = Array.from(event.clipboardData.items)
      .filter((item) => item.kind === "file")
      .map((item) => item.getAsFile())
      .filter((file): file is File => Boolean(file));
    // Chromium exposes the same clipboard image through both items and files.
    // Prefer items and use files only as a fallback so one paste cannot add it twice.
    const candidates = fromItems.length ? fromItems : Array.from(event.clipboardData.files);
    const seen = new Set<File>();
    const pastedFiles = candidates.filter((file) => {
      if (seen.has(file)) return false;
      seen.add(file);
      return true;
    });
    if (!pastedFiles.length) return;
    event.preventDefault();
    const pastedText = event.clipboardData.getData("text/plain");
    if (pastedText) insertPastedText(pastedText);
    void addFiles(pastedFiles);
  };

  const chooseMention = (agent: AgentConfiguration) => {
    const range = mentionRange.current ?? { start: text.length, end: text.length };
    const before = text.slice(0, range.start);
    const after = text.slice(range.end);
    const suffix = /\s$/.test(before) && /^\s/.test(after) ? after.slice(1) : after;
    const next = before + suffix;
    const cursor = before.length;
    setText(next);
    setMentionTags((current) => current.includes(agent.id) ? current : [...current, agent.id]);
    setMentionOpen(false);
    setMentionQuery("");
    setSlashOpen(false);
    setSlashQuery("");
    mentionRange.current = null;
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(cursor, cursor);
      if (inputRef.current) {
        inputRef.current.style.height = "auto";
        inputRef.current.style.height = `${Math.min(inputRef.current.scrollHeight, 164)}px`;
      }
    });
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Escape" && addMenuOpen) { event.preventDefault(); setAddMenuOpen(false); return; }
    if (skillOpen && !event.nativeEvent.isComposing) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setActiveSkill((current) => moveSkillPickerIndex(current, skillPickerOptionCount, "down"));
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        setActiveSkill((current) => moveSkillPickerIndex(current, skillPickerOptionCount, "up"));
        return;
      }
      if ((event.key === "Enter" || event.key === "Tab") && skillPickerOptionCount) {
        event.preventDefault();
        if (skillPickerStage === "agents") chooseSkillAgent(filteredSkillAgents[activeSkill] ?? filteredSkillAgents[0]);
        else selectSkill(visibleSkills[activeSkill] ?? visibleSkills[0]);
        return;
      }
    }
    if (slashOpen && !event.nativeEvent.isComposing) {
      if (event.key === "ArrowDown" && slashOptions.length) {
        event.preventDefault();
        setActiveSlashCommand((current) => (current + 1) % slashOptions.length);
        return;
      }
      if (event.key === "ArrowUp" && slashOptions.length) {
        event.preventDefault();
        setActiveSlashCommand((current) => (current - 1 + slashOptions.length) % slashOptions.length);
        return;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        const command = slashOptions[activeSlashCommand] ?? slashOptions[0];
        if (command) runSlashCommand(command.name);
        else onToast(t("unknownCommand", { name: text.trim() }));
        return;
      }
    }
    if (mentionOpen && options.length && !event.nativeEvent.isComposing) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setActiveMention((current) => (current + 1) % options.length);
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        setActiveMention((current) => (current - 1 + options.length) % options.length);
        return;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        chooseMention(options[activeMention] ?? options[0]);
        return;
      }
    }
    if (event.key === "Escape" && (mentionOpen || slashOpen || skillOpen || commandPanel)) {
      event.preventDefault();
      setMentionOpen(false);
      setSlashOpen(false);
      setSkillOpen(false);
      if (commandPanel) { slashRequestId.current += 1; setCommandPanel(null); }
      return;
    }
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  };

  const toggleMentionTag = (agentId: AgentId) => {
    setMentionTags((current) => current.includes(agentId) ? current.filter((id) => id !== agentId) : [...current, agentId]);
    setMentionOpen(false);
    requestAnimationFrame(() => inputRef.current?.focus());
  };
  const chooseSlashCommand = (command: SlashCommandName) => { setAddMenuOpen(false); runSlashCommand(command); };
  return (
    <div className={`composer-dock${fileDragOver ? " is-file-drag-over" : ""}`} onDragEnter={handleFileDragEnter} onDragOver={handleFileDragOver} onDragLeave={handleFileDragLeave} onDrop={handleFileDrop}>
      <div className="composer-card">
        {fileDragOver && <div className="composer-drop-overlay" aria-hidden="true"><Paperclip size={19} /><span>{t("dropFilesToAttach")}</span></div>}
        {commandPanel && <SlashCommandInfoPanel panel={commandPanel} pluginGroups={pluginGroups} onClose={() => { slashRequestId.current += 1; setCommandPanel(null); }} onAgentClick={editAgentFromPanel} onOpenHarnessSettings={onOpenHarnessSettings} onStartCommunication={startCommunicationFromPanel} onSetAgentPermission={async (agentId, scope) => { await onSetAgentPermission(agentId, scope); runSlashCommand("permission"); }} />}
        {attachments.length > 0 && <div className="image-attachment-list">{attachments.map((attachment) => <div className="image-attachment" key={attachment.id} title={attachment.path}>
          {attachment.previewUrl ? <img src={attachment.previewUrl} alt={attachment.name} /> : attachment.kind === "image" ? <FileImage className="attachment-file-symbol" size={19} /> : <FileText className="attachment-file-symbol" size={19} />}
          <span>{attachment.name}</span>
          <button type="button" onClick={() => { if (attachment.previewUrl) URL.revokeObjectURL(attachment.previewUrl); setAttachments((current) => current.filter((item) => item.id !== attachment.id)); }} aria-label={t("removeAttachment", { name: attachment.name })}><X size={12} /></button>
        </div>)}</div>}
        {availableAgents.length > 0 && <div className="composer-agent-roster" aria-label={t("workspaceAgents")}>
          {availableAgents.map((agent) => {
            const selected = mentionTags.includes(agent.id);
            const busy = busyAgents.includes(agent.id);
            return <span key={agent.id} className="composer-agent-avatar-slot">
              <button type="button" className={`composer-agent-avatar${selected ? " is-mentioned" : ""}${busy ? " is-running" : ""}`} aria-pressed={selected} title={`${agent.name}${busy ? ` · ${t("agentThinking")}` : ""}`} aria-label={t(selected ? "removeMention" : "mentionNamedAgent", { name: agent.name })} onMouseDown={(event) => event.preventDefault()} onClick={() => toggleMentionTag(agent.id)}>
                <AgentAvatar agent={agent} className="composer-agent-avatar-image" />
                {busy && <span className="composer-agent-running-dot" aria-hidden="true" />}
              </button>
              {busy && <button type="button" className="composer-agent-stop" title={t("stopAgentTask", { name: agent.name })} aria-label={t("stopAgentTask", { name: agent.name })} onMouseDown={(event) => event.preventDefault()} onClick={() => onStopAgent(agent.id)}><Square size={8} fill="currentColor" /></button>}
            </span>;
          })}
        </div>}
        <div className="composer-input-wrap">
          {skillOpen && <div ref={skillPopoverRef} className="mention-popover input-mention-popover skill-picker-popover" role="listbox" aria-label={t("selectSkill")}>
            <span className="mention-popover-label">{skillPickerStage === "agents" ? t("selectSkillByAgent") : t("selectSkill")}</span>
            {skillPickerStage === "agents" ? filteredSkillAgents.length ? filteredSkillAgents.map((agent, index) => <button key={agent.id} type="button" role="option" aria-selected={index === activeSkill} className={index === activeSkill ? "is-highlighted" : ""} data-picker-index={index} onMouseEnter={() => setActiveSkill(index)} onMouseDown={(event) => event.preventDefault()} onClick={() => chooseSkillAgent(agent)}>
              <AgentAvatar agent={agent} className="tiny-avatar" />
              <span className="mention-option-copy"><b>{agent.name}</b><small>{agent.harnessName}</small></span>
              <kbd>↵</kbd>
            </button>) : <div className="mention-empty">{t("noMatchingAgent")}</div> : <>
              {selectedSkillAgent && <div className="skill-agent-heading">
                <AgentAvatar agent={selectedSkillAgent} className="tiny-avatar" />
                <b>{selectedSkillAgent.name}</b>
                <button type="button" className="skill-picker-change-agent" onMouseDown={(event) => event.preventDefault()} onClick={returnToSkillAgentPicker}>{t("changeSkillAgent")}</button>
              </div>}
              {skillsLoading ? <div className="mention-empty">{t("loading")}</div> : visibleSkills.length ? visibleSkills.map((skill, index) => {
                const checked = Boolean(skillSelections[skill.agentId]?.some((entry) => entry.id === skill.id));
                return <button type="button" role="option" aria-selected={checked || index === activeSkill} className={`skill-picker-option${checked || index === activeSkill ? " is-highlighted" : ""}`} title={skill.description || t("noSkillDescription")} key={skill.id} data-picker-index={index} onMouseEnter={() => setActiveSkill(index)} onMouseDown={(event) => event.preventDefault()} onClick={() => selectSkill(skill)}>
                  <span className="mention-option-copy skill-picker-option-copy"><b>{skill.name}</b><small>{skill.description || t("noSkillDescription")}</small></span><kbd>{checked ? "✓" : "$"}</kbd>
                </button>;
              }) : <div className="mention-empty">{t("noSkillsFound")}</div>}
            </>}
            <div className="mention-popover-hint">{hasMoreSkillResults ? t("skillResultsLimited") : t("skillSelectionHint")}</div>
          </div>}
          {slashOpen && <div className="mention-popover input-mention-popover slash-command-popover" role="listbox" aria-label={t("quickCommands")}>
            <span className="mention-popover-label">{t("quickCommands")}</span>
            {slashOptions.length ? slashOptions.map((command, index) => {
              const Icon = command.icon;
              return <button key={command.name} type="button" role="option" aria-selected={index === activeSlashCommand} className={index === activeSlashCommand ? "is-highlighted" : ""} onMouseDown={(event) => event.preventDefault()} onClick={() => runSlashCommand(command.name)}>
                <Icon size={15} />
                <span className="mention-option-copy"><b>/{command.name}</b><small>{t(command.descriptionKey)}</small></span>
                <kbd>{index === activeSlashCommand ? "↵" : "/"}</kbd>
              </button>;
            }) : <div className="mention-empty">{t("noMatchingCommand")}</div>}
            <div className="mention-popover-hint">{t("listNavigationHint")}</div>
          </div>}
          {mentionOpen && <div className="mention-popover input-mention-popover" role="listbox" aria-label={t("mentionAgent")}>
            <span className="mention-popover-label">{t("mentionAgent")}</span>
            {options.length ? options.map((agent, index) => <button key={agent.id} role="option" aria-selected={index === activeMention} className={index === activeMention ? "is-highlighted" : ""} onMouseDown={(event) => event.preventDefault()} onClick={() => chooseMention(agent)}>
              <AgentAvatar agent={agent} className="tiny-avatar" />
              <span className="mention-option-copy"><b>{agent.name}</b><small>{selectedAgents.includes(agent.id) ? t("thisTurnParticipants") : t("mentionDelivered")}</small></span>
              <kbd>{index === activeMention ? "↵" : "@"}</kbd>
            </button>) : <div className="mention-empty">{t("noMatchingAgent")}</div>}
            <div className="mention-popover-hint">{t("mentionNavigationHint")}</div>
          </div>}
          {mentionTagAgents.length > 0 && <div className="composer-mention-tags" aria-label={t("mentionAgent")}>
            {mentionTagAgents.map((agent) => <span className="composer-mention-tag" key={agent.id}>
              <AgentAvatar agent={agent} className="tiny-avatar" />
              <b>@{agent.name}</b>
              <button
                type="button"
                title={t("removeMention", { name: agent.name })}
                aria-label={t("removeMention", { name: agent.name })}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => setMentionTags((current) => current.filter((id) => id !== agent.id))}
              ><X size={12} /></button>
            </span>)}
          </div>}
          {Object.entries(skillSelections).flatMap(([agentId, selections]) => selections.map((selection) => ({ agentId, selection, skill: selectedSkillDescriptors.find((item) => item.agentId === agentId && item.id === selection.id) ?? skillCatalog.find((item) => item.agentId === agentId && item.id === selection.id) }))).filter((entry): entry is { agentId: string; selection: AgentSkillSelection; skill: AgentSkillDescriptor } => Boolean(entry.skill)).map(({ agentId, selection, skill }) => <span className="composer-mention-tag composer-skill-tag" key={`${agentId}:${selection.id}`}><b>${skill.name}</b><small>{availableAgents.find((agent) => agent.id === agentId)?.name}</small><button type="button" aria-label={t("removeSkill", { name: skill.name })} onMouseDown={(event) => event.preventDefault()} onClick={() => removeSelectedSkill(agentId as AgentId, selection.id)}><X size={12} /></button></span>)}
          <textarea
            ref={inputRef}
            value={text}
            onChange={(event) => { updateText(event.target.value, event.target.selectionStart); event.target.style.height = "auto"; event.target.style.height = `${Math.min(event.target.scrollHeight, 164)}px`; }}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            placeholder={t("workspaceTaskPrompt", { workspace: workspaceName })}
            rows={1}
            aria-label={t("conversation")}
            aria-autocomplete="list"
            aria-expanded={mentionOpen || slashOpen || skillOpen}
          />
        </div>
        <div className="composer-footer">
          <div className="composer-tools">
            <PluginUiSlot slot="composer.actions" plugins={pluginCatalog.plugins} className="composer-plugin-actions" />
            <div className="composer-add-menu-anchor" ref={addMenuRef}>
              <button type="button" className={`composer-add-button${addMenuOpen ? " is-active" : ""}`} aria-label={t("addToMessage")} aria-haspopup="menu" aria-expanded={addMenuOpen} title={t("addToMessage")} onMouseDown={(event) => event.preventDefault()} onClick={() => setAddMenuOpen((open) => !open)}><Plus size={18} /></button>
              {addMenuOpen && <div className="composer-add-menu" role="menu" aria-label={t("addToMessage")}>
                <span className="composer-add-menu-heading">{t("addToMessage")}</span>
                <button type="button" role="menuitem" onClick={() => { setAddMenuOpen(false); fileRef.current?.click(); }}><Paperclip size={15} /><span>{t("filesAndFolders")}</span></button>
                <button type="button" role="menuitem" onClick={() => { setAddMenuOpen(false); openMentionPicker(); }}><AtSign size={15} /><span>{t("mentionAgent")}</span><kbd>@</kbd></button>
                <span className="composer-add-menu-heading">{t("quickCommands")}</span>
                {SLASH_COMMANDS.map(({ name, descriptionKey, icon: Icon }) => <button key={name} type="button" role="menuitem" onClick={() => chooseSlashCommand(name)}><Icon size={15} /><span>/{name}<small>{t(descriptionKey)}</small></span><kbd>/</kbd></button>)}
                <button type="button" role="menuitem" disabled={!skillTargetAgents.length} onClick={() => { setAddMenuOpen(false); openSkillPickerFromToolbar(); }}><span className="composer-add-menu-dollar">$</span><span>{t("skills")}<small>{t("selectSkill")}</small></span><kbd>$</kbd></button>
              </div>}
            </div>
            <button type="button" className={`composer-tool composer-permission-button${commandPanel?.command === "permission" ? " is-active" : ""}`} title={t("openPermissions")} aria-label={t("openPermissions")} onMouseDown={(event) => event.preventDefault()} onClick={() => runSlashCommand("permission")}><SlidersHorizontal size={16} /></button>
          </div>
          <div className="composer-right">
            <button className="send-button" onClick={submit} disabled={!text.trim() && attachments.length === 0 || !effectiveTargets.length} aria-label={t("send")} title={t("send")}><Send size={15} /></button>
          </div>
        </div>
      </div>
      <input ref={fileRef} className="file-input" type="file" multiple onChange={(event) => { void addFiles(event.target.files); event.currentTarget.value = ""; }} />
    </div>
  );
}

function SlashCommandInfoPanel({ panel, pluginGroups, onClose, onAgentClick, onOpenHarnessSettings, onStartCommunication, onSetAgentPermission }: {
  panel: SlashCommandPanelState;
  pluginGroups: ActivePluginMcpGroup[];
  onClose: () => void;
  onAgentClick: (id: AgentId) => void;
  onOpenHarnessSettings: (id: HarnessId) => void;
  onStartCommunication: () => void;
  onSetAgentPermission: (agentId: AgentId, mode: "read-only" | "workspace-write" | "danger-full-access" | "codex-ask" | "codex-auto" | "codex-full") => Promise<void>;
}) {
  const { t } = useI18n();
  const title = panel.command === "harness" ? t("slashHarnessTitle") : panel.command === "agents" ? t("slashAgentsTitle") : panel.command === "permission" ? t("slashPermissionTitle") : t("communication");
  const result = panel.result;
  return (
    <section className="slash-info-panel" aria-live="polite" aria-label={title}>
      <header className="slash-info-header">
        <span className="slash-info-symbol">{panel.command === "harness" ? <Server size={16} /> : panel.command === "agents" ? <Users size={16} /> : panel.command === "permission" ? <ShieldAlert size={16} /> : <Share2 size={16} />}</span>
        <div><small>{t("settings")}</small><h3>{title}</h3></div>
        <button type="button" className="icon-button slash-info-close" onClick={onClose} aria-label={t("closePanel")}><X size={15} /></button>
      </header>
      {panel.loading ? <div className="slash-info-loading"><LoaderCircle size={16} className="activity-spinner" /><span>{t("loading")}</span></div> : panel.error ? <div className="slash-info-error"><AlertCircle size={15} /><span>{panel.error}</span></div> : result?.command === "harness" ? (
        <div className="slash-harness-groups">
          {result.harnesses.map((harness) => {
            return <section className="slash-harness-group" key={harness.harnessId}>
              <header><span className={`slash-harness-logo provider-${harness.harnessId}`}><AgentBrandLogo harnessId={harness.harnessId} /></span><span className="slash-harness-title"><b>{harness.name}</b><small>{t("harnessAgentCount", { count: harness.agentCount })}</small></span></header>
              <HarnessUsagePanel harnessId={harness.harnessId} harnessName={harness.name} profile={harness.profile} active variant="summary" onConfigure={onOpenHarnessSettings} />
            </section>;
          })}
        </div>
      ) : result?.command === "agents" ? (
        <div className="slash-harness-groups">
          {result.harnesses.map((harness) => <section className="slash-harness-group" key={harness.harnessId}>
            <header><span className={`slash-harness-logo provider-${harness.harnessId}`}><AgentBrandLogo harnessId={harness.harnessId} /></span><span className="slash-harness-title"><b>{harness.name}</b><small>{t("harnessAgentCount", { count: harness.agents.length })}</small></span></header>
            {harness.agents.length ? <div className="slash-agent-list">{harness.agents.map((agent) => <button type="button" className="slash-agent-row" key={agent.id} title={`${t("edit")} ${agent.name}`} onClick={() => onAgentClick(agent.id)}>
                <AgentAvatar agent={agent} className="slash-agent-avatar" />
                <span className="slash-agent-details"><b>{agent.name}</b><small>{t("edit")}</small></span>
            </button>)}</div> : <div className="slash-no-agents">{t("noAgents")}</div>}
          </section>)}
        </div>
      ) : result?.command === "permission" ? (
        <div className="slash-harness-groups">
          {result.agents.map((agent) => <section className="slash-harness-group" key={agent.id}>
            <header>
              <span className="slash-harness-title"><b>{agent.name}</b><small>{agent.profile === "codex" ? t(agent.mode === "codex-auto" ? "codexPermissionAuto" : agent.mode === "codex-full" ? "codexPermissionFull" : "codexPermissionAsk") : t("permissionReadOnlyCount", { count: agent.readOnlyFolders.length })}</small></span>
            </header>
            <div className="permission-mode-row">
              {(agent.profile === "codex" ? (["codex-ask", "codex-auto", "codex-full"] as const).map((mode) => <button key={mode} type="button" aria-pressed={agent.mode === mode} className={agent.mode === mode ? "selected" : ""} onClick={() => void onSetAgentPermission(agent.id, mode)}>{t(mode === "codex-ask" ? "codexPermissionAsk" : mode === "codex-auto" ? "codexPermissionAuto" : "codexPermissionFull")}</button>) : PERMISSION_MODES.map((mode) => <button key={mode} type="button" aria-pressed={agent.mode === mode} className={agent.mode === mode ? "selected" : ""} onClick={() => void onSetAgentPermission(agent.id, mode)}>{t(PERMISSION_MODE_KEYS[mode])}</button>))}
            </div>
          </section>)}
          <p className="slash-permission-note">{t("permissionHarnessNote")}</p>
        </div>
      ) : result?.command === "mcp" ? (
        <div className="slash-communication-body">
          <div className={`slash-mcp-status ${result.running ? "is-running" : "is-stopped"}`}>
            <span className="slash-mcp-led" /><span className="slash-mcp-status-copy"><b>{result.running ? t("listening") : t("notStarted")}</b><small>{t("localCommunication")}</small></span>
            <span className="slash-mcp-badge">{result.running ? t("running") : t("pending")}</span>
          </div>
          <div className="slash-communication-facts">
            <div><small>{t("endpoint")}</small><code>{result.endpoint ?? t("pending")}</code></div>
            <div><small>{t("registeredSessions")}</small><b>{result.registeredSessions}</b></div>
            <div><small>{t("currentAgents")}</small><b>{result.currentAgents.length}</b></div>
          </div>
          <div className="slash-communication-section"><small>{t("currentChat")}</small><div className="slash-agent-pills">{result.currentAgents.length ? result.currentAgents.map((agent) => <span key={agent}>{agent}</span>) : <span className="slash-no-agents">{t("noConversations")}</span>}</div></div>
          <div className="slash-communication-tools">
            <small>{t("workspaceMcp")} · {t("workspaceMcpToolCount", { total: countWorkspaceMcpTools(pluginGroups), builtin: countBuiltInMcpTools(), plugins: countPluginMcpTools(pluginGroups) })}</small>
            <div className="slash-mcp-tool-groups">
              {WORKSPACE_MCP_TOOL_GROUPS.map(({ id, toolIds }) => <section className="slash-mcp-tool-group" key={id}>
                <header><b>{t(WORKSPACE_MCP_GROUP_LABELS[id])}</b><small>{toolIds.length}</small></header>
                <div>{toolIds.map((toolId) => <span className="slash-mcp-tool" key={toolId}>
                  <b>{toolId in WORKSPACE_MCP_TOOL_LABELS ? t(WORKSPACE_MCP_TOOL_LABELS[toolId as WorkspaceMcpToolId]) : toolId}</b><code>{toolId}</code>
                </span>)}</div>
              </section>)}
              {pluginGroups.map(({ pluginId, pluginName, id, name, description, toolIds }) => <section className="slash-mcp-tool-group slash-mcp-plugin-tool-group" key={`${pluginId}/${id}`}>
                <header><b>{pluginName}{name ? ` · ${name}` : ` · ${t("workspaceMcpUngrouped")}`}</b><small>{toolIds.length}</small></header>
                {description && <p>{description}</p>}
                <div>{toolIds.map((toolId) => <span className="slash-mcp-tool" key={toolId}>
                  <b>{toolId in WORKSPACE_MCP_TOOL_LABELS ? t(WORKSPACE_MCP_TOOL_LABELS[toolId as WorkspaceMcpToolId]) : toolId}</b><code>{toolId}</code>
                </span>)}</div>
              </section>)}
            </div>
          </div>
          <button type="button" className="secondary-button slash-mcp-start" onClick={onStartCommunication}>{result.running ? t("refreshStatus") : t("startMcp")}</button>
        </div>
      ) : null}
      <footer className="slash-info-footer"><span>/harness</span><span>/agents</span><span>/permission</span><span>/mcp</span><small>{t("closePanelHint")}</small></footer>
    </section>
  );
}

function getMimeType(file: File): string {
  const declared = file.type.trim().toLowerCase();
  if (declared) return declared === "image/jpg" ? "image/jpeg" : declared;
  const extension = file.name.split(".").at(-1)?.toLowerCase() ?? "";
  const knownTypes: Record<string, string> = {
    avif: "image/avif", bmp: "image/bmp", gif: "image/gif", jpeg: "image/jpeg", jpg: "image/jpeg", png: "image/png", svg: "image/svg+xml", webp: "image/webp",
    csv: "text/csv", html: "text/html", json: "application/json", md: "text/markdown", pdf: "application/pdf", txt: "text/plain", xml: "application/xml", yaml: "application/yaml", yml: "application/yaml",
    doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", zip: "application/zip"
  };
  return knownTypes[extension] ?? "application/octet-stream";
}

function extensionForMime(mimeType: string): string {
  const extensions: Record<string, string> = {
    "image/avif": ".avif", "image/bmp": ".bmp", "image/gif": ".gif", "image/jpeg": ".jpg", "image/png": ".png", "image/svg+xml": ".svg", "image/webp": ".webp",
    "application/json": ".json", "application/pdf": ".pdf", "application/zip": ".zip", "text/csv": ".csv", "text/html": ".html", "text/markdown": ".md", "text/plain": ".txt", "text/xml": ".xml"
  };
  return extensions[mimeType] ?? "";
}

