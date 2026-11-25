import { Children, isValidElement, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentPropsWithoutRef, type ReactNode } from "react";
import { ArrowDown, Check, ChevronDown, ChevronRight, CircleCheck, Copy, FileImage, FileText, LoaderCircle, Wrench, WrapText } from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import rehypeHighlight from "rehype-highlight";
import "katex/dist/katex.min.css";
import "highlight.js/styles/github-dark.css";
import type { AgentConfiguration } from "@shared/types";
import type { Conversation, ChatMessage, UserProfile } from "../model";
import { agentName, compactToolOutput, formatTime } from "../model";
import { getGreeting } from "../greetings";
import { AgentAvatar, UserAvatar } from "./AgentAvatar";
import { AgentBrandLogo } from "./AgentBrandLogo";
import { MarkdownImage, MarkdownLink, normalizeMarkdownPaths, safeUrlTransform } from "./MarkdownMedia";
import brandMarkUrl from "../assets/brand-mark.png";
import { useI18n } from "../i18n";

interface Props {
  conversation: Conversation;
  agents: AgentConfiguration[];
  userProfile: UserProfile;
  onToast: (text: string) => void;
  /** An interactive element (a Harness question) that belongs at the end of the chat. */
  trailing?: ReactNode;
  trailingKey?: string;
}

export function MessageList({ conversation, agents, userProfile, onToast, trailing, trailingKey }: Props) {
  const { t, language } = useI18n();
  const [limit, setLimit] = useState(60);
  const [showJump, setShowJump] = useState(false);
  const viewportRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const previousRender = useRef({ roomId: conversation.id, count: conversation.messages.length });
  const greeting = useMemo(() => getGreeting(userProfile.name, language), [userProfile.name, language]);
  const visibleMessages = conversation.messages;
  const rendered = visibleMessages.slice(-limit);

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
              <div className="welcome-greeting"><img className="welcome-brand-mark" src={brandMarkUrl} alt="MicroLink" /><h1>{greeting}</h1></div>
              <p>{t("welcomeSubheading")}</p>
            </div>
          ) : (
            <div className="message-stack" key={conversation.id}>
              {rendered.map((message) => <MessageRow key={message.id} message={message} agents={agents} userProfile={userProfile} onToast={onToast} />)}
            </div>
          )}
          {trailing}
        </div>
      </div>
      {showJump && <button className="jump-latest" onClick={jumpToLatest}><ArrowDown size={14} />{t("jumpLatest")}</button>}
    </section>
  );
}

function MessageRow({ message, agents, userProfile, onToast }: { message: ChatMessage; agents: AgentConfiguration[]; userProfile: UserProfile; onToast: (text: string) => void }) {
  const { t } = useI18n();
  if (message.kind === "system") {
    return <div className="system-message"><span className="system-line" />{message.agentId && <VendorMark agentId={message.agentId} agents={agents} />}<span className="system-message-text">{message.text}</span><span className="system-line" /></div>;
  }

  if (message.kind === "activity") {
    return <ActivityMessage message={message} agents={agents} />;
  }

  const isUser = message.kind === "user";
  const agentId = message.agentId ?? "codex";
  const agent = agents.find((item) => item.id === agentId) ?? { id: agentId, harnessId: "generic", harnessName: "Agent", name: agentName(agentId), avatar: "" };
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
            : <div className="message-file-attachment" key={`${attachment.path}-${index}`}>{<FileText size={18} />}<span>{attachment.name}</span></div>)}</div> : null}
          {message.text ? <div className="markdown-body"><ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[[rehypeKatex, { throwOnError: false }], rehypeHighlight]} urlTransform={safeUrlTransform} components={{ pre: (props) => <CodeBlock {...props} onToast={onToast} />, a: (props) => <MarkdownLink {...props} onToast={onToast} />, img: (props) => <MarkdownImage {...props} onToast={onToast} /> }}>{normalizeMarkdownPaths(message.text)}</ReactMarkdown></div> : null}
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
        const url = await window.microlink.generatedImagePreview(attachment.path);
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
                  if (previewUrl.startsWith("microlink-image://")) {
                    await window.microlink.copyGeneratedImage(attachment.path);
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
  const agentId = message.agentId ?? "codex";
  const agent = agents.find((item) => item.id === agentId) ?? { id: agentId, harnessId: "generic", harnessName: "Agent", name: agentName(agentId), avatar: "" };
  return (
    <div className={`activity-card ${expanded ? "is-expanded" : ""}`}>
      <button type="button" className="activity-trigger" aria-expanded={expanded} onClick={() => setExpanded((current) => !current)}>
        <span className={`activity-icon ${done ? "is-done" : ""} ${failed ? "is-failed" : ""}`}>{working ? <LoaderCircle className="activity-spinner" size={14} /> : done ? <CircleCheck size={15} /> : <Wrench size={14} />}</span>
        <AgentAvatar agent={agent} className="activity-agent-mark" />
        <span className="activity-copy"><b>{message.title || t("unknownTool")}</b><small>{agentName(message.agentId, agents)} · {status} · {formatTime(message.createdAt)}</small></span>
        {expanded ? <ChevronDown className="activity-chevron" size={14} /> : <ChevronRight className="activity-chevron" size={14} />}
      </button>
      {expanded && <pre className="activity-detail">{detail}</pre>}
    </div>
  );
}

function VendorMark({ agentId, agents, className = "message-vendor-mark" }: { agentId: string; agents: AgentConfiguration[]; className?: string }) {
  const agent = agents.find((candidate) => candidate.id === agentId);
  return <span className={className} title={agent?.harnessName ?? agentId}><AgentBrandLogo harnessId={agent?.harnessId ?? "generic"} name={agent?.harnessName} /></span>;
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
