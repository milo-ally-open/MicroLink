import { Children, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Copy, FolderOpen, X } from "lucide-react";
import { useI18n } from "../i18n";
import { FileTypeIcon } from "./FileTypeIcon";

const IMAGE_EXTENSIONS = /\.(png|jpe?g|webp|gif|avif|bmp|tiff?|svg)$/i;
const DIRECT_SOURCES = /^(data:image\/|https?:|vibestudio-image:)/i;

/**
 * Markdown treats backslashes as escapes, so a Windows path like
 * `[text](E:\a\b.png)` loses its separators and its `E:` prefix then looks like
 * an unknown URL scheme. Rewrite absolute Windows link/image targets into
 * `file:///` URLs before parsing.
 */
export function normalizeMarkdownPaths(text: string): string {
  return text.replace(/\]\(\s*([A-Za-z]:[\\/][^)\r\n]*?)\s*\)/g, (_match, target: string) => {
    const normalized = target.replace(/\\/g, "/");
    const encoded = encodeURI(`file:///${normalized}`).replace(/#/g, "%23").replace(/\?/g, "%3F");
    return `](<${encoded}>)`;
  });
}

/** ReactMarkdown strips unknown schemes such as `file:` by default, which turned
 * Harness-provided file links into `href=""`. Keep web, data-image, file and
 * workspace paths; drop executable schemes.
 */
export function safeUrlTransform(url: string): string {
  const trimmed = url.trim();
  if (/^(https?:|mailto:|vibestudio-image:|file:)/i.test(trimmed)) return trimmed;
  if (/^data:image\//i.test(trimmed)) return trimmed;
  if (/^[a-zA-Z]:[\\/]/.test(trimmed) || trimmed.startsWith("\\\\")) return trimmed;
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) return trimmed;
  return "";
}

/** Windows `file:///E:/x` and bare `E:\x` both become `E:/x`-style paths. */
function localPathFromHref(href: string): string | null {
  if (href.startsWith("#")) return null;
  if (/^file:\/\//i.test(href)) {
    try {
      const url = new URL(href);
      let pathname = decodeURIComponent(url.pathname);
      if (url.hostname && url.hostname.toLowerCase() !== "localhost") return `\\\\${url.hostname}${pathname.replace(/\//g, "\\")}`;
      if (/^\/[a-zA-Z]:/.test(pathname)) pathname = pathname.slice(1);
      return pathname;
    } catch {
      return null;
    }
  }
  if (/^[a-zA-Z]:[\\/]/.test(href) || href.startsWith("\\\\")) return href;
  // Relative workspace paths are resolved by the main process.
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(href)) {
    try { return decodeURIComponent(href); } catch { return href; }
  }
  return null;
}

let closeActiveLightbox: (() => void) | null = null;

function Lightbox({ src, alt, onClose }: { src: string; alt: string; onClose: () => void }) {
  const { t } = useI18n();
  useEffect(() => {
    // Only one preview can be open at a time.
    closeActiveLightbox?.();
    closeActiveLightbox = onClose;
    return () => { if (closeActiveLightbox === onClose) closeActiveLightbox = null; };
  }, [onClose]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);
  return createPortal(
    <div className="image-lightbox" role="dialog" aria-modal="true" aria-label={t("mediaImageViewer")} onClick={onClose}>
      <button type="button" className="image-lightbox-close" aria-label={t("close")}><X size={18} /></button>
      <img src={src} alt={alt} onClick={(event) => event.stopPropagation()} />
    </div>,
    document.body
  );
}

type MarkdownProps = {
  href?: string;
  src?: string;
  alt?: string;
  children?: React.ReactNode;
  node?: unknown;
  onToast: (message: string) => void;
  onOpenWorkspaceFile?: (path: string, displayName?: string) => void;
  onOpenInExplorer?: (path: string) => void;
  onOpenWebLink?: (url: string) => void;
};

export function MarkdownLink({ href, children, node: _node, onToast, onOpenWorkspaceFile, onOpenInExplorer, onOpenWebLink, ...rest }: MarkdownProps & Record<string, unknown>) {
  const { t } = useI18n();
  const [preview, setPreview] = useState<{ src: string; alt: string } | null>(null);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const open = async (event: React.MouseEvent) => {
    if (!href) return;
    if (href.startsWith("#")) return;
    event.preventDefault();
    if (/^https?:\/\//i.test(href)) {
      try {
        const url = new URL(href);
        if (url.username || url.password) throw new Error("Credentials in links are not allowed.");
        if (onOpenWebLink) onOpenWebLink(url.href);
        else await window.vibestudio.openExternal(url.href);
      } catch {
        onToast(t("mediaLinkUnsupported"));
      }
      return;
    }
    const local = localPathFromHref(href);
    if (!local) { onToast(t("mediaLinkUnsupported")); return; }
    if (onOpenWorkspaceFile) {
      const displayName = Children.toArray(children).map((item) => typeof item === "string" || typeof item === "number" ? String(item) : "").join("").trim();
      onOpenWorkspaceFile(local, displayName || undefined);
      return;
    }
    if (IMAGE_EXTENSIONS.test(local)) {
      const src = await window.vibestudio.previewWorkspaceImage(local).catch(() => null);
      if (src) setPreview({ src, alt: String(children ?? "") });
      else onToast(t("mediaImageUnavailable"));
      return;
    }
    try {
      await window.vibestudio.openWorkspacePath(local);
      onToast(t("mediaPathOpened"));
    } catch {
      onToast(t("mediaImageUnavailable"));
    }
  };
  const localPath = href ? localPathFromHref(href) : null;
  const fileName = localPath?.split(/[\\/]/).at(-1) || href || "";
  const className = typeof rest.className === "string" ? rest.className : "";
  useEffect(() => {
    if (!contextMenu) return;
    const close = (event: PointerEvent) => {
      if (!(event.target instanceof Element) || !event.target.closest(".markdown-path-context-menu")) setContextMenu(null);
    };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setContextMenu(null); };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", escape); };
  }, [contextMenu]);
  const showContextMenu = (event: React.MouseEvent) => {
    if (!localPath) return;
    event.preventDefault();
    event.stopPropagation();
    setContextMenu({ x: Math.max(6, Math.min(event.clientX, window.innerWidth - 250)), y: Math.max(6, Math.min(event.clientY, window.innerHeight - 100)) });
  };
  const copyLocalPath = async () => {
    if (!localPath) return;
    setContextMenu(null);
    try {
      await window.vibestudio.writeTerminalClipboard(localPath);
      onToast(t("workbenchPathCopied"));
    } catch (error) { onToast(error instanceof Error ? error.message : String(error)); }
  };
  return <>
    {localPath
      ? <button type="button" className={`markdown-file-reference${className ? ` ${className}` : ""}`} onClick={(event) => void open(event)} onContextMenu={showContextMenu} title={href}>
        <FileTypeIcon fileName={fileName} compact />
        <span>{children ?? fileName}</span>
      </button>
      : <a {...rest} href={href} onClick={(event) => void open(event)} title={href}>{children}</a>}
    {contextMenu && createPortal(<div className="markdown-path-context-menu" role="menu" style={{ left: contextMenu.x, top: contextMenu.y }}>
      <button type="button" role="menuitem" onClick={() => void copyLocalPath()}><Copy size={14} />{t("workbenchCopyPath")}</button>
      <button type="button" role="menuitem" disabled={!onOpenInExplorer} onClick={() => { setContextMenu(null); onOpenInExplorer?.(localPath!); }}><FolderOpen size={14} />{t("workbenchOpenInExplorer")}</button>
    </div>, document.body)}
    {preview && <Lightbox src={preview.src} alt={preview.alt} onClose={() => setPreview(null)} />}
  </>;
}

export function MarkdownImage({ src, alt, node: _node, onToast, ...rest }: MarkdownProps & Record<string, unknown>) {
  const { t } = useI18n();
  const [resolved, setResolved] = useState<string | null>(src && DIRECT_SOURCES.test(src) ? src : null);
  const [failed, setFailed] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);

  useEffect(() => {
    setFailed(false);
    if (!src) { setResolved(null); return; }
    if (DIRECT_SOURCES.test(src)) { setResolved(src); return; }
    const local = localPathFromHref(src);
    if (!local) { setResolved(null); setFailed(true); return; }
    let cancelled = false;
    void window.vibestudio.previewWorkspaceImage(local).then((url) => {
      if (cancelled) return;
      if (url) setResolved(url);
      else setFailed(true);
    }).catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [src]);

  if (failed || !resolved) return <span className="markdown-image-fallback" title={src}>{alt || t("mediaImageUnavailable")}</span>;
  return <>
    <img {...rest} src={resolved} alt={alt ?? ""} loading="lazy" onError={() => { setFailed(true); onToast(t("mediaImageUnavailable")); }} onClick={() => { if (resolved.startsWith("vibestudio-image:")) setPreview(resolved); }} />
    {preview && <Lightbox src={preview} alt={alt ?? ""} onClose={() => setPreview(null)} />}
  </>;
}
