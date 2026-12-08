import type { AgentCommunicationRuntimePort } from "../../../core/application/ports/AgentCommunicationRuntimePort";
import type { AgentToolServerPort } from "../../../core/application/ports/AgentToolServerPort";
import type { RuntimeStatus } from "../../../shared/contracts/agent";

/** Adapts the Main-owned collaboration MCP process to the Core runtime port. */
export class AcpCommunicationRuntimeService implements AgentCommunicationRuntimePort {
  constructor(private readonly server: AgentToolServerPort) {}

  async startCommunication(): Promise<RuntimeStatus["communicationMcp"]> {
    await this.server.start();
    return this.server.getStatus();
  }
}
