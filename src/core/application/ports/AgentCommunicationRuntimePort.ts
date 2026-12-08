import type { RuntimeStatus } from "../../../shared/contracts/agent";

/** Starts the inbound collaboration MCP capability exposed to Agent sessions. */
export interface AgentCommunicationRuntimePort {
  startCommunication(): Promise<RuntimeStatus["communicationMcp"]>;
}
