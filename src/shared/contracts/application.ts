export type AppLanguage = "zh-CN" | "ja" | "en";

export interface PersistedAppData {
  workspaces: unknown[];
  conversations: unknown[];
  userProfile: { name: string; avatar: string };
  language: AppLanguage;
}

/** Message kinds emitted by the chat UI and accepted by the persistence boundary. */
export const PERSISTED_CHAT_MESSAGE_KINDS = [
  "user", "assistant", "system", "activity", "workspace_mcp", "connection_check", "thinking", "turn_changes"
] as const;
export type PersistedChatMessageKind = typeof PERSISTED_CHAT_MESSAGE_KINDS[number];

export type ApplicationDataCommand =
  | { type: "initialize"; data: PersistedAppData }
  | { type: "mutate-workspaces"; upsert: unknown[]; deleteIds: string[] }
  | { type: "mutate-conversations"; upsert: unknown[]; deleteIds: string[] }
  | { type: "set-user-profile"; userProfile: PersistedAppData["userProfile"] }
  | { type: "set-language"; language: AppLanguage };
