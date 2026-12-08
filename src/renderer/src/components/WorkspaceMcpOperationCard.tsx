import { AlertTriangle, Check, LoaderCircle, MessageCircle } from "lucide-react";
import type { AgentConfiguration } from "@shared/contracts/agent";
import type { WorkspaceMcpOperationEvent } from "@shared/contracts/events";
import { agentName, formatTime } from "../model";
import { useI18n } from "../i18n";
import { AgentAvatar } from "./AgentAvatar";

/** Shows the message delivered by send_message; its invocation remains in the ordinary tool activity stack. */
export function WorkspaceMcpOperationCard({ operation, agents }: { operation: WorkspaceMcpOperationEvent; agents: AgentConfiguration[] }) {
  const { t } = useI18n();
  const agent = agents.find((item) => item.id === operation.agentId) ?? { id: operation.agentId, harnessId: "codex", harnessName: "Agent", name: agentName(operation.agentId), avatar: "" };
  const result = operation.result ?? {};
  const targetId = typeof result.targetAgentId === "string" ? result.targetAgentId : getInputString(operation.inputSummary, "target_agent_id");
  const target = agents.find((item) => item.id === targetId) ?? (targetId ? { id: targetId, harnessId: "codex", harnessName: "Agent", name: agentName(targetId), avatar: "" } : null);
  const message = typeof result.message === "string" ? result.message : getInputString(operation.inputSummary, "message");
  const isRunning = operation.status === "running";
  const isFailed = operation.status === "failed";

  return <article className={`workspace-mcp-social-message${isFailed ? " is-failed" : ""}`} data-operation-id={operation.operationId}>
    <AgentAvatar agent={agent} className="message-avatar" />
    <div className="message-content">
      <div className="message-meta"><b>{agentName(operation.agentId, agents)}</b><span>{target ? t("workspaceMcpSentTo", { name: target.name }) : t("workspaceMcpConversation")}</span><time>{formatTime(operation.startedAt)}</time></div>
      {message ? <div className="message-bubble agent-to-agent-bubble workspace-mcp-chat-bubble"><p>{message}</p></div> : <div className="workspace-mcp-chat-pending"><MessageCircle size={14} />{isRunning ? t("workspaceMcpSending") : t("workspaceMcpNoMessage")}</div>}
      <small className={`workspace-mcp-delivery is-${operation.status}`}>{isRunning ? <LoaderCircle className="activity-spinner" size={11} /> : isFailed ? <AlertTriangle size={11} /> : <Check size={11} />}{isFailed ? operation.error || t("workspaceMcpFailed") : operation.status === "succeeded" ? t("workspaceMcpQueued") : t("workspaceMcpRunning")}</small>
    </div>
  </article>;
}

function getInputString(input: string, key: string): string {
  try {
    const parsed = JSON.parse(input) as Record<string, unknown>;
    return typeof parsed[key] === "string" ? parsed[key] as string : "";
  } catch { return ""; }
}
