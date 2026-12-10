import { Children, isValidElement, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentPropsWithoutRef, type ReactNode } from "react";
import { ArrowDown, Check, ChevronDown, ChevronRight, Copy, FileImage, LoaderCircle, Square, Wrench, WrapText } from "lucide-react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import rehypeHighlight from "rehype-highlight";
import "katex/dist/katex.min.css";
import "highlight.js/styles/github-dark.css";
import type { AgentConfiguration, AgentId } from "@shared/contracts/agent";
import type { Conversation, ChatMessage, UserProfile } from "../model";
import type { TurnChangedFile } from "../workspaceTurnDiff";
import { agentName, compactToolOutput, formatTime } from "../model";
import { getGreetingMessage } from "../greetings";
import { AgentAvatar, UserAvatar } from "./AgentAvatar";
import { FileTypeIcon } from "./FileTypeIcon";
import { MarkdownImage, MarkdownLink, normalizeMarkdownPaths, safeUrlTransform } from "./MarkdownMedia";
import { useI18n } from "../i18n";
import { isWorkspaceTodoOutput } from "../agentToolOutput";
import { groupToolActivities } from "../messageActivityGroups";
import { WorkspaceMcpOperationCard } from "./WorkspaceMcpOperationCard";
import { TurnChangesCard } from "./TurnChanges";

interface Props {
  conversation: Conversation;
  agents: AgentConfiguration[];
  userProfile: UserProfile;
  onToast: (text: string) => void;
  onOpenWorkspaceFile: (path: string, preferredWorkspaceId?: string, displayName?: string) => void;
  onOpenInExplorer: (path: string, preferredWorkspaceId?: string) => void;
  onOpenWebLink: (url: string) => void;
  onViewChanges: (message: ChatMessage, file?: TurnChangedFile) => void;
  busyAgents: AgentId[];
  onStopAgent: (id: AgentId) => void;
  /** An interactive element (a Harness question) that belongs at the end of the chat. */
  trailing?: ReactNode;
  trailingKey?: string;
}

export function MessageList({ conversation, agents, userProfile, onToast, onOpenWorkspaceFile, onOpenInExplorer, onOpenWebLink, onViewChanges, busyAgents, onStopAgent, trailing, trailingKey }: Props) {
  const { t, language } = useI18n();
  const [limit, setLimit] = useState(60);
  const [showJump, setShowJump] = useState(false);
  const viewportRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const previousRender = useRef({ roomId: conversation.id, count: conversation.messages.length });
  const greeting = useMemo(() => getGreetingMessage(language), [language, conversation.id]);
  const [welcomeNameArt] = useState(() => Math.floor(Math.random() * 4));
  const visibleMessages = conversation.messages;
  const rendered = visibleMessages.slice(-limit);
  const renderedUnits = groupToolActivities(
    rendered,
    (message) => !message.mcpPresentation && (message.kind === "activity" || message.kind === "workspace_mcp") && (message.id.startsWith("tool:") || Boolean(message.workspaceMcp)),
    (message) => !(message.kind === "activity" && isWorkspaceMcpActivity(message) && !message.workspaceMcp)
  );

  useEffect(() => setLimit(60), [conversation.id]);
  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    const changedConversation = previousRender.current.roomId !== conversation.id;
    if (changedConversation) {
      stickToBottom.current = true;
      setShowJump(false);
    }
    if (!viewport || !stickToBottom.current) return;
    const isNewMessage = !changedConversation && visibleMessages.length > previousRender.current.count;
    previousRender.current = { roomId: conversation.id, count: visibleMessages.length };
    if (isNewMessage) viewport.scrollTo({ top: viewport.scrollHeight, behavior: "smooth" });
    else viewport.scrollTop = viewport.scrollHeight;
  }, [conversation.id, visibleMessages.length, rendered.at(-1)?.text, trailingKey]);

  const loadOlder = () => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const previousHeight = viewport.scrollHeight;
    stickToBottom.current = false;
    setLimit((count) => Math.min(count + 50, visibleMessages.length));
    requestAnimationFrame(() => { viewport.scrollTop += viewport.scrollHeight - previousHeight; });
  };

  const handleScroll = () => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const distance = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;
    stickToBottom.current = distance < 110;
    setShowJump(distance > 360);
  };

  const jumpToLatest = () => {
    stickToBottom.current = true;
    viewportRef.current?.scrollTo({ top: viewportRef.current.scrollHeight, behavior: "smooth" });
  };

  return (
    <section className="messages-region" aria-label={t("chatMessages")}>
      <div className="messages-viewport" ref={viewportRef} onScroll={handleScroll}>
        <div className="messages-inner">
          {visibleMessages.length > limit && (
            <button className="load-older" onClick={loadOlder}><ChevronDown size={14} />{t("loadOlder")}</button>
          )}
          {visibleMessages.length === 0 ? (
            <div className="welcome-state" aria-live="polite">
              <div className="welcome-greeting">
                <h1 className={`welcome-user-name welcome-user-name-art-${welcomeNameArt}`}>{userProfile.name.trim() || (language === "en" ? "You" : language === "ja" ? "あなた" : "你")}</h1>
                <h2 className="welcome-question">{greeting}</h2>
              </div>
              <p>{t("welcomeSubheading")}</p>
            </div>
          ) : (
            <div className="message-stack" key={conversation.id}>
              {renderedUnits.map((unit) => unit.type === "activity_group"
                ? <ActivityGroup key={unit.id} messages={unit.messages} agentId={unit.agentId} agents={agents} />
                : <MessageRow key={unit.id} message={unit.message} workspaceId={conversation.workspaceId} agents={agents} userProfile={userProfile} onToast={onToast} onOpenWorkspaceFile={onOpenWorkspaceFile} onOpenInExplorer={onOpenInExplorer} onOpenWebLink={onOpenWebLink} onViewChanges={onViewChanges} busyAgents={busyAgents} onStopAgent={onStopAgent} />)}
            </div>
          )}
          {trailing}
        </div>
      </div>
      {showJump && <button className="jump-latest" onClick={jumpToLatest}><ArrowDown size={14} />{t("jumpLatest")}</button>}
    </section>
  );
}

function MessageRow({ message, workspaceId, agents, userProfile, onToast, onOpenWorkspaceFile, onOpenInExplorer, onOpenWebLink, onViewChanges, busyAgents, onStopAgent }: { message: ChatMessage; workspaceId: string; agents: AgentConfiguration[]; userProfile: UserProfile; onToast: (text: string) => void; onOpenWorkspaceFile: (path: string, preferredWorkspaceId?: string, displayName?: string) => void; onOpenInExplorer: (path: string, preferredWorkspaceId?: string) => void; onOpenWebLink: (url: string) => void; onViewChanges: (message: ChatMessage, file?: TurnChangedFile) => void; busyAgents: AgentId[]; onStopAgent: (id: AgentId) => void }) {
  const { t } = useI18n();
  const markdownActions = useRef({ onToast, onOpenWorkspaceFile, onOpenInExplorer, onOpenWebLink });
  useLayoutEffect(() => {
    markdownActions.current = { onToast, onOpenWorkspaceFile, onOpenInExplorer, onOpenWebLink };
  }, [onToast, onOpenWorkspaceFile, onOpenInExplorer, onOpenWebLink]);
  const stableToast = useCallback((text: string) => markdownActions.current.onToast(text), []);
  const stableOpenWorkspaceFile = useCallback((path: string, displayName?: string) => markdownActions.current.onOpenWorkspaceFile(path, workspaceId, displayName), [workspaceId]);
  const stableOpenInExplorer = useCallback((path: string) => markdownActions.current.onOpenInExplorer(path, workspaceId), [workspaceId]);
  const stableOpenWebLink = useCallback((url: string) => markdownActions.current.onOpenWebLink(url), []);
  const markdownComponents = useMemo<Components>(() => ({
    pre: (props) => <CodeBlock {...props} onToast={stableToast} />,
    a: (props) => <MarkdownLink {...props} onToast={stableToast} onOpenWorkspaceFile={stableOpenWorkspaceFile} onOpenInExplorer={stableOpenInExplorer} onOpenWebLink={stableOpenWebLink} />,
    img: (props) => <MarkdownImage {...props} onToast={stableToast} />
  }), [stableOpenWorkspaceFile, stableOpenInExplorer, stableOpenWebLink, stableToast]);
  if (message.kind === "system") {
    const agent = message.agentId ? agents.find((item) => item.id === message.agentId) : undefined;
    return <div className="system-message"><span className="system-line" />{agent && <AgentAvatar agent={agent} className="system-avatar" />}<span className="system-message-text">{message.text}</span><span className="system-line" /></div>;
  }

  if (message.kind === "connection_check") {
    const agentId = message.agentId ?? "codex";
    const agent = agents.find((item) => item.id === agentId) ?? { id: agentId, harnessId: "codex", harnessName: "Agent", name: agentName(agentId), avatar: "" };
    const checking = message.state === "checking";
    const succeeded = message.state === "succeeded";
    return <div className={`connection-check is-${message.state ?? "checking"}`} role={message.state === "failed" ? "alert" : "status"} aria-live="polite">
      <AgentAvatar agent={agent} className="connection-check-avatar" />
      <div className="connection-check-copy"><b>{message.text}</b>{message.detail && <span>{message.detail}</span>}</div>
      {checking ? <LoaderCircle className="connection-check-icon is-spinning" size={16} /> : succeeded ? <Check className="connection-check-icon" size={16} /> : <span className="connection-check-error-mark">!</span>}
    </div>;
  }
  if (message.kind === "thinking") {
    const agentId = message.agentId ?? "codex";
    const agent = agents.find((item) => item.id === agentId) ?? { id: agentId, harnessId: "codex", harnessName: "Agent", name: agentName(agentId), avatar: "" };
    const isBusy = busyAgents.includes(agentId);
    return <div className={`thinking-message${message.state === "settling" ? " is-settling" : ""}`} aria-live="polite">
      <AgentAvatar agent={agent} className="thinking-avatar" />
      <span className="thinking-agent-name">{agent.name}</span><span className="thinking-pulse" aria-hidden="true" /><span>{t("agentThinking")}</span>
      {isBusy && <button type="button" className="thinking-stop" title={t("stopAgentTask", { name: agent.name })} aria-label={t("stopAgentTask", { name: agent.name })} onClick={() => onStopAgent(agentId)}><Square size={11} fill="currentColor" /></button>}
    </div>;
  }

  if (message.kind === "turn_changes" && message.turnChanges?.length) {
    return <div className="turn-changes-message"><TurnChangesCard files={message.turnChanges} onOpen={() => onViewChanges(message)} onOpenFile={(file) => onViewChanges(message, file)} /></div>;
  }

  if (message.kind === "activity") {
    return <ActivityMessage message={message} agents={agents} />;
  }
  if (message.kind === "workspace_mcp" && message.workspaceMcp) {
    if (message.mcpPresentation === "send_message" && message.workspaceMcp.toolId === "send_message") {
      return <WorkspaceMcpOperationCard operation={message.workspaceMcp} agents={agents} />;
    }
    return <ActivityMessage message={{ ...message, kind: "activity", title: message.workspaceMcp.toolId }} agents={agents} />;
  }

  const isUser = message.kind === "user";
  const agentId = message.agentId ?? "codex";
  const agent = agents.find((item) => item.id === agentId) ?? { id: agentId, harnessId: "codex", harnessName: "Agent", name: agentName(agentId), avatar: "" };
  return (
    <article className={`message-row ${isUser ? "is-user" : "is-agent"}`}>
      {!isUser && <AgentAvatar agent={agent} className="message-avatar" />}
      <div className="message-content">
        <div className="message-meta">
          <b>{isUser ? userProfile.name : agent.name}</b>
          <time>{formatTime(message.createdAt)}</time>
          {message.state !== "streaming" && message.text && <CopyButton text={message.text} onToast={onToast} className="message-copy" idleTitle={t("copyMessage")} copiedTitle={t("copiedMessage")} successToast={t("messageCopied")} />}
        </div>
        {(message.text || message.attachments?.length) ? <div className={`message-bubble ${isUser ? "user-bubble" : "agent-bubble"}`}>
          {message.attachments?.length ? <div className="message-attachment-list">{message.attachments.map((attachment, index) => attachment.kind === "image"
            ? <ImageAttachment key={`${attachment.path}-${index}`} attachment={attachment} />
            : <div className="message-file-attachment" key={`${attachment.path}-${index}`}><FileTypeIcon fileName={attachment.name} /><span>{attachment.name}</span></div>)}</div> : null}
          {message.text ? <div className="markdown-body"><ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[[rehypeKatex, { throwOnError: false }], rehypeHighlight]} urlTransform={safeUrlTransform} components={markdownComponents}>{normalizeMarkdownPaths(message.text)}</ReactMarkdown></div> : null}
        </div> : null}
      </div>
      {isUser && <UserAvatar profile={userProfile} className="message-avatar user-avatar" />}
    </article>
  );
}

function ImageAttachment({ attachment }: { attachment: NonNullable<ChatMessage["attachments"]>[number] }) {
  const { t } = useI18n();
  const [previewUrl, setPreviewUrl] = useState(attachment.previewUrl ?? "");
  const [loading, setLoading] = useState(!attachment.previewUrl);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const imageRef = useRef<HTMLImageElement>(null);
  const resetTimer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(resetTimer.current), []);

  useEffect(() => {
    let active = true;
    if (attachment.previewUrl) {
      setPreviewUrl(attachment.previewUrl);
      setLoading(false);
      setFailed(false);
      return () => { active = false; };
    }
    setLoading(true);
    setFailed(false);
    let retryTimer = 0;
    const loadPreview = async (attempt = 0) => {
      try {
        const url = await window.vibestudio.generatedImagePreview(attachment.path);
        if (!active) return;
        if (url) {
          setPreviewUrl(url);
          setLoading(false);
          return;
        }
        if (attempt < 5) {
          retryTimer = window.setTimeout(() => void loadPreview(attempt + 1), 400);
          return;
        }
      } catch { /* Retry briefly in case the image file is still being flushed. */ }
      if (!active) return;
      setPreviewUrl("");
      setLoading(false);
      setFailed(true);
    };
    void loadPreview();
    return () => { active = false; window.clearTimeout(retryTimer); };
  }, [attachment.path, attachment.previewUrl]);

  return (
    <figure className="message-image-attachment">
      <div className={`message-image-frame${loading ? " is-loading" : ""}${failed ? " is-unavailable" : ""}`}>
        {previewUrl && !failed
          ? <>
            <img ref={imageRef} className="message-image" crossOrigin="anonymous" referrerPolicy="no-referrer" src={previewUrl} alt={attachment.name} onError={() => { setPreviewUrl(""); setFailed(true); setLoading(false); }} />
            <button
              type="button"
              className={"message-image-copy" + (copied ? " is-copied" : "") + (copyFailed ? " is-copy-failed" : "")}
              title={copied ? t("copiedImage") : copyFailed ? t("copyFailed") : t("copyImage")}
              aria-label={copied ? t("copiedImage") : copyFailed ? t("copyFailed") : t("copyImage")}
              onClick={async () => {
                try {
                  if (previewUrl.startsWith("vibestudio-image://")) {
                    await window.vibestudio.copyGeneratedImage(attachment.path);
                    setCopied(true);
                    setCopyFailed(false);
                    window.clearTimeout(resetTimer.current);
                    resetTimer.current = window.setTimeout(() => setCopied(false), 1400);
                    return;
                  }
                  const image = imageRef.current;
                  if (!image?.complete || !image.naturalWidth || !image.naturalHeight) throw new Error("Image is not ready");
                  const canvas = document.createElement("canvas");
                  canvas.width = image.naturalWidth;
                  canvas.height = image.naturalHeight;
                  const context = canvas.getContext("2d");
                  if (!context) throw new Error("Canvas is unavailable");
                  context.drawImage(image, 0, 0);
                  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
                  if (!blob || !navigator.clipboard?.write || typeof ClipboardItem === "undefined") throw new Error("Image clipboard is unavailable");
                  await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
                  setCopied(true);
                  setCopyFailed(false);
                  window.clearTimeout(resetTimer.current);
                  resetTimer.current = window.setTimeout(() => setCopied(false), 1400);
                } catch {
                  setCopied(false);
                  setCopyFailed(true);
                  window.clearTimeout(resetTimer.current);
                  resetTimer.current = window.setTimeout(() => setCopyFailed(false), 1800);
                }
              }}
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
            </button>
          </>
          : loading ? <LoaderCircle className="message-image-loader" size={20} /> : <FileImage size={20} />}
      </div>
      <figcaption>{attachment.name}</figcaption>
    </figure>
  );
}

function ActivityMessage({ message, agents }: { message: ChatMessage; agents: AgentConfiguration[] }) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const done = message.state === "completed" || message.state === "complete" || message.state === "done";
  const failed = message.state === "error" || message.state === "failed";
  const cancelled = message.state === "cancelled" || message.state === "canceled";
  const working = ["pending", "in_progress", "running", "started", "working"].includes(message.state || "");
  const status = working ? t("inProgress") : failed ? t("failed") : cancelled ? t("cancelled") : done ? t("completed") : message.state || t("record");
  const detail = compactToolOutput(message.detail || message.text || t("noToolDetails"));
  const preview = activityPreview(message, t);
  const displayTitle = activityDisplayTitle(message, t);
  const agentId = message.agentId ?? "codex";
  const agent = agents.find((item) => item.id === agentId) ?? { id: agentId, harnessId: "codex", harnessName: "Agent", name: agentName(agentId), avatar: "" };
  return (
    <div className={`activity-card ${expanded ? "is-expanded" : ""}`}>
      <button type="button" className="activity-trigger" aria-expanded={expanded} onClick={() => setExpanded((current) => !current)}>
        <span className={`activity-icon ${done ? "is-done" : ""} ${failed ? "is-failed" : ""}`}>{working ? <LoaderCircle className="activity-spinner" size={14} /> : done ? <Check size={14} /> : <Wrench size={14} />}</span>
        <AgentAvatar agent={agent} className="activity-agent-mark" />
        <span className="activity-copy"><span className="activity-heading"><b>{displayTitle || t("unknownTool")}</b><small>{agentName(message.agentId, agents)} · {status} · {formatTime(message.createdAt)}</small></span>{preview && <span className="activity-preview">{preview}</span>}</span>
        {expanded ? <ChevronDown className="activity-chevron" size={14} /> : <ChevronRight className="activity-chevron" size={14} />}
      </button>
      {expanded && <pre className="activity-detail">{detail}</pre>}
    </div>
  );
}

function ActivityGroup({ messages, agentId, agents }: { messages: ChatMessage[]; agentId: string; agents: AgentConfiguration[] }) {
  const { t } = useI18n();
  const running = messages.some((message) => isActivityInProgress(message));
  const failed = messages.some((message) => ["error", "failed", "rejected"].includes(message.state || ""));
  const cancelled = !failed && messages.some((message) => ["cancelled", "canceled"].includes(message.state || ""));
  const status = running ? t("inProgress") : failed ? t("failed") : cancelled ? t("cancelled") : t("completed");
  const [expanded, setExpanded] = useState(false);
  const agent = agents.find((item) => item.id === agentId) ?? { id: agentId, harnessId: "codex", harnessName: "Agent", name: agentName(agentId), avatar: "" };
  const latest = messages[messages.length - 1];

  return (
    <section className={`activity-stack${expanded ? " is-expanded" : ""}`}>
      <button type="button" className="activity-stack-trigger" aria-expanded={expanded} onClick={() => setExpanded((current) => !current)}>
        <span className={`activity-icon ${running ? "" : "is-done"} ${failed ? "is-failed" : ""}`}>{running ? <LoaderCircle className="activity-spinner" size={14} /> : failed ? <Wrench size={14} /> : <Check size={14} />}</span>
        <AgentAvatar agent={agent} className="activity-agent-mark" />
        <span className="activity-stack-copy"><b>{running ? t("activityStepsRunning", { count: messages.length }) : t("activitySteps", { count: messages.length })}</b><small>{agent.name} · {status} · {formatTime(latest.createdAt)}</small></span>
        {expanded ? <ChevronDown className="activity-chevron" size={14} /> : <ChevronRight className="activity-chevron" size={14} />}
      </button>
      {expanded && <div className="activity-stack-body">{messages.map((message) => <ActivityMessage key={message.id} message={message} agents={agents} />)}</div>}
    </section>
  );
}

function isActivityInProgress(message: ChatMessage): boolean {
  return ["pending", "in_progress", "running", "started", "working"].includes(message.state || "");
}

function activityDisplayTitle(message: ChatMessage, t: (key: string, values?: Record<string, string | number>) => string): string {
  const title = message.title?.trim() ?? "";
  const oldUnnamedTitle = /^(?:未命名工具|unnamed tool|名前のないツール)\s*[·.]\s*/i.test(title);
  const incorrectExecGuess = /:exec-[a-z\d-]+$/i.test(message.id) && /^(?:工具|tool|ツール)\s*[·.]\s*(?:命令执行|command execution|コマンド実行)$/i.test(title);
  const unknownTitle = /^(?:未知工具|unknown tool|unknown_tool|不明なツール)$/i.test(title);
  if (!title || oldUnnamedTitle || incorrectExecGuess || unknownTitle) return t("unknownTool");

  // Older persisted activity records may contain UI labels; show the MCP tool
  // identifiers consistently instead of localizing tool-call names.
  const legacyToolNames: Record<string, string> = {
    "查看协作成员": "list_agents", "List collaborators": "list_agents", "メンバーを表示": "list_agents",
    "发送协作消息": "send_message", "Send collaboration message": "send_message", "協力メッセージを送信": "send_message",
    "向用户提问": "ask_user_question", "Ask the user": "ask_user_question", "ユーザーに質問": "ask_user_question"
  };
  return legacyToolNames[title] ?? title;
}

function isWorkspaceMcpActivity(message: ChatMessage): boolean {
  const title = message.title?.trim() ?? "";
  if (/workspace_todo_|workspace_remote_|list_agents|send_message|ask_user_question/.test(title)) return true;
  const output = message.traceOutput ?? message.traceContent;
  if (isWorkspaceTodoOutput(output)) return true;
  return ["发送协作消息", "Send collaboration message", "協力メッセージを送信", "向用户提问", "Ask the user", "ユーザーに質問"].includes(title);
}

function activityPreview(message: ChatMessage, t: (key: string, values?: Record<string, string | number>) => string): string {
  const input = summarizeToolInput(message.traceInput);
  if (input) return `${t("traceInput")}: ${input}`;
  const output = summarizeToolOutput(message.traceOutput ?? message.traceContent);
  return output ? `${t(message.traceOutput ? "traceOutput" : "traceContent")}: ${output}` : "";
}

function summarizeToolInput(input?: string): string {
  if (!input) return "";
  try {
    const value: unknown = JSON.parse(input);
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const record = value as Record<string, unknown>;
      for (const key of ["command", "cmd", "script", "path", "file_path", "filePath", "url", "query", "pattern", "action", "target_agent_id", "targetAgentId", "question", "title", "todo_id", "todoId", "limit"]) {
        const entry = record[key];
        if (typeof entry === "string" && entry.trim()) return compactToolOutput(entry.replace(/\s+/g, " ").trim(), 140);
        if (typeof entry === "number") return `${key}: ${entry}`;
      }
    }
  } catch { /* Display a compact plain-text input when it is not JSON. */ }
  return compactToolOutput(input.replace(/\s+/g, " ").trim(), 140);
}

function summarizeToolOutput(output?: string): string {
  if (!output) return "";
  const extract = (value: unknown, depth = 0): string => {
    if (depth > 5 || value == null) return "";
    if (typeof value === "string") {
      try { return extract(JSON.parse(value), depth + 1); }
      catch { return value; }
    }
    if (Array.isArray(value)) return value.map((entry) => extract(entry, depth + 1)).find(Boolean) ?? "";
    if (typeof value !== "object") return String(value);
    const record = value as Record<string, unknown>;
    if (typeof record.text === "string") return record.text;
    for (const key of ["content", "result", "structuredContent", "output", "stdout", "stderr", "error", "message", "data"]) {
      const summary = extract(record[key], depth + 1);
      if (summary) return summary;
    }
    return "";
  };
  const summary = extract(output);
  return compactToolOutput((summary || output).replace(/\s+/g, " ").trim(), 140);
}


function CopyButton({ text, onToast, className, idleTitle, copiedTitle, successToast }: {
  text: string;
  onToast: (text: string) => void;
  className: string;
  idleTitle: string;
  copiedTitle: string;
  successToast: string;
}) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const resetTimer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(resetTimer.current), []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      onToast(successToast);
      window.clearTimeout(resetTimer.current);
      resetTimer.current = window.setTimeout(() => setCopied(false), 1400);
    } catch {
      setCopied(false);
      onToast(t("copyFailed"));
    }
  };

  return (
    <button type="button" className={`${className}${copied ? " is-copied" : ""}`} onClick={() => void copy()} title={copied ? copiedTitle : idleTitle} aria-label={copied ? copiedTitle : idleTitle}>
      {copied ? <Check size={12} /> : <Copy size={12} />}
    </button>
  );
}

function CodeBlock({ children, onToast }: ComponentPropsWithoutRef<"pre"> & { onToast: (text: string) => void }) {
  const { t } = useI18n();
  const codeElement = Children.toArray(children).find(isValidElement);
  const codeProps = codeElement?.props as { className?: string; children?: ReactNode } | undefined;
  const code = codeProps ? getCodeText(codeProps.children) : getCodeText(children);
  const language = codeProps?.className?.match(/language-([\w+-]+)/)?.[1] ?? "plain text";
  const [wrap, setWrap] = useState(false);

  return (
    <section className={`code-block ${wrap ? "is-wrapped" : ""}`}>
      <header className="code-block-header">
        <span>{language}</span>
        <div className="code-block-actions">
          <button type="button" className={wrap ? "is-active" : ""} onClick={() => setWrap((current) => !current)} aria-pressed={wrap} title={wrap ? t("disableAutoWrap") : t("autoWrap")} aria-label={wrap ? t("disableAutoWrap") : t("autoWrap")}><WrapText size={14} /></button>
          <CopyButton text={code} onToast={onToast} className="code-copy-button" idleTitle={t("copyCode")} copiedTitle={t("copiedCode")} successToast={t("codeCopied")} />
        </div>
      </header>
      <pre>{children}</pre>
    </section>
  );
}

function getCodeText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(getCodeText).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) return getCodeText(node.props.children);
  return "";
}
