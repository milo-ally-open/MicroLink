export type { AcpSessionUpdate, AcpToolActivityUpdate, SessionUpdateEvent } from "./acpSessionEvents";
import type { AgentId } from "./agent";
import type { AppLanguage } from "./application";
import type { AgentSkillSelections } from "./skills";

export interface PromptRequest {
  roomId: string;
  workspaceId: string;
  workspaceName?: string;
  /** Configured Agent instances assigned to the active workspace. */
  workspaceAgentIds?: AgentId[];
  agentIds: AgentId[];
  text: string;
  userName?: string;
  /** Application language used to localize Agent instructions and MCP tool metadata. */
  language?: AppLanguage;
  workspaceFolders: string[];
  attachments?: AttachmentReference[];
  /** Skills explicitly selected for each recipient; never shared across Agents. */
  skillSelections?: AgentSkillSelections;
}

export interface AttachmentReference {
  name: string;
  mimeType: string;
  path: string;
  kind: "image" | "file";
}

export interface StartAttachmentUploadRequest {
  name: string;
  mimeType: string;
  byteSize: number;
  workspaceFolders: string[];
}
