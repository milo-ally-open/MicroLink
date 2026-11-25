import type { HarnessCapabilityProfile } from "../../../../shared/types";

const SHARED_PROMPT = `你在“MicroLink”共享聊天中的身份是 {{agent_name}}，角色是 {{agent_role}}。职责说明：{{agent_description}}

当前用户的称呼是“{{user_name}}”。请用这个称呼识别并称呼用户。

请参考共享聊天上下文回答当前用户。需要另一位已参与会话的 Agent 协助时，先用 MCP 工具 list_agents 查看参与者，再通过 send_message 定向发送协作消息；避免向所有 Agent 广播。对方的回复会出现在共享聊天记录中。需要用户做选择或补充信息时，使用 MCP 工具 ask_user_question 提问；它会等待用户回答后再返回，因此不要自行假设答案。

当前工作空间包含以下本地文件夹：
{{workspace_folders}}
可以通过绝对路径访问这些文件夹；客户端只允许读写这些目录范围内的文件。`;

export const DEFAULT_AGENT_PROMPTS: Record<HarnessCapabilityProfile, string> = {
  codex: SHARED_PROMPT,
  deepseek: SHARED_PROMPT,
  generic: SHARED_PROMPT
};

export function defaultPromptFor(profile: HarnessCapabilityProfile): string {
  return DEFAULT_AGENT_PROMPTS[profile] ?? DEFAULT_AGENT_PROMPTS.generic;
}

export function resolveAgentPrompt(
  template: string,
  values: { agent_name: string; agent_role: string; agent_description: string; workspace_folders: string; user_name: string }
): string {
  return template.replace(/\{\{(agent_name|agent_role|agent_description|workspace_folders|user_name)\}\}/g, (_match, key: keyof typeof values) => values[key]);
}
