import type { AgentId } from "../../../shared/contracts/agent";
import type { AppLanguage } from "../../../shared/contracts/application";
import { formatAgentPrompt, getAgentPromptMessages } from "../../../shared/agentPromptI18n.ts";
import type { ConversationMember } from "./ConversationApplicationService";

/** Build the localized workspace roster shared by normal turns and Agent relays. */
export function withWorkspaceRoster(
  text: string,
  members: readonly ConversationMember[],
  currentAgentId: AgentId,
  workspaceName: string,
  language: AppLanguage
): string {
  if (!members.length) return text;
  const prompts = getAgentPromptMessages(language).workspaceRoster;
  const safeWorkspaceName = workspaceName.trim().replace(/[\r\n]+/g, " ").slice(0, 100);
  const roster = [
    prompts.header,
    ...(safeWorkspaceName ? [formatAgentPrompt(prompts.workspace, { name: safeWorkspaceName })] : []),
    ...members.map((member) => formatAgentPrompt(prompts.member, {
      name: member.name.replace(/[\r\n]+/g, " ").slice(0, 100),
      id: member.id,
      current: member.id === currentAgentId ? prompts.currentAgent : ""
    })),
    prompts.instruction
  ].join("\n");
  return text ? `${roster}\n\n${prompts.task}\n${text}` : roster;
}
