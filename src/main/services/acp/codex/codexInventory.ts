import { readFile, readdir } from "node:fs/promises";
import path from "node:path";

const MAX_SKILL_DEPTH = 6;
const MAX_PLUGIN_DEPTH = 5;

/**
 * Names of installed Codex skills. A skill is a directory holding `SKILL.md`;
 * its front matter may override the directory name. Unreadable trees simply
 * contribute nothing, because the inventory is informational.
 */
export async function readCodexSkills(root: string): Promise<string[]> {
  const found = new Set<string>();
  const walk = async (directory: string, depth: number): Promise<void> => {
    if (depth > MAX_SKILL_DEPTH) return;
    let entries;
    try { entries = await readdir(directory, { withFileTypes: true }); } catch { return; }
    if (entries.some((entry) => entry.isFile() && entry.name.toLowerCase() === "skill.md")) {
      const directoryName = path.basename(directory);
      let name = directoryName;
      try {
        const contents = await readFile(path.join(directory, "SKILL.md"), "utf8");
        name = /^---\s*\r?\n[\s\S]*?^name:\s*["']?([^\r\n"']+)["']?\s*$/m.exec(contents)?.[1]?.trim() || directoryName;
      } catch { /* The directory name remains a useful inventory label. */ }
      found.add(name);
      return;
    }
    await Promise.all(entries.filter((entry) => entry.isDirectory()).map((entry) => walk(path.join(directory, entry.name), depth + 1)));
  };
  await walk(root, 0);
  return [...found].sort((left, right) => left.localeCompare(right));
}

/** Directory names of installed Codex plugins, marked by their install record. */
export async function readCodexPlugins(root: string): Promise<string[]> {
  const found = new Set<string>();
  const walk = async (directory: string, depth: number): Promise<void> => {
    if (depth > MAX_PLUGIN_DEPTH) return;
    let entries;
    try { entries = await readdir(directory, { withFileTypes: true }); } catch { return; }
    if (entries.some((entry) => entry.isFile() && entry.name === ".codex-remote-plugin-install.json")) {
      found.add(path.basename(directory));
      return;
    }
    await Promise.all(entries.filter((entry) => entry.isDirectory()).map((entry) => walk(path.join(directory, entry.name), depth + 1)));
  };
  await walk(root, 0);
  return [...found].sort((left, right) => left.localeCompare(right));
}

/** MCP servers declared by CODEX_CONFIG or by the isolated CODEX_HOME config. */
export async function readCodexMcpServers(homePath: string): Promise<string[]> {
  const names = new Set<string>();
  const configured = process.env.CODEX_CONFIG;
  if (configured) {
    try {
      const parsed = JSON.parse(configured) as { mcp_servers?: unknown };
      const servers = parsed.mcp_servers;
      if (servers && typeof servers === "object" && !Array.isArray(servers)) {
        for (const id of Object.keys(servers)) names.add(id);
      }
    } catch { /* Invalid optional overrides are handled by Codex itself. */ }
  }
  try {
    const contents = await readFile(path.join(homePath, "config.toml"), "utf8");
    let inServerTable = false;
    for (const line of contents.split(/\r?\n/)) {
      const header = /^\s*\[\[?mcp_servers(?:\.(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_-]+)))?\]\]?\s*(?:#.*)?$/.exec(line);
      if (header) {
        inServerTable = true;
        const id = header[1] ?? header[2] ?? header[3];
        if (id) names.add(id);
        continue;
      }
      if (/^\s*\[/.test(line)) { inServerTable = false; continue; }
      if (inServerTable) {
        const declaredName = /^\s*name\s*=\s*["']([^"']+)["']/.exec(line)?.[1];
        if (declaredName) names.add(declaredName);
      }
    }
  } catch { /* A missing Codex config is a valid empty inventory. */ }
  return [...names].sort((left, right) => left.localeCompare(right));
}
