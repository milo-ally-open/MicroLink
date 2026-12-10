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
    "accent", "accent-soft", "message-user", "message-user-text", "message-agent"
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
