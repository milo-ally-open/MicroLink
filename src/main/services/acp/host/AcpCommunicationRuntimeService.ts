import type { AgentCommunicationRuntimePort } from "../../../../core/application/ports/AgentCommunicationRuntimePort.ts";
import type { AgentToolServerPort } from "../../../../core/application/ports/AgentToolServerPort.ts";
import type { RuntimeStatus } from "../../../../shared/contracts/agent.ts";

/** Adapts the Main-owned collaboration MCP process to the Core runtime port. */
export class AcpCommunicationRuntimeService implements AgentCommunicationRuntimePort {
  constructor(private readonly server: AgentToolServerPort) {}

  async startCommunication(): Promise<RuntimeStatus["communicationMcp"]> {
    await this.server.start();
    return this.server.getStatus();
  }
}
