import type { AgentId } from "../../../shared/contracts/agent";

export interface AgentChatMember {
  id: AgentId;
  name: string;
  status: string;
}
