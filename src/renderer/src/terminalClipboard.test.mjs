import assert from "node:assert/strict";
import test from "node:test";
import { terminalClipboardAction } from "./terminalClipboard.ts";

function key(key, overrides = {}) {
  return { type: "keydown", key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...overrides };
}

test("terminal copy shortcuts copy selected text", () => {
  assert.equal(terminalClipboardAction(key("c", { ctrlKey: true }), true), "copy");
  assert.equal(terminalClipboardAction(key("c", { ctrlKey: true, shiftKey: true }), true), "copy");
  assert.equal(terminalClipboardAction(key("c", { metaKey: true }), true), "copy");
  assert.equal(terminalClipboardAction(key("Insert", { ctrlKey: true }), true), "copy");
});

test("Ctrl+C without a selection remains a shell interrupt", () => {
  assert.equal(terminalClipboardAction(key("c", { ctrlKey: true }), false), null);
});

test("paste shortcuts read the clipboard", () => {
  assert.equal(terminalClipboardAction(key("v", { ctrlKey: true }), false), "paste");
  assert.equal(terminalClipboardAction(key("v", { ctrlKey: true, shiftKey: true }), false), "paste");
  assert.equal(terminalClipboardAction(key("v", { metaKey: true }), false), "paste");
  assert.equal(terminalClipboardAction(key("Insert", { shiftKey: true }), false), "paste");
});

test("unmodified and Alt-modified input stays with the shell", () => {
  assert.equal(terminalClipboardAction(key("v"), false), null);
  assert.equal(terminalClipboardAction(key("v", { ctrlKey: true, altKey: true }), false), null);
});
