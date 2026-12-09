import type { AppLanguage } from "../../../../../../shared/contracts/application.ts";
import type { HarnessCapabilityProfile } from "../../../../../../shared/contracts/harness.ts";
import { getAgentPromptMessages, isDefaultAgentPrompt } from "../../../../../../shared/agentPromptI18n.ts";

export const DEFAULT_AGENT_PROMPTS: Record<HarnessCapabilityProfile, string> = {
  codex: getAgentPromptMessages("en").defaultAgentPrompt,
  deepseek: getAgentPromptMessages("en").defaultAgentPrompt
};

export function defaultPromptFor(profile: HarnessCapabilityProfile, language: AppLanguage = "en"): string {
  void profile;
  return getAgentPromptMessages(language).defaultAgentPrompt;
}

export function resolveAgentPrompt(
  template: string,
  values: { agent_name: string; agent_role: string; agent_description: string; workspace_folders: string; user_name: string },
  language: AppLanguage = "en"
): string {
  const messages = getAgentPromptMessages(language);
  const isBuiltInPrompt = isDefaultAgentPrompt(template);
  const selectedTemplate = isBuiltInPrompt ? messages.defaultAgentPrompt : template;
  const promptValues = { ...values, response_language: messages.responseLanguage };
  const resolved = selectedTemplate.replace(/\{\{(agent_name|agent_role|agent_description|workspace_folders|user_name|response_language)\}\}/g, (_match, key: keyof typeof promptValues) => promptValues[key]);
  return isBuiltInPrompt ? resolved : [resolved.trim(), messages.responseLanguageInstruction].filter(Boolean).join("\n\n");
}
