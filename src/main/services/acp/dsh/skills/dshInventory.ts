import { readFile, stat } from "node:fs/promises";
import path from "node:path";

const MAX_PATCH_BYTES = 1024 * 1024;

export interface DeepSeekFilesystemSkillConfig {
  enabled: boolean;
  includeDefaultRoots: boolean;
  customSkillDirs: string[];
  bundledSkillDir?: string;
}

/** Bundles registered in the `acp` profile manifest dsh writes for VibeStudio. */
export async function readDeepSeekProfileBundles(dshHome: string): Promise<string[]> {
  try {
    const manifest = JSON.parse(await readFile(path.join(dshHome, "profiles", "acp", "package.json"), "utf8")) as {
      dsh?: { profile?: { bundles?: unknown } };
    };
    const bundles = manifest.dsh?.profile?.bundles;
    if (!Array.isArray(bundles)) return [];
    return [...new Set(bundles.filter((entry): entry is string => typeof entry === "string" && entry.length <= 180))];
  } catch {
    // An uninitialized DeepSeek profile has no readable bundle inventory yet.
    return [];
  }
}

function scalar(value: string): string {
  const trimmed = value.trim();
  if (trimmed.startsWith('"')) {
    const quoted = /^"(?:\\.|[^"\\])*"/.exec(trimmed)?.[0];
    try { const parsed: unknown = quoted ? JSON.parse(quoted) : null; return typeof parsed === "string" ? parsed : ""; } catch { return ""; }
  }
  if (trimmed.startsWith("'")) {
    const quoted = /^'((?:[^']|'')*)'/.exec(trimmed)?.[1];
    return quoted?.replaceAll("''", "'") ?? "";
  }
  return trimmed.replace(/\s+#.*$/, "").trim();
}

function scalarList(value: string): string[] {
  const trimmed = value.trim();
  if (!trimmed.startsWith("[")) return [];
  let closingIndex = -1;
  let closingQuote = "";
  let closingEscaped = false;
  for (let index = 1; index < trimmed.length; index += 1) {
    const char = trimmed[index];
    if (closingEscaped) { closingEscaped = false; continue; }
    if (char === "\\" && closingQuote === '"') { closingEscaped = true; continue; }
    if ((char === '"' || char === "'") && (!closingQuote || closingQuote === char)) { closingQuote = closingQuote ? "" : char; continue; }
    if (char === "]" && !closingQuote) { closingIndex = index; break; }
  }
  if (closingIndex < 0) return [];
  const body = trimmed.slice(1, closingIndex);
  const values: string[] = [];
  let current = "";
  let quote = "";
  let escaped = false;
  for (const char of body) {
    if (escaped) { current += char; escaped = false; continue; }
    if (char === "\\" && quote === '"') { current += char; escaped = true; continue; }
    if ((char === '"' || char === "'") && (!quote || quote === char)) { quote = quote ? "" : char; current += char; continue; }
    if (char === "," && !quote) { const item = scalar(current); if (item) values.push(item); current = ""; continue; }
    current += char;
  }
  const item = scalar(current);
  if (item) values.push(item);
  return values;
}

interface ParsedFilesystemRow {
  disabled?: boolean;
  config?: Partial<Pick<DeepSeekFilesystemSkillConfig, "includeDefaultRoots" | "customSkillDirs" | "bundledSkillDir">>;
}

/** Read only the documented skill-filesystem fields, without evaluating Cordis YAML tags. */
function filesystemRows(contents: string): ParsedFilesystemRow[] {
  const lines = contents.split(/\r?\n/);
  const rows: ParsedFilesystemRow[] = [];
  for (let start = 0; start < lines.length; start += 1) {
    const match = /^(\s*)-\s+id:\s*["']?skill-filesystem["']?\s*(?:#.*)?$/.exec(lines[start]);
    if (!match) continue;
    const rowIndent = match[1].length;
    let end = start + 1;
    while (end < lines.length) {
      const line = lines[end];
      if (!line.trim() || /^\s*#/.test(line)) { end += 1; continue; }
      const indent = /^\s*/.exec(line)?.[0].length ?? 0;
      if (indent <= rowIndent) break;
      end += 1;
    }
    const row = lines.slice(start + 1, end);
    const result: ParsedFilesystemRow = {};
    const disabled = row.find((line) => new RegExp(`^\\s{${rowIndent + 2}}disabled\\s*:`).test(line));
    if (disabled) result.disabled = /^\s*disabled\s*:\s*true\s*(?:#.*)?$/i.test(disabled.trimStart());
    const configAt = row.findIndex((line) => new RegExp(`^\\s{${rowIndent + 2}}config\\s*:\\s*(?:#.*)?$`).test(line));
    if (configAt >= 0) {
      const configIndent = rowIndent + 4;
      const config: NonNullable<ParsedFilesystemRow["config"]> = {};
      for (let index = configAt + 1; index < row.length; index += 1) {
        const line = row[index];
        if (!line.trim() || /^\s*#/.test(line)) continue;
        const indent = /^\s*/.exec(line)?.[0].length ?? 0;
        if (indent < configIndent) break;
        const key = new RegExp(`^\\s{${configIndent}}(includeDefaultRoots|customSkillDirs|bundledSkillDir)\\s*:(.*)$`).exec(line);
        if (!key) continue;
        if (key[1] === "includeDefaultRoots") {
          const value = key[2].replace(/\s+#.*$/, "").trim().toLowerCase();
          if (value === "true" || value === "false") config.includeDefaultRoots = value === "true";
        } else if (key[1] === "bundledSkillDir") config.bundledSkillDir = scalar(key[2]) || undefined;
        else {
          const inline = scalarList(key[2]);
          const values = [...inline];
          if (!key[2].trim()) {
            for (let item = index + 1; item < row.length; item += 1) {
              const next = row[item];
              if (!next.trim() || /^\s*#/.test(next)) continue;
              const nextIndent = /^\s*/.exec(next)?.[0].length ?? 0;
              if (nextIndent <= configIndent) break;
              const listItem = new RegExp(`^\\s{${configIndent + 2}}-\\s+(.+?)\\s*(?:#.*)?$`).exec(next);
              if (listItem) { const entry = scalar(listItem[1]); if (entry) values.push(entry); }
            }
          }
          config.customSkillDirs = values;
        }
      }
      result.config = config;
    }
    rows.push(result);
    start = end - 1;
  }
  return rows;
}

async function readBoundedPatch(filePath: string): Promise<string | null> {
  try {
    const metadata = await stat(filePath);
    if (!metadata.isFile() || metadata.size > MAX_PATCH_BYTES) return null;
    const contents = await readFile(filePath, "utf8");
    return Buffer.byteLength(contents, "utf8") <= MAX_PATCH_BYTES ? contents : null;
  } catch { return null; }
}

function profileName(args: string[]): string {
  let profile = "acp";
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === "--profile" && args[index + 1]) profile = args[++index];
    else if (argument.startsWith("--profile=")) profile = argument.slice("--profile=".length);
  }
  // Profile names become path segments under DSH_HOME. Invalid values must
  // not let a configured Harness make discovery read outside that directory.
  return /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(profile) && profile !== "." && profile !== ".." ? profile : "acp";
}

function patchPaths(args: string[], cwd: string): string[] {
  const result: string[] = [];
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    const candidate = argument === "--patch" ? args[++index] : argument.startsWith("--patch=") ? argument.slice("--patch=".length) : "";
    if (!candidate || candidate.length > 4096) continue;
    result.push(path.resolve(cwd, candidate));
  }
  return result;
}

/**
 * Resolve the filesystem provider's explicit per-profile, home, and argv roots.
 * The ACP protocol exposes no ctx.skills catalog query, so this adapter reads
 * only the provider's documented local-directory settings from active DSH config.
 */
export async function readDeepSeekFilesystemSkillConfig(input: {
  dshHome: string;
  args: string[];
  cwd: string;
  environment?: Record<string, string>;
}): Promise<DeepSeekFilesystemSkillConfig> {
  const profile = profileName(input.args);
  const profileDir = path.join(input.dshHome, "profiles", profile);
  const config: DeepSeekFilesystemSkillConfig = {
    enabled: true,
    includeDefaultRoots: true,
    customSkillDirs: [],
    bundledSkillDir: undefined
  };
  let explicitBundledSkillDir: string | undefined;
  const environmentBundledSkillDir = input.environment?.DSH_BUNDLED_SKILL_DIR || process.env.DSH_BUNDLED_SKILL_DIR || undefined;
  const paths = [
    path.join(profileDir, "cordis.patch.yml"),
    path.join(input.dshHome, "cordis.patch.yml"),
    ...patchPaths(input.args, input.cwd)
  ];
  for (const filePath of [...new Set(paths)]) {
    const contents = await readBoundedPatch(filePath);
    if (contents === null) continue;
    for (const row of filesystemRows(contents)) {
      if (row.disabled !== undefined) config.enabled = !row.disabled;
      if (row.config) {
        if (row.config.includeDefaultRoots !== undefined) config.includeDefaultRoots = row.config.includeDefaultRoots;
        if (row.config.customSkillDirs !== undefined) config.customSkillDirs = row.config.customSkillDirs;
        if (row.config.bundledSkillDir !== undefined) explicitBundledSkillDir = row.config.bundledSkillDir;
      }
    }
  }
  config.bundledSkillDir = explicitBundledSkillDir ?? (config.includeDefaultRoots ? environmentBundledSkillDir : undefined);
  return config;
}
