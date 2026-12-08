import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import type { CoreEvent } from "../../shared/contracts/events";

export type NotificationCategory = "permission" | "question" | "complete" | "failure";
export type NotificationSound = { mode: "default" } | { mode: "none" } | { mode: "custom"; path: string };
export interface DesktopNotificationPreferences {
  enabled: Record<NotificationCategory, boolean>;
  sound: NotificationSound;
}
export interface DesktopNotificationMessage {
  category: NotificationCategory;
  title: string;
  body: string;
  roomId: string;
  sound: NotificationSound;
}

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

export function notificationForEvent(event: CoreEvent, sound: NotificationSound): DesktopNotificationMessage | null {
  switch (event.type) {
    case "permission_request":
      return { category: "permission", title: "需要权限审批", body: "Agent 正在等待你审批一项操作。", roomId: event.roomId, sound };
    case "question_request":
      return { category: "question", title: "Agent 正在等你回复", body: "会话中有一个问题需要你回答。", roomId: event.roomId, sound };
    case "turn_complete":
      return { category: "complete", title: "任务已完成", body: "Agent 已完成当前回合。", roomId: event.roomId, sound };
    case "agent_error":
      return { category: "failure", title: "任务遇到问题", body: "Agent 运行失败，点击查看会话详情。", roomId: event.roomId, sound };
    default:
      return null;
  }
}

export class DesktopNotificationService {
  private preferences = structuredClone(DEFAULT_NOTIFICATION_PREFERENCES);
  private readonly settingsPath: string;
  private readonly notify: (message: DesktopNotificationMessage) => void;

  constructor(settingsPath: string, notify: (message: DesktopNotificationMessage) => void) {
    this.settingsPath = settingsPath;
    this.notify = notify;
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
    if (!appIsHidden) return;
    const message = notificationForEvent(event, this.preferences.sound);
    if (!message || !this.preferences.enabled[message.category]) return;
    this.notify(message);
  }
}
