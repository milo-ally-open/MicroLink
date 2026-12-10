import { useCallback, useEffect, useRef, useState } from "react";
import { ClipboardPaste, Copy, Plus, SquareTerminal, X } from "lucide-react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { useI18n } from "../../i18n";
import { terminalClipboardAction } from "./terminalClipboard";

interface Props {
  dock?: "bottom" | "right";
  open: boolean;
  theme: "light" | "dark";
  cwd?: string;
  height: number;
  onHeightChange: (height: number) => void;
  onClosePanel: () => void;
}

interface TerminalTab {
  id: string;
  title: string;
  starting: boolean;
}

interface TerminalInstance {
  terminal: Terminal;
  fit: FitAddon;
  outputTail: string;
}

const MAX_TERMINAL_TABS = 8;
const FULL_SCREEN_CLEAR_SEQUENCE = /\x1b\[(?:\??)(?:2|3)J|\x1bc/;
const terminalTheme = {
  light: { background: "#ffffff", foreground: "#242424", cursor: "#242424", selectionBackground: "#b9d7ff88", black: "#242424", red: "#c42b1c", green: "#16823b", yellow: "#8a5700", blue: "#005fb8", magenta: "#8b4ba8", cyan: "#007e87", white: "#f3f3f3", brightBlack: "#6b6b6b", brightRed: "#d13438", brightGreen: "#13a10e", brightYellow: "#c19c00", brightBlue: "#0078d4", brightMagenta: "#b146c2", brightCyan: "#00b7c3", brightWhite: "#ffffff" },
  dark: { background: "#111318", foreground: "#d7dae0", cursor: "#d7dae0", selectionBackground: "#3b4e6888", black: "#111318", red: "#f47771", green: "#8bd49c", yellow: "#e5c07b", blue: "#61afef", magenta: "#c678dd", cyan: "#56b6c2", white: "#d7dae0", brightBlack: "#747b87", brightRed: "#ff8b86", brightGreen: "#a9e6b3", brightYellow: "#f1d28a", brightBlue: "#7db9f3", brightMagenta: "#d597e8", brightCyan: "#70cbd4", brightWhite: "#ffffff" }
} as const;

export function TerminalPanel({ dock = "bottom", open, theme, cwd, height, onHeightChange, onClosePanel }: Props) {
  const { t } = useI18n();
  const [tabs, setTabs] = useState<TerminalTab[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [hasSelection, setHasSelection] = useState(false);
  const tabsRef = useRef<TerminalTab[]>([]);
  const activeIdRef = useRef<string | null>(null);
  const hostsRef = useRef(new Map<string, HTMLDivElement>());
  const terminalsRef = useRef(new Map<string, TerminalInstance>());
  const readyIdsRef = useRef(new Set<string>());
  const creatingIdsRef = useRef(new Set<string>());
  const cwdRef = useRef(cwd);
  cwdRef.current = cwd;
  tabsRef.current = tabs;
  activeIdRef.current = activeId;

  const updateTabs = useCallback((next: TerminalTab[]) => {
    tabsRef.current = next;
    setTabs(next);
  }, []);

  const copySelection = useCallback(async (terminal: Terminal) => {
    const text = terminal.getSelection();
    if (!text) return;
    try {
      await window.vibestudio.writeTerminalClipboard(text);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }, []);

  const pasteClipboard = useCallback(async (terminal: Terminal) => {
    try {
      const text = await window.vibestudio.readTerminalClipboard();
      if (text) terminal.paste(text);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }, []);

  const closeTerminal = useCallback(async (id: string) => {
    const terminal = terminalsRef.current.get(id)?.terminal;
    terminalsRef.current.delete(id);
    readyIdsRef.current.delete(id);
    creatingIdsRef.current.delete(id);
    terminal?.dispose();
    await window.vibestudio.closeTerminal(id).catch(() => undefined);
    const next = tabsRef.current.filter((tab) => tab.id !== id);
    updateTabs(next);
    if (activeIdRef.current === id) {
      const nextActive = next.at(-1)?.id ?? null;
      activeIdRef.current = nextActive;
      setActiveId(nextActive);
    }
  }, [updateTabs]);

  const createTerminal = useCallback(() => {
    if (tabsRef.current.length >= MAX_TERMINAL_TABS) return;
    const id = crypto.randomUUID();
    const newTab = { id, title: `${t("terminal")} ${tabsRef.current.length + 1}`, starting: true };
    updateTabs([...tabsRef.current, newTab]);
    activeIdRef.current = id;
    setActiveId(id);
    setError("");
  }, [t, updateTabs]);

  useEffect(() => {
    const stopData = window.vibestudio.onTerminalData(({ sessionId, data }) => {
      const current = terminalsRef.current.get(sessionId);
      if (!current) return;

      // Repaint the viewport after xterm parses a full-screen clear. Keep a short
      // tail so a sequence split across two PTY packets is detected too.
      const output = current.outputTail + data;
      const shouldRefresh = FULL_SCREEN_CLEAR_SEQUENCE.test(output);
      current.outputTail = output.slice(-8);
      current.terminal.write(data, () => {
        if (shouldRefresh && terminalsRef.current.get(sessionId) === current) {
          current.terminal.refresh(0, current.terminal.rows - 1);
        }
      });
    });
    const stopExit = window.vibestudio.onTerminalExit(({ sessionId, exitCode }) => {
      const terminal = terminalsRef.current.get(sessionId)?.terminal;
      terminal?.writeln(`\r\n\x1b[90m${t("terminalExited", { code: exitCode })}\x1b[0m`);
      readyIdsRef.current.delete(sessionId);
      updateTabs(tabsRef.current.map((tab) => tab.id === sessionId ? { ...tab, starting: false } : tab));
    });
    return () => { stopData(); stopExit(); };
  }, [t, updateTabs]);

  useEffect(() => {
    for (const tab of tabs) {
      if (terminalsRef.current.has(tab.id) || creatingIdsRef.current.has(tab.id)) continue;
      const host = hostsRef.current.get(tab.id);
      if (!host) continue;
      creatingIdsRef.current.add(tab.id);
      const terminal = new Terminal({
        allowProposedApi: false,
        convertEol: true,
        cursorBlink: true,
        fontFamily: '"Cascadia Code", Consolas, "Courier New", monospace',
        fontSize: 12,
        lineHeight: 1.2,
        scrollback: 5000,
        theme: terminalTheme[theme]
      });
      const fit = new FitAddon();
      terminal.loadAddon(fit);
      terminal.open(host);
      terminalsRef.current.set(tab.id, { terminal, fit, outputTail: "" });
      terminal.onSelectionChange(() => {
        if (activeIdRef.current === tab.id) setHasSelection(terminal.hasSelection());
      });
      terminal.attachCustomKeyEventHandler((event) => {
        const action = terminalClipboardAction(event, terminal.hasSelection());
        if (action === "copy") {
          event.preventDefault();
          event.stopPropagation();
          void copySelection(terminal);
          return false;
        }
        if (action === "paste") {
          event.preventDefault();
          event.stopPropagation();
          void pasteClipboard(terminal);
          return false;
        }
        if (action === "prevent") {
          event.preventDefault();
          event.stopPropagation();
          return false;
        }
        return true;
      });
      terminal.onData((data) => void window.vibestudio.writeTerminal(tab.id, data).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause))));
      terminal.onResize(({ cols, rows }) => {
        if (readyIdsRef.current.has(tab.id)) void window.vibestudio.resizeTerminal(tab.id, cols, rows).catch(() => undefined);
      });
      void window.vibestudio.createTerminal(tab.id, cwdRef.current).then((session) => {
        readyIdsRef.current.add(tab.id);
        updateTabs(tabsRef.current.map((item) => item.id === tab.id ? { ...item, title: session.shellName, starting: false } : item));
        const current = terminalsRef.current.get(tab.id);
        if (current && open) {
          requestAnimationFrame(() => {
            try { current.fit.fit(); current.terminal.focus(); } catch { /* The panel can be in a window transition. */ }
          });
        }
      }).catch((cause: unknown) => {
        creatingIdsRef.current.delete(tab.id);
        updateTabs(tabsRef.current.map((item) => item.id === tab.id ? { ...item, title: t("terminalStartFailed"), starting: false } : item));
        setError(cause instanceof Error ? cause.message : String(cause));
      });
    }
  }, [tabs, theme, open, t, updateTabs, copySelection, pasteClipboard]);

  useEffect(() => {
    if (!open || tabsRef.current.length || creatingIdsRef.current.size) return;
    createTerminal();
  }, [open, createTerminal]);

  useEffect(() => {
    const fitActive = () => {
      if (!open || !activeId) return;
      const current = terminalsRef.current.get(activeId);
      if (!current) return;
      try {
        current.fit.fit();
        if (readyIdsRef.current.has(activeId)) void window.vibestudio.resizeTerminal(activeId, current.terminal.cols, current.terminal.rows).catch(() => undefined);
      } catch { /* No grid is available while the panel is hidden or has no size. */ }
    };
    const frame = requestAnimationFrame(() => {
      fitActive();
      const current = activeId ? terminalsRef.current.get(activeId) : null;
      if (open && current) current.terminal.refresh(0, current.terminal.rows - 1);
    });
    const host = activeId ? hostsRef.current.get(activeId) : null;
    const observer = host ? new ResizeObserver(fitActive) : null;
    if (host && observer) observer.observe(host);
    return () => { cancelAnimationFrame(frame); observer?.disconnect(); };
  }, [open, activeId]);

  useEffect(() => {
    const palette = terminalTheme[theme];
    for (const instance of terminalsRef.current.values()) instance.terminal.options.theme = palette;
  }, [theme]);

  useEffect(() => {
    const terminal = activeId ? terminalsRef.current.get(activeId)?.terminal : null;
    setHasSelection(terminal?.hasSelection() ?? false);
  }, [activeId]);

  useEffect(() => () => {
    for (const [id, instance] of terminalsRef.current) {
      instance.terminal.dispose();
      void window.vibestudio.closeTerminal(id).catch(() => undefined);
    }
    terminalsRef.current.clear();
  }, []);

  const beginResize = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const startY = event.clientY;
    const startHeight = height;
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    const onMove = (moveEvent: PointerEvent) => {
      const max = Math.max(180, Math.min(window.innerHeight * 0.6, window.innerHeight - 260));
      onHeightChange(Math.max(180, Math.min(max, startHeight + startY - moveEvent.clientY)));
    };
    const onUp = () => {
      target.removeEventListener("pointermove", onMove);
      target.removeEventListener("pointerup", onUp);
      target.removeEventListener("pointercancel", onUp);
    };
    target.addEventListener("pointermove", onMove);
    target.addEventListener("pointerup", onUp);
    target.addEventListener("pointercancel", onUp);
  };

  return <section className={`terminal-panel${dock === "right" ? " is-right-docked" : ""} ${open ? "is-open" : "is-closed"}`} aria-label={t("terminal")}>
    {dock === "bottom" && <div className="terminal-resize-handle" role="separator" aria-orientation="horizontal" aria-label={t("terminalResize")} onPointerDown={beginResize} />}
    <div className="terminal-panel-toolbar">
      <div className="terminal-panel-heading"><SquareTerminal size={15} /><span>{t("terminal")}</span></div>
      <div className="terminal-tabs" role="tablist" aria-label={t("terminal")}>
        {tabs.map((tab) => <div key={tab.id} className={`terminal-tab${activeId === tab.id ? " is-active" : ""}`}>
          <button type="button" className="terminal-tab-select" role="tab" aria-selected={activeId === tab.id} title={tab.title} onClick={() => { activeIdRef.current = tab.id; setActiveId(tab.id); }}>
            <span>{tab.title}</span>{tab.starting && <span className="terminal-tab-spinner" aria-hidden="true" />}
          </button>
          <button type="button" className="terminal-tab-close" aria-label={t("closeTab", { name: tab.title })} title={t("closeTab", { name: tab.title })} onClick={() => void closeTerminal(tab.id)}><X size={11} /></button>
        </div>)}
      </div>
      <div className="terminal-panel-actions">
        <button type="button" className="terminal-action" title={t("terminalCopy")} aria-label={t("terminalCopy")} disabled={!hasSelection} onMouseDown={(event) => event.preventDefault()} onClick={() => { const terminal = activeId ? terminalsRef.current.get(activeId)?.terminal : null; if (terminal) void copySelection(terminal); }}><Copy size={14} /></button>
        <button type="button" className="terminal-action" title={t("terminalPaste")} aria-label={t("terminalPaste")} onMouseDown={(event) => event.preventDefault()} onClick={() => { const terminal = activeId ? terminalsRef.current.get(activeId)?.terminal : null; if (terminal) void pasteClipboard(terminal); }}><ClipboardPaste size={14} /></button>
        <button className="terminal-action" title={t("terminalNew")} aria-label={t("terminalNew")} disabled={tabs.length >= MAX_TERMINAL_TABS} onClick={createTerminal}><Plus size={16} /></button>
        {dock === "bottom" && <button className="terminal-action" title={t("terminalClosePanel")} aria-label={t("terminalClosePanel")} onClick={onClosePanel}><X size={16} /></button>}
      </div>
    </div>
    <div className="terminal-panel-body">
      {tabs.map((tab) => <div key={tab.id} className="terminal-xterm-container" role="tabpanel" hidden={activeId !== tab.id} ref={(host) => { if (host) hostsRef.current.set(tab.id, host); else hostsRef.current.delete(tab.id); }} />)}
      {!tabs.length && <div className="terminal-empty"><span>{t("terminalEmpty")}</span><small>{t("terminalOpenHint")}</small><button className="terminal-action" title={t("terminalNew")} aria-label={t("terminalNew")} onClick={createTerminal}><Plus size={16} /></button></div>}
      {error && <div className="terminal-error" role="status" title={error}>{error}</div>}
    </div>
  </section>;
}
