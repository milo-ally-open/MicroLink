import type { ChatMessage } from "./model";

export type MessageRenderUnit =
  | { type: "message"; id: string; message: ChatMessage }
  | { type: "activity_group"; id: string; agentId: string; messages: ChatMessage[] };

/** Group visible adjacent tool calls by their originating Agent without reordering chat messages. */
export function groupToolActivities(
  messages: ChatMessage[],
  isToolActivity: (message: ChatMessage) => boolean,
  isRenderable: (message: ChatMessage) => boolean = () => true
): MessageRenderUnit[] {
  const units: MessageRenderUnit[] = [];
  const visibleMessages = messages.filter(isRenderable);
  for (let index = 0; index < visibleMessages.length;) {
    const first = visibleMessages[index];
    if (!isToolActivity(first)) {
      units.push({ type: "message", id: first.id, message: first });
      index += 1;
      continue;
    }

    const agentId = first.agentId ?? "codex";
    const group = [first];
    let next = index + 1;
    while (next < visibleMessages.length) {
      const candidate = visibleMessages[next];
      if (!isToolActivity(candidate) || (candidate.agentId ?? "codex") !== agentId) break;
      group.push(candidate);
      next += 1;
    }

    if (group.length > 1) units.push({ type: "activity_group", id: `activity-group:${first.id}`, agentId, messages: group });
    else units.push({ type: "message", id: first.id, message: first });
    index += group.length;
  }
  return units;
}
