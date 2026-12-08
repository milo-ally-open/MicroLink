import type { CoreEventEnvelope } from "../shared/contracts/core";

const WORKSPACE_WATCH_SEPARATOR = ":";

export function scopeWorkspaceWatchId(connectionId: string, subscriptionId: string): string {
  return `${connectionId}${WORKSPACE_WATCH_SEPARATOR}${subscriptionId}`;
}

/** Filters workspace notifications to their renderer and restores its local subscription id. */
export function projectCoreEventForConnection(envelope: CoreEventEnvelope, connectionId: string): CoreEventEnvelope | null {
  if (envelope.event.type !== "workspace_file_changed") return envelope;
  const prefix = `${connectionId}${WORKSPACE_WATCH_SEPARATOR}`;
  if (!envelope.event.subscriptionId.startsWith(prefix)) return null;
  return {
    ...envelope,
    event: { ...envelope.event, subscriptionId: envelope.event.subscriptionId.slice(prefix.length) }
  };
}
