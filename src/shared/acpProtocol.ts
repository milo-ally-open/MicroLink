import type { AgentCapabilitiesReport } from "./contracts/agent";

/** The protocol version supported by both built-in ACP connections. */
export const ACP_PROTOCOL_VERSION = 1 as const;
export const ACP_PROTOCOL_LABEL = `ACP v${ACP_PROTOCOL_VERSION}` as const;

/** Client capabilities implemented by VibeStudio's stdio ACP client. */
export const ACP_CLIENT_CAPABILITIES = {
  fs: { readTextFile: true, writeTextFile: true },
  plan: {},
  session: { configOptions: {} },
  elicitation: { url: {} }
} as const;

export function supportsAcpProtocolVersion(value: unknown): value is typeof ACP_PROTOCOL_VERSION {
  return value === ACP_PROTOCOL_VERSION;
}

/** Convert optional ACP capabilities into the small set VibeStudio consumes. */
export function readAcpCapabilities(value: unknown): AgentCapabilitiesReport {
  const agent = asRecord(value);
  const session = asRecord(agent.sessionCapabilities);
  return {
    additionalDirectories: session.additionalDirectories === true,
    systemPrompt: session.systemPrompt === true,
    sessionList: session.list === true,
    sessionResume: session.resume === true
  };
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}
