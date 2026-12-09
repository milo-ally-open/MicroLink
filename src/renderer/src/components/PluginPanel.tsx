import { useEffect, useMemo, useRef, useState } from "react";
import { FileCode2, FolderOpen, Globe, Puzzle, Sparkles, SquareTerminal } from "lucide-react";
import type { PluginDescriptor, PluginPanelDefinition } from "@shared/contracts/plugins";
import { BrowserPanel } from "../plugins/browser/BrowserPanel";
import { TerminalPanel } from "../plugins/terminal/TerminalPanel";

const icons = { puzzle: Puzzle, globe: Globe, folder: FolderOpen, terminal: SquareTerminal, sparkles: Sparkles, file: FileCode2 } as const;

/** Runs third-party plugin UI in an opaque-origin iframe. Only explicit action messages cross the boundary. */
interface Props {
  plugin: PluginDescriptor;
  panel: PluginPanelDefinition;
  url?: string;
  code?: string;
  onNavigate: (url: string) => void;
  terminal: { open: boolean; theme: "light" | "dark"; cwd?: string; height: number; onHeightChange: (height: number) => void; onClose: () => void };
  onOpenLink: (url: string) => void;
}

export function PluginPanel({ plugin, panel, url = "", code, onNavigate, terminal, onOpenLink }: Props) {
  if (panel.hostView === "browser") return <BrowserPanel url={url} code={code} onNavigate={onNavigate} />;
  if (panel.hostView === "terminal") return <TerminalPanel dock="right" open={terminal.open} theme={terminal.theme} cwd={terminal.cwd} height={terminal.height} onHeightChange={terminal.onHeightChange} onClosePanel={terminal.onClose} />;
  return <PluginWebPanel plugin={plugin} panel={panel} onOpenLink={onOpenLink} />;
}

function PluginWebPanel({ plugin, panel, onOpenLink }: Pick<Props, "plugin" | "panel" | "onOpenLink">) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [error, setError] = useState("");
  const Icon = icons[panel.icon];
  const src = useMemo(() => panel.entry ? `microlink-plugin://${plugin.id}/${panel.entry.split("/").map(encodeURIComponent).join("/")}` : "", [plugin.id, panel.entry]);

  useEffect(() => {
    const listener = (event: MessageEvent) => {
      if (!frame.current?.contentWindow || event.source !== frame.current.contentWindow) return;
      const request = event.data as { channel?: unknown; type?: unknown; id?: unknown; actionId?: unknown; input?: unknown; url?: unknown };
      if (!request || request.channel !== "microlink-plugin" || typeof request.id !== "string" || request.id.length > 128) return;
      if (request.type === "open-external" && typeof request.url === "string") {
        try { const url = new URL(request.url); if (url.protocol !== "https:") throw new Error(); onOpenLink(url.href); frame.current.contentWindow?.postMessage({ channel: "microlink-plugin", id: request.id, ok: true }, "*"); }
        catch { frame.current.contentWindow?.postMessage({ channel: "microlink-plugin", id: request.id, ok: false, error: "Only HTTPS links can be opened." }, "*"); }
        return;
      }
      if (request.type !== "invoke-action" || typeof request.actionId !== "string" || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(request.actionId)) return;
      void window.microlink.invokePluginAction(plugin.id, request.actionId, request.input).then(
        (result) => frame.current?.contentWindow?.postMessage({ channel: "microlink-plugin", id: request.id, ok: true, result }, "*"),
        (cause: unknown) => frame.current?.contentWindow?.postMessage({ channel: "microlink-plugin", id: request.id, ok: false, error: cause instanceof Error ? cause.message : String(cause) }, "*")
      );
    };
    window.addEventListener("message", listener);
    return () => window.removeEventListener("message", listener);
  }, [onOpenLink, plugin.id]);

  return <section className="microlink-plugin-panel microlink-plugin-hosted-panel">
    <header className="microlink-plugin-header"><span className="inspector-start-icon"><Icon size={18} /></span><div><h2>{panel.title}</h2><p>{panel.description || plugin.description}</p></div></header>
    {src ? <iframe ref={frame} className="microlink-plugin-frame" title={panel.title} src={src} sandbox="allow-scripts allow-forms allow-downloads" referrerPolicy="no-referrer" onError={() => setError("Plugin panel could not be loaded.")} /> : <p className="inspector-plugin-unavailable">{error || "Plugin panel has no web entry."}</p>}
  </section>;
}
