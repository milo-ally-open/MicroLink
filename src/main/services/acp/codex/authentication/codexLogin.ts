/**
 * The Codex CLI prints the device-code instructions on stdout, with ANSI
 * colors. VibeStudio needs the authorization URL and the one-time code to open a
 * browser window and show the code next to it.
 */
const ANSI_PATTERN = /\u001b\[[0-9;]*m/g;

export function stripAnsi(text: string): string {
  return text.replace(ANSI_PATTERN, "");
}

export interface CodexLoginInstructions {
  url?: string;
  code?: string;
}

export function parseCodexLogin(text: string): CodexLoginInstructions {
  const clean = stripAnsi(text);
  const url = /(https:\/\/auth\.openai\.com\/[^\s"'<>]+)/.exec(clean)?.[1];
  const code = /\b([A-Z0-9]{4,6}-[A-Z0-9]{4,6})\b/.exec(clean)?.[1];
  return {
    ...(url ? { url } : {}),
    ...(code ? { code } : {})
  };
}
