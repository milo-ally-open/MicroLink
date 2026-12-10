import { Download, FileDown, FolderOpen, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { DownloadItem } from "@shared/contracts/downloads";
import { useI18n } from "../../i18n";
import { useDownloads } from "../../hooks/useDownloads";

type Translate = ReturnType<typeof useI18n>["t"];

function formatBytes(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let size = value;
  let index = 0;
  while (size >= 1024 && index < units.length - 1) {
    size /= 1024;
    index += 1;
  }
  return `${size >= 100 || index === 0 ? Math.round(size) : size.toFixed(1)} ${units[index]}`;
}

function statusOf(item: DownloadItem, t: Translate): string {
  if (item.state === "progressing") {
    if (item.totalBytes > 0) {
      const percent = Math.min(100, Math.floor((item.receivedBytes / item.totalBytes) * 100));
      return t("downloadProgress", { percent, speed: `${formatBytes(item.speedBytesPerSecond)}/s` });
    }
    return t("downloadReceived", { size: formatBytes(item.receivedBytes) });
  }
  if (item.state === "completed") return t("downloadSavedTo", { folder: item.folder });
  if (item.state === "failed") return item.error || t("downloadFailedStatus");
  return t("downloadCancelled");
}

/**
 * Chrome-style download bubble for the in-app browser: one button in the browser
 * toolbar, a list with live progress, and open / show-in-folder / cancel actions.
 * It renders into a portal so the bubble can extend past a narrow inspector.
 */
export function BrowserDownloads() {
  const { t } = useI18n();
  const items = useDownloads();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLElement>(null);
  const seen = useRef<string | null>(null);
  const [anchor, setAnchor] = useState<{ top: number; right: number } | null>(null);
  const [locationHint, setLocationHint] = useState<string | null>(null);

  const openBubble = useCallback(() => {
    const button = buttonRef.current;
    if (!button || button.offsetParent === null) return;
    const rect = button.getBoundingClientRect();
    setAnchor({ top: rect.bottom + 4, right: Math.max(8, window.innerWidth - rect.right) });
  }, []);

  // A hidden browser tab must not keep a portal bubble on screen.
  useEffect(() => {
    const button = buttonRef.current;
    if (!button || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) setAnchor(null);
    });
    observer.observe(button);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!anchor) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (popoverRef.current?.contains(target) || buttonRef.current?.contains(target)) return;
      setAnchor(null);
    };
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") setAnchor(null); };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [anchor]);

  // A new transfer opens the bubble, the way Chrome reports a fresh download.
  useEffect(() => {
    const active = items.find((item) => item.state === "progressing");
    if (!active || seen.current === active.id) return;
    seen.current = active.id;
    openBubble();
  }, [items, openBubble]);

  const activeCount = items.filter((item) => item.state === "progressing").length;
  const fallbackFolder = items.find((item) => item.fallback)?.folder ?? "";

  return (
    <div className="browser-downloads">
      <button
        ref={buttonRef}
        type="button"
        className="browser-download-button"
        aria-label={t("downloads")}
        aria-expanded={Boolean(anchor)}
        title={t("downloads")}
        onClick={() => (anchor ? setAnchor(null) : openBubble())}
      >
        <Download size={14} />
        {activeCount > 0 && <span className="browser-downloads-badge">{activeCount}</span>}
      </button>
      {anchor && createPortal(
        <section ref={popoverRef} className="downloads-popover" style={{ top: anchor.top, right: anchor.right }} role="dialog" aria-label={t("downloadsTitle")}>
          <header>
            <strong>{t("downloadsTitle")}</strong>
            {items.some((item) => item.state !== "progressing") &&
              <button type="button" className="downloads-clear" onClick={() => void window.vibestudio.clearDownloads()}>{t("downloadsClear")}</button>}
          </header>
          {fallbackFolder && <p className="downloads-hint">{t("downloadsFallbackHint", { folder: fallbackFolder })}</p>}
          {locationHint && <p className="downloads-hint">{t("downloadPathHint", { path: locationHint })}</p>}
          {items.length === 0
            ? <p className="downloads-empty">{t("downloadsEmpty")}</p>
            : <ul className="downloads-list">
              {items.map((item) => {
                const percent = item.totalBytes > 0 ? Math.min(100, Math.round((item.receivedBytes / item.totalBytes) * 100)) : 0;
                return <li key={item.id} className={`downloads-item is-${item.state}`}>
                  <span className="downloads-icon"><FileDown size={15} /></span>
                  <div className="downloads-main">
                    <div className="downloads-name" title={item.path ?? item.name}>{item.name}</div>
                    <div className="downloads-meta">{statusOf(item, t)}</div>
                    {item.state === "progressing" && <div className="downloads-progress"><span style={{ width: `${percent}%` }} /></div>}
                  </div>
                  <div className="downloads-actions">
                    {item.state === "progressing" &&
                      <button type="button" aria-label={t("downloadCancel")} title={t("downloadCancel")} onClick={() => void window.vibestudio.cancelDownload(item.id)}><X size={12} /></button>}
                    {item.state === "completed" && <>
                      <button type="button" aria-label={t("downloadShowInFolder")} title={t("downloadShowInFolder")} onClick={() => {
                        void window.vibestudio.showDownloadInFolder(item.id).then((path) => {
                          if (!path) return;
                          void navigator.clipboard?.writeText(path).catch(() => undefined);
                          setLocationHint(path);
                          window.setTimeout(() => setLocationHint((current) => current === path ? null : current), 6000);
                        });
                      }}><FolderOpen size={12} /></button>
                    </>}
                  </div>
                </li>;
              })}
            </ul>}
        </section>,
        document.body
      )}
    </div>
  );
}
