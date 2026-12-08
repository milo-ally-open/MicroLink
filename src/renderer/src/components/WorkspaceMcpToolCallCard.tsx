import { AlertTriangle, Check, ChevronDown, LoaderCircle, Wrench } from "lucide-react";
import type { AgentConfiguration } from "@shared/contracts/agent";
import type { WorkspaceMcpOperationEvent } from "@shared/contracts/events";
import { agentName, formatTime } from "../model";
import { useI18n } from "../i18n";
import { AgentAvatar } from "./AgentAvatar";

const TOOL_LABELS: Record<string, string> = {
  list_agents: "workspaceMcpToolAgents",
  ask_user_question: "workspaceMcpToolAskQuestion",
  workspace_todo_create: "workspaceMcpToolTodoCreate",
  workspace_todo_list: "workspaceMcpToolTodoList",
  workspace_todo_get: "workspaceMcpToolTodoGet",
  workspace_todo_update: "workspaceMcpToolTodoUpdate",
  workspace_todo_claim_next: "workspaceMcpToolTodoClaimNext",
  workspace_todo_complete: "workspaceMcpToolTodoComplete",
  workspace_todo_release: "workspaceMcpToolTodoRelease",
  workspace_todo_reopen: "workspaceMcpToolTodoReopen",
  workspace_todo_delete: "workspaceMcpToolTodoDelete",
  workspace_remote_list_directory: "workspaceMcpToolRemoteList",
  workspace_remote_read_file: "workspaceMcpToolRemoteRead",
  workspace_remote_write_file: "workspaceMcpToolRemoteWrite",
  workspace_remote_exec: "workspaceMcpToolRemoteExec"
};

export function WorkspaceMcpToolCallCard({ operation, agents }: { operation: WorkspaceMcpOperationEvent; agents: AgentConfiguration[] }) {
  const { t } = useI18n();
  const agent = agents.find((item) => item.id === operation.agentId) ?? { id: operation.agentId, harnessId: "codex", harnessName: "Agent", name: agentName(operation.agentId), avatar: "" };
  const isRunning = operation.status === "running";
  const isFailed = operation.status === "failed";
  const status = isRunning ? t("workspaceMcpRunning") : isFailed ? t("workspaceMcpFailed") : t("workspaceMcpSucceeded");
  const preview = operation.error || operation.resultSummary || "";
  const resultText = operation.result ? JSON.stringify(operation.result, null, 2) : operation.resultSummary || "";
  const inputText = prettyJson(operation.inputSummary);
  const toolLabel = TOOL_LABELS[operation.toolId];

  return <article className={`workspace-mcp-tool-call${isFailed ? " is-failed" : ""}`} data-operation-id={operation.operationId}>
    <AgentAvatar agent={agent} className="workspace-mcp-tool-avatar" />
    <div className="workspace-mcp-tool-body">
      <div className="workspace-mcp-tool-heading">
        <Wrench size={13} />
        <b>{toolLabel ? t(toolLabel) : operation.toolId}</b>
        <span className={`workspace-mcp-tool-status is-${operation.status}`}>{isRunning ? <LoaderCircle className="activity-spinner" size={11} /> : isFailed ? <AlertTriangle size={11} /> : <Check size={11} />}{status}</span>
        <time>{formatTime(operation.startedAt)}</time>
      </div>
      <div className="workspace-mcp-tool-agent">{agent.name}</div>
      {preview && <div className={`workspace-mcp-tool-preview${isFailed ? " is-error" : ""}`}>{preview}</div>}
      <details className="workspace-mcp-tool-details">
        <summary><ChevronDown size={12} /><span>{t("workspaceMcpInput")}</span></summary>
        <section><h4>{t("workspaceMcpInput")}</h4><pre>{inputText}</pre></section>
        {(resultText || operation.error) && <section><h4>{operation.error ? t("workspaceMcpError") : t("workspaceMcpResult")}</h4><pre>{operation.error || resultText}</pre></section>}
      </details>
    </div>
  </article>;
}

function prettyJson(value: string): string {
  try { return JSON.stringify(JSON.parse(value), null, 2); }
  catch { return value; }
}
