export type NotificationCategory = "permission" | "question" | "complete" | "failure";
export type NotificationSound = { mode: "default" } | { mode: "none" } | { mode: "custom"; path: string };
export interface DesktopNotificationPreferences {
  enabled: Record<NotificationCategory, boolean>;
  sound: NotificationSound;
}
