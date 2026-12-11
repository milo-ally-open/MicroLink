import { useEffect, useMemo, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import type { PluginDescriptor, PluginPanelDefinition } from "@shared/contracts/plugins";
import { BrowserPanel } from "../plugins/browser/BrowserPanel";
import { TerminalPanel } from "../plugins/terminal/TerminalPanel";
import { useI18n } from "../i18n";
import { PluginIconView } from "./PluginIconView";
import { PluginRendererPanel } from "../plugins/runtime/PluginUiMount";

/** Hosts a package-owned UI module or a backward-compatible opaque-origin HTML panel. */
interface Props {
  plugin: PluginDescriptor;
  panel: PluginPanelDefinition;
  url?: string;
  code?: string;
  onNavigate: (url: string) => void;
  terminal: { open: boolean; theme: "light" | "dark"; cwd?: string; height: number; onHeightChange: (height: number) => void; onClose: () => void };
  onOpenLink: (url: string) => void;
  onRefresh: (pluginId: string) => Promise<void>;
}

export function PluginPanel({ plugin, panel, url = "", code, onNavigate, terminal, onOpenLink, onRefresh }: Props) {
  if (panel.hostView === "browser") return <BrowserPanel url={url} code={code} onNavigate={onNavigate} />;
  if (panel.hostView === "terminal") return <TerminalPanel dock="right" open={terminal.open} theme={terminal.theme} cwd={terminal.cwd} height={terminal.height} onHeightChange={terminal.onHeightChange} onClosePanel={terminal.onClose} />;
  if (plugin.renderer && !panel.entry) return <PluginModulePanel plugin={plugin} panel={panel} onRefresh={onRefresh} />;
  return <PluginWebPanel plugin={plugin} panel={panel} onOpenLink={onOpenLink} onRefresh={onRefresh} />;
}

function PluginModulePanel({ plugin, panel, onRefresh }: Pick<Props, "plugin" | "panel" | "onRefresh">) {
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const { t } = useI18n();
  return <section className="vibestudio-plugin-panel vibestudio-plugin-hosted-panel">
    <header className="vibestudio-plugin-header"><span className="inspector-start-icon"><PluginIconView icon={panel.icon} pluginId={plugin.id} size={18} /></span><div><h2>{panel.title}</h2><p>{panel.description || plugin.description}</p></div><button type="button" className="icon-button" title={t("pluginRefresh")} aria-label={`${t("pluginRefresh")}: ${plugin.name}`} disabled={refreshing} onClick={() => { setRefreshing(true); setError(""); void onRefresh(plugin.id).then(() => undefined).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause))).finally(() => setRefreshing(false)); }}><RefreshCw size={15} className={refreshing ? "plugin-refresh-spinning" : undefined} /></button></header>
    {error ? <p className="form-error">{error}</p> : <PluginRendererPanel plugin={plugin} panelId={panel.id} />}
  </section>;
}

function PluginWebPanel({ plugin, panel, onOpenLink, onRefresh }: Pick<Props, "plugin" | "panel" | "onOpenLink" | "onRefresh">) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [frameRevision, setFrameRevision] = useState(0);
  const { t } = useI18n();
  const src = useMemo(() => panel.entry ? `vibestudio-plugin://${plugin.id}/${panel.entry.split("/").map(encodeURIComponent).join("/")}` : "", [plugin.id, panel.entry]);

  useEffect(() => {
    const listener = (event: MessageEvent) => {
      if (!frame.current?.contentWindow || event.source !== frame.current.contentWindow) return;
      const request = event.data as { channel?: unknown; type?: unknown; id?: unknown; actionId?: unknown; input?: unknown; url?: unknown };
      if (!request || (request.channel !== "vibestudio-plugin" && request.channel !== "microlink-plugin") || typeof request.id !== "string" || request.id.length > 128) return;
      const channel = request.channel;
      if (request.type === "open-external" && typeof request.url === "string") {
        try { const url = new URL(request.url); if (url.protocol !== "https:") throw new Error(); onOpenLink(url.href); frame.current.contentWindow?.postMessage({ channel, id: request.id, ok: true }, "*"); }
        catch { frame.current.contentWindow?.postMessage({ channel, id: request.id, ok: false, error: "Only HTTPS links can be opened." }, "*"); }
        return;
      }
      if (request.type === "refresh-plugin") {
        void onRefresh(plugin.id).then(() => {
          frame.current?.contentWindow?.postMessage({ channel, id: request.id, ok: true }, "*");
          setFrameRevision((revision) => revision + 1);
        }, (cause: unknown) => {
          frame.current?.contentWindow?.postMessage({ channel, id: request.id, ok: false, error: cause instanceof Error ? cause.message : String(cause) }, "*");
        });
        return;
      }
      if (request.type !== "invoke-action" || typeof request.actionId !== "string" || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(request.actionId)) return;
      void window.vibestudio.invokePluginAction(plugin.id, request.actionId, request.input).then(
        (result) => frame.current?.contentWindow?.postMessage({ channel, id: request.id, ok: true, result }, "*"),
        (cause: unknown) => frame.current?.contentWindow?.postMessage({ channel, id: request.id, ok: false, error: cause instanceof Error ? cause.message : String(cause) }, "*")
      );
    };
    window.addEventListener("message", listener);
    return () => window.removeEventListener("message", listener);
  }, [onOpenLink, onRefresh, plugin.id]);

  return <section className="vibestudio-plugin-panel vibestudio-plugin-hosted-panel">
    <header className="vibestudio-plugin-header"><span className="inspector-start-icon"><PluginIconView icon={panel.icon} pluginId={plugin.id} size={18} /></span><div><h2>{panel.title}</h2><p>{panel.description || plugin.description}</p></div><button type="button" className="icon-button" title={t("pluginRefresh")} aria-label={`${t("pluginRefresh")}: ${plugin.name}`} disabled={refreshing} onClick={() => { setRefreshing(true); setError(""); void onRefresh(plugin.id).then(() => setFrameRevision((revision) => revision + 1)).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause))).finally(() => setRefreshing(false)); }}><RefreshCw size={15} className={refreshing ? "plugin-refresh-spinning" : undefined} /></button></header>
    {src ? <iframe key={frameRevision} ref={frame} className="vibestudio-plugin-frame" title={panel.title} src={src} sandbox="allow-scripts allow-forms allow-downloads" referrerPolicy="no-referrer" onError={() => setError("Plugin panel could not be loaded.")} /> : <p className="inspector-plugin-unavailable">{error || "Plugin panel has no web entry."}</p>}
    {error && <p className="form-error">{error}</p>}
  </section>;
}
