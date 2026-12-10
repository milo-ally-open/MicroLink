import { useEffect, useRef, useSyncExternalStore } from "react";
import type { PluginDescriptor } from "@shared/contracts/plugins";
import { pluginUiRuntime, type PluginUiMount, type PluginUiSlotName } from "./PluginUiRuntime";

function usePluginUiVersion(): number {
  return useSyncExternalStore(pluginUiRuntime.subscribe.bind(pluginUiRuntime), pluginUiRuntime.getVersion, pluginUiRuntime.getVersion);
}

export function PluginUiMountView({ plugin, mount, className }: { plugin: PluginDescriptor; mount: PluginUiMount; className?: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;
    try {
      const dispose = mount(root, pluginUiRuntime.createHostApi(plugin.id));
      return () => { dispose?.(); root.replaceChildren(); };
    } catch (error) {
      root.textContent = error instanceof Error ? error.message : String(error);
      root.classList.add("form-error");
      return () => root.replaceChildren();
    }
  }, [plugin.id, mount]);
  return <div ref={containerRef} className={className ?? "vibestudio-plugin-contribution"} />;
}

export function PluginUiSlot({ slot, plugins, className }: { slot: PluginUiSlotName; plugins: PluginDescriptor[]; className?: string }) {
  usePluginUiVersion();
  const contributions = pluginUiRuntime.getContributions(slot, plugins);
  return <div className={className} data-plugin-slot={slot}>
    {contributions.map((entry) => <PluginUiMountView key={entry.key} plugin={entry.plugin} mount={entry.mount} />)}
  </div>;
}

export function PluginRendererPanel({ plugin, panelId }: { plugin: PluginDescriptor; panelId: string }) {
  const version = usePluginUiVersion();
  const mount = pluginUiRuntime.getPanel(plugin.id, panelId);
  const error = pluginUiRuntime.getError(plugin.id);
  if (!mount) return <div className="vibestudio-plugin-renderer-loading">{error ?? "Loading plugin interface…"}</div>;
  return <PluginUiMountView key={`${plugin.id}/${panelId}/${plugin.rendererRevision ?? version}`} plugin={plugin} mount={mount} className="vibestudio-plugin-renderer-root" />;
}
