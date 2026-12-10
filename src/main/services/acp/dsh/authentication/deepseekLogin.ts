import { createHash } from "node:crypto";

/** `dsh web` prints its address as `dsh web: http://127.0.0.1:PORT/?token=…`. */
export const DEEPSEEK_WEB_URL_PATTERN = /dsh web:\s*(\S+)/;

/**
 * The ACP profile has no auth method: dsh's DeepSeek sign-in lives in its own
 * web UI. VibeStudio therefore boots the same Harness command under the `web`
 * profile, on loopback only, and opens that page for the user.
 *
 * The ACP-only `--patch` overlay is dropped: it targets ACP rows and must not
 * leak into the web profile.
 */
export function deepseekWebArgs(args: string[]): string[] {
  const hasProfile = args.some((arg) => arg === "--profile" || arg.startsWith("--profile="));
  if (!hasProfile) throw new Error("这个 Harness 不是以 --profile 启动的，无法打开 DeepSeek 登录界面。");
  const result: string[] = [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--patch") {
      index += 1;
      continue;
    }
    if (arg === "--profile") {
      result.push("--profile", "web");
      index += 1;
      continue;
    }
    if (arg.startsWith("--profile=")) {
      result.push("--profile=web");
      continue;
    }
    result.push(arg);
  }
  result.push("--host", "127.0.0.1", "--port", "0", "--no-open");
  return result;
}

/** Only the local dsh web server may be opened; never an arbitrary URL. */
export function isLoopbackWebUrl(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.protocol !== "http:") return false;
    return url.hostname === "127.0.0.1" || url.hostname === "::1" || url.hostname === "localhost";
  } catch {
    return false;
  }
}

export interface AccountGrantSnapshot {
  /** Whether the credential store currently holds a DeepSeek account token. */
  signedIn: boolean;
  /** Hash of that account record, used to notice a fresh sign-in. */
  fingerprint: string;
}

/**
 * Reads only the account record of `$DSH_HOME/.credentials.yaml`. The token is
 * never returned; its presence and a hash of the record are enough to tell
 * whether the user just signed in.
 */
export function accountGrantFromCredentials(text: string): AccountGrantSnapshot {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line) => /^\s+deepseek-account-platform\/default:\s*$/.test(line));
  if (start < 0) return { signedIn: false, fingerprint: "" };
  const indent = (lines[start].match(/^\s*/) ?? [""])[0].length;
  const block: string[] = [];
  for (let index = start; index < lines.length; index += 1) {
    if (index > start) {
      const line = lines[index];
      const lineIndent = (line.match(/^\s*/) ?? [""])[0].length;
      if (line.trim() && lineIndent <= indent) break;
    }
    block.push(lines[index]);
  }
  const signedIn = block.some((line) => /^\s+token:\s*\S+/.test(line));
  return {
    signedIn,
    fingerprint: createHash("sha256").update(block.join("\n")).digest("hex")
  };
}
