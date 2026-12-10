import { FileCode2, FolderOpen, Globe, Puzzle, Sparkles, SquareTerminal } from "lucide-react";
import type { PluginIcon } from "@shared/contracts/plugins";

const icons = { puzzle: Puzzle, globe: Globe, folder: FolderOpen, terminal: SquareTerminal, sparkles: Sparkles, file: FileCode2 } as const;

/** Plugin authors can supply a glyph or a package-local image instead of a host-fixed icon. */
export function PluginIconView({ icon, pluginId, size = 16, className }: { icon: PluginIcon; pluginId: string; size?: number; className?: string }) {
  const Icon = icons[icon as keyof typeof icons];
  if (Icon) return <Icon size={size} className={className} />;
  if (/[\\/]|\.(?:svg|png|jpe?g|webp)$/i.test(icon)) {
    const src = `vibestudio-plugin://${pluginId}/${icon.split(/[\\/]/).map(encodeURIComponent).join("/")}`;
    return <img src={src} width={size} height={size} className={className} alt="" aria-hidden="true" />;
  }
  return <span className={className} aria-hidden="true" style={{ fontSize: size, lineHeight: 1 }}>{icon}</span>;
}
