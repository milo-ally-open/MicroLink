import assert from "node:assert/strict";
import { access, readFile, readdir } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const manifest = await readFile(path.join(root, "app.css"), "utf8");
const tokenPath = path.join(root, "themes", "tokens.css");
const tokenText = await readFile(tokenPath, "utf8");

test("global stylesheet manifest references existing feature files", async () => {
  const imports = [...manifest.matchAll(/@import\s+["'](.+?)["'];/g)].map((match) => match[1]);
  assert.ok(imports.length >= 20, "styles remain organized by feature and shared theme");
  for (const imported of imports) await access(path.resolve(root, imported));
});

test("semantic palette has one light and one dark definition", async () => {
  const semanticTokens = [
    "ink", "ink-soft", "canvas", "paper", "paper-soft", "paper-strong",
    "dialog-surface", "control-surface", "line", "line-dark", "muted", "subtle",
    "accent", "accent-soft", "message-user", "message-user-text", "message-agent",
    "chip-surface", "chip-ink", "chip-line", "code-surface", "code-ink", "code-header",
    "code-header-ink", "code-line", "code-hover", "code-scrollbar", "code-inline",
    "terminal-surface", "terminal-toolbar", "terminal-body", "terminal-ink", "terminal-muted",
    "terminal-line", "terminal-tab-hover", "terminal-tab-active", "terminal-tab-active-line",
    "terminal-action-hover", "terminal-action-hover-line", "terminal-error-ink",
    "terminal-error-surface", "terminal-error-line"
  ];
  const cssFiles = [];
  const collect = async (directory) => {
    for (const item of await readdir(directory, { withFileTypes: true })) {
      const itemPath = path.join(directory, item.name);
      if (item.isDirectory()) await collect(itemPath);
      else if (item.name.endsWith(".css")) cssFiles.push(itemPath);
    }
  };
  await collect(root);
  const allCss = await Promise.all(cssFiles.map((file) => readFile(file, "utf8")));
  for (const token of semanticTokens) {
    const declarations = allCss.join("\n").match(new RegExp(`--${token}\\s*:`, "g")) ?? [];
    assert.equal(declarations.length, 2, `--${token} is defined only for light and dark themes`);
  }
});

test("theme tokens stay monochrome and the dark shell is never inverted", () => {
  assert.doesNotMatch(tokenText, /pink|purple|violet|blue/i);
  assert.doesNotMatch(manifest, /filter\s*:\s*invert\(1\)/i);
  const hexColors = tokenText.match(/#[0-9a-f]{3}(?:[0-9a-f]{3})?/gi) ?? [];
  for (const color of hexColors) {
    const digits = color.slice(1);
    const channels = digits.length === 3
      ? [...digits].map((digit) => Number.parseInt(digit + digit, 16))
      : [0, 2, 4].map((index) => Number.parseInt(digits.slice(index, index + 2), 16));
    assert.ok(channels.every((channel) => channel === channels[0]), `${color} is achromatic`);
  }
  assert.match(tokenText, /--canvas:\s*#f4f4f4/);
  assert.match(tokenText, /--canvas:\s*#090909/);
});

test("shared themes cover composer menus, per-agent thinking, metadata, attachments, and code blocks", async () => {
  const surfaces = await readFile(path.join(root, "themes", "component-surfaces.css"), "utf8");
  const conversation = await readFile(path.join(root, "areas", "conversation.css"), "utf8");
  const composer = await readFile(path.resolve(root, "../components/Composer.tsx"), "utf8");
  const messages = await readFile(path.resolve(root, "../components/MessageList.tsx"), "utf8");
  const app = await readFile(path.resolve(root, "../App.tsx"), "utf8");
  for (const selector of [".harness-status", ".member-harness", ".member-agent", ".workspace-member-option", ".composer-mention-tag", ".composer-skill-tag", ".composer-add-menu", ".mention-popover", ".model-picker-menu", ".model-picker-option.is-selected", ".message-meta", ".message-file-attachment", ".thinking-stop", ".code-block"]) {
    assert.ok(surfaces.includes(selector), `${selector} follows the shared theme surface rules`);
  }
  assert.match(conversation, /\.composer-agent-roster\s*\{[^}]*flex-wrap:\s*wrap/s);
  assert.match(conversation, /\.composer-agent-avatar\.is-mentioned\s*\{[^}]*transform:\s*translateY\(-6px\) scale\(1\.2\)/s);
  assert.doesNotMatch(conversation, /\.composer-agent-avatar\.is-mentioned\s*\{[^}]*border-color:/s);
  assert.match(conversation, /\.markdown-body \.markdown-file-reference\s*\{[^}]*var\(--chip-surface\)/s);
  assert.match(conversation, /\.markdown-path-context-menu\s*\{[^}]*z-index:\s*3000/s);
  assert.match(surfaces, /permission-scope-picker button\.selected[^}]*background:\s*var\(--accent\)/s);
  assert.match(surfaces, /permission-mode-row button\.selected[^}]*background:\s*var\(--accent\)/s);
  assert.match(app, /onStopAgent=\{\(id\) => void stopAgent\(id\)\}/);
  assert.match(messages, /busyAgents\.includes\(agentId\)/);
  assert.match(composer, /composer-agent-stop/);
  assert.match(surfaces, /\.code-block[^}]*var\(--code-surface\)/s);
});

test("Seti file icon font resolves from the stylesheet to the renderer asset", async () => {
  const foundation = path.join(root, "core", "foundation.css");
  const source = await readFile(foundation, "utf8");
  assert.match(source, /url\("\.\.\/\.\.\/assets\/file-icons\/seti\.woff"\)/);
  await access(path.resolve(path.dirname(foundation), "../../assets/file-icons/seti.woff"));
});

test("terminal chrome uses shared light and dark semantic tokens", async () => {
  const runtime = await readFile(path.join(root, "areas", "runtime.css"), "utf8");
  for (const token of ["terminal-surface", "terminal-toolbar", "terminal-body", "terminal-ink", "terminal-tab-hover", "terminal-tab-active", "terminal-action-hover", "terminal-error-surface"]) {
    assert.match(runtime, new RegExp(`var\\(--${token}\\)`), `terminal chrome consumes --${token}`);
  }
  assert.doesNotMatch(runtime, /\.terminal-panel-toolbar[^}]*#[0-9a-f]{3,8}/i);
  assert.doesNotMatch(runtime, /\.terminal-tab\.is-active[^}]*#[0-9a-f]{3,8}/i);
});

test("file workbench Markdown, source code, and folder chips inherit theme surfaces", async () => {
  const workspaceCss = await readFile(path.resolve(root, "../components/workspace/workspace.css"), "utf8");
  const surfaces = await readFile(path.join(root, "themes", "component-surfaces.css"), "utf8");
  assert.match(workspaceCss, /--crepe-color-background:\s*var\(--paper\)/);
  assert.match(workspaceCss, /--crepe-color-on-background:\s*var\(--ink\)/);
  assert.doesNotMatch(workspaceCss, /\.workspace-code-editor\s*\{[^}]*filter:\s*invert/i);
  assert.doesNotMatch(workspaceCss, /workspace-notebook-code\s*\{[^}]*filter:\s*invert/i);
  for (const selector of [".workspace-folder-picker-list", ".workspace-folder-chip", ".remote-selected-folder", ".slash-info-footer"]) {
    assert.ok(surfaces.includes(selector), `${selector} follows shared theme surfaces`);
  }
});

test("sidebar wordmark stays text-only and does not repeat the app symbol", async () => {
  const sidebar = await readFile(path.resolve(root, "../components/AppSidebar.tsx"), "utf8");
  assert.doesNotMatch(sidebar, /brand-mark-glass|brand-mark\.png/);
  assert.match(sidebar, /<div className="brand-copy"><strong>Vibe Studio<\/strong>/);
});
