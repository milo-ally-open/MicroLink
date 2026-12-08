export type AppLanguage = "zh-CN" | "ja" | "en";

export interface PersistedAppData {
  workspaces: unknown[];
  conversations: unknown[];
  userProfile: { name: string; avatar: string };
  language: AppLanguage;
}

export type ApplicationDataCommand =
  | { type: "initialize"; data: PersistedAppData }
  | { type: "mutate-workspaces"; upsert: unknown[]; deleteIds: string[] }
  | { type: "mutate-conversations"; upsert: unknown[]; deleteIds: string[] }
  | { type: "set-user-profile"; userProfile: PersistedAppData["userProfile"] }
  | { type: "set-language"; language: AppLanguage };
