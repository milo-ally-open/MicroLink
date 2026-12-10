export const name = "vibestudio-agent-capability-policy";

export function apply(ctx) {
  let policy;
  try {
    policy = JSON.parse(process.env.VIBESTUDIO_AGENT_CAPABILITY_POLICY ?? "null");
  } catch (error) {
    throw new Error("VibeStudio Agent capability policy is not valid JSON.", { cause: error });
  }
  if (!policy) return;
  if (policy.mode !== "custom" || !Array.isArray(policy.tools) || policy.tools.some((item) => typeof item !== "string") ||
      !Array.isArray(policy.mcpTools) || policy.mcpTools.some((item) => typeof item !== "string")) {
    throw new Error("VibeStudio Agent capability policy has an invalid custom tool selection.");
  }

  const allowed = new Set(policy.tools);
  const allowedMcpTools = new Set(policy.mcpTools);
  ctx.on("agent/created", ({ agent }) => {
    try {
      const globalNames = agent.ctx.tools.schemas()
        .map((schema) => schema.name)
        .filter((toolName) => typeof toolName === "string" && toolName !== "run_code");
      const denied = globalNames.filter((toolName) => !allowed.has(toolName) && !allowedMcpTools.has(toolName));
      if (denied.length) agent.ctx.tools.restrict({ deny: denied });
      agent.ctx.tools.guard((execution) => {
        if (allowed.has(execution.name) || allowedMcpTools.has(execution.name)) return undefined;
        return `The tool "${execution.name}" is disabled for this Agent by its VibeStudio capability settings.`;
      });
    } catch (error) {
      console.error("[VibeStudio] Could not apply per-agent tool restrictions:", error);
      throw error;
    }
  });
}
