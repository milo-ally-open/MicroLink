import type { AgentId } from "../../../../../../shared/contracts/agent.ts";
import type { AcpConnection } from "./AcpConnection.ts";

export interface AgentAuthenticationProvider {
  authenticate(): Promise<void>;
}

/** Routes each Agent's login action to its own authentication provider. */
export class AgentAuthenticationManager {
  private readonly providers = new Map<AgentId, AgentAuthenticationProvider>();

  register(agentId: AgentId, provider: AgentAuthenticationProvider): void {
    this.providers.set(agentId, provider);
  }

  async authenticate(agentId: AgentId): Promise<void> {
    const provider = this.providers.get(agentId);
    if (!provider) throw new Error(`${agentId} 尚未配置认证流程。`);
    await provider.authenticate();
  }
}

/** Runs an ACP authentication method and owns the temporary connection lifecycle. */
export class AcpMethodAuthenticationProvider implements AgentAuthenticationProvider {
  constructor(
    private readonly methodId: string,
    private readonly createConnection: () => AcpConnection
  ) {}

  async authenticate(): Promise<void> {
    const connection = this.createConnection();
    try {
      await connection.authenticate(this.methodId);
    } finally {
      await connection.close();
    }
  }
}
