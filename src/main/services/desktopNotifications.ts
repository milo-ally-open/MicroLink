import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import type { CoreEvent } from "../../shared/contracts/events";
import type { DesktopNotificationPreferences, NotificationCategory, NotificationSound } from "../../shared/contracts/notifications";
export type { DesktopNotificationPreferences, NotificationCategory, NotificationSound } from "../../shared/contracts/notifications";
export interface DesktopNotificationMessage {
  category: NotificationCategory;
  title: string;
  body: string;
  roomId: string;
  agentId: string;
  avatar?: string;
  sound: NotificationSound;
}
export interface NotificationAgentIdentity { name: string; avatar?: string; }

export const DEFAULT_NOTIFICATION_PREFERENCES: DesktopNotificationPreferences = {
  enabled: { permission: true, question: true, complete: true, failure: true },
  sound: { mode: "default" }
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function normalizeNotificationPreferences(value: unknown): DesktopNotificationPreferences {
  if (!isRecord(value)) return structuredClone(DEFAULT_NOTIFICATION_PREFERENCES);
  const enabled = isRecord(value.enabled) ? value.enabled : {};
  const rawSound = isRecord(value.sound) ? value.sound : {};
  const sound: NotificationSound = rawSound.mode === "custom" && typeof rawSound.path === "string" && rawSound.path.trim()
    ? { mode: "custom", path: rawSound.path }
    : rawSound.mode === "none" ? { mode: "none" } : { mode: "default" };
  return {
    enabled: {
      permission: enabled.permission !== false,
      question: enabled.question !== false,
      complete: enabled.complete !== false,
      failure: enabled.failure !== false
    },
    sound
  };
}

function contentText(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(contentText).join("");
  if (!isRecord(value)) return "";
  if (value.type === "text" && typeof value.text === "string") return value.text;
  if (value.type === "resource" && isRecord(value.resource) && typeof value.resource.text === "string") return value.resource.text;
  return "";
}

function compactReply(value: string): string {
  const compact = value.replace(/\s+/g, " ").trim();
  if (!compact) return "本轮没有文本回复，点击查看会话详情。";
  return compact.length > 240 ? `${compact.slice(0, 239).trimEnd()}…` : compact;
}

export function notificationForEvent(
  event: CoreEvent,
  sound: NotificationSound,
  identity: NotificationAgentIdentity = { name: "Agent" },
  reply = ""
): DesktopNotificationMessage | null {
  const agentName = identity.name.trim() || "Agent";
  const agent = { agentId: "agentId" in event ? event.agentId : "", avatar: identity.avatar, sound };
  switch (event.type) {
    case "permission_request":
      return { ...agent, category: "permission", title: `${agentName}: 需要权限审批`, body: "等待你审批一项操作。", roomId: event.roomId };
    case "question_request":
      return { ...agent, category: "question", title: `${agentName}: 等待你回复`, body: "会话中有一个问题需要你回答。", roomId: event.roomId };
    case "turn_complete":
      return { ...agent, category: "complete", title: agentName, body: compactReply(reply), roomId: event.roomId };
    case "agent_error":
      return { ...agent, category: "failure", title: `${agentName}: 执行遇到问题`, body: compactReply(event.message), roomId: event.roomId };
    default:
      return null;
  }
}

export class DesktopNotificationService {
  private preferences = structuredClone(DEFAULT_NOTIFICATION_PREFERENCES);
  private readonly settingsPath: string;
  private readonly notify: (message: DesktopNotificationMessage) => void;
  private readonly resolveAgent: (agentId: string) => NotificationAgentIdentity | undefined;
  private readonly assistantUpdates = new Map<string, { messageId?: string; text: string }>();

  constructor(settingsPath: string, notify: (message: DesktopNotificationMessage) => void, resolveAgent: (agentId: string) => NotificationAgentIdentity | undefined = () => undefined) {
    this.settingsPath = settingsPath;
    this.notify = notify;
    this.resolveAgent = resolveAgent;
  }

  async load(): Promise<DesktopNotificationPreferences> {
    try {
      this.preferences = normalizeNotificationPreferences(JSON.parse(await readFile(this.settingsPath, "utf8")) as unknown);
    } catch { this.preferences = structuredClone(DEFAULT_NOTIFICATION_PREFERENCES); }
    return this.getPreferences();
  }

  getPreferences(): DesktopNotificationPreferences {
    return structuredClone(this.preferences);
  }

  async update(patch: { enabled?: Partial<Record<NotificationCategory, boolean>>; sound?: NotificationSound }): Promise<DesktopNotificationPreferences> {
    this.preferences = normalizeNotificationPreferences({
      enabled: { ...this.preferences.enabled, ...(patch.enabled ?? {}) },
      sound: patch.sound ?? this.preferences.sound
    });
    await mkdir(path.dirname(this.settingsPath), { recursive: true });
    await writeFile(this.settingsPath, JSON.stringify(this.preferences, null, 2), "utf8");
    return this.getPreferences();
  }

  handle(event: CoreEvent, appIsHidden: boolean): void {
    if (event.type === "session_update" && event.update.kind === "message") {
      const key = `${event.roomId}\0${event.agentId}`;
      const previous = this.assistantUpdates.get(key);
      const messageId = event.update.messageId;
      const base = previous && (messageId === undefined || previous.messageId === messageId) ? previous.text : "";
      const chunk = contentText(event.update.content);
      this.assistantUpdates.set(key, { messageId, text: event.update.mode === "replace" ? chunk : base + chunk });
      return;
    }
    const replyKey = event.type === "turn_complete" ? `${event.roomId}\0${event.agentId}` : "";
    const reply = replyKey ? this.assistantUpdates.get(replyKey)?.text ?? "" : "";
    if (replyKey) this.assistantUpdates.delete(replyKey);
    if (!appIsHidden) return;
    const identity = "agentId" in event ? this.resolveAgent(event.agentId) : undefined;
    const message = notificationForEvent(event, this.preferences.sound, identity, reply);
    if (!message || !this.preferences.enabled[message.category]) return;
    this.notify(message);
  }
}
