export type TerminalClipboardAction = "copy" | "paste" | "prevent" | null;

/** Maps common desktop shortcuts without stealing Ctrl+C when it should interrupt a shell command. */
export function terminalClipboardAction(
  event: Pick<KeyboardEvent, "type" | "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">,
  hasSelection: boolean
): TerminalClipboardAction {
  if (event.type !== "keydown" || event.altKey || !(event.ctrlKey || event.metaKey || event.shiftKey)) return null;
  const key = event.key.toLowerCase();
  const command = event.ctrlKey || event.metaKey;

  if (key === "c" && hasSelection) return "copy";
  if (key === "c" && event.metaKey) return "prevent";
  if (key === "insert" && event.ctrlKey && hasSelection) return "copy";
  if ((command && key === "v") || (event.shiftKey && key === "insert")) return "paste";
  return null;
}
