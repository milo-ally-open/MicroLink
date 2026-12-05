export type AppLanguage = "zh-CN" | "ja" | "en";

export interface PersistedAppData {
  workspaces: unknown[];
  conversations: unknown[];
  userProfile: { name: string; avatar: string };
  language: AppLanguage;
}
