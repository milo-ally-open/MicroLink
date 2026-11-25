import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Copy, RotateCw, X } from "lucide-react";
import { useI18n } from "../i18n";

interface Props {
  url: string;
  title: string;
  /** One-time device code shown next to the page (Codex sign-in). */
  code?: string;
  onClose: () => void;
}

const CHROME_USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const WebView = "webview" as unknown as React.ElementType;

/**
 * The in-app browser card in the right inspector. Sign-in pages load here so
 * every click produces a visible window inside MicroLink, with an address bar
 * and back/forward/reload for the pages that redirect during OAuth.
 */
export function BrowserPanel({ url, title, code, onClose }: Props) {
  const { t } = useI18n();
  const viewRef = useRef<any>(null);
  const [address, setAddress] = useState(url);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const update = () => {
      try {
        const current = view.getURL();
        if (typeof current === "string" && current) setAddress(current);
      } catch { /* not ready yet */ }
    };
    view.addEventListener("dom-ready", update);
    view.addEventListener("did-navigate", update);
    view.addEventListener("did-navigate-in-page", update);
    return () => {
      view.removeEventListener("dom-ready", update);
      view.removeEventListener("did-navigate", update);
      view.removeEventListener("did-navigate-in-page", update);
    };
  }, [url]);

  const navigate = () => {
    const value = address.trim();
    if (!value) return;
    const target = /^https?:\/\//i.test(value) ? value : `https://${value}`;
    try { viewRef.current?.loadURL(target); } catch { /* not ready */ }
  };

  return (
    <section className="browser-card" aria-label={title}>
      <header className="browser-card-header">
        <span className="browser-card-title">{title}</span>
        {code && <div className="browser-code">
          <span>{t("codexLoginCodeLabel")}</span>
          <code>{code}</code>
          <button type="button" className="secondary-button" onClick={() => {
            void navigator.clipboard.writeText(code).then(() => {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1600);
            }).catch(() => undefined);
          }}>{copied ? t("copiedLoginCode") : <><Copy size={11} />{t("copyLoginCode")}</>}</button>
        </div>}
        <button type="button" className="icon-button browser-card-close" onClick={onClose} aria-label={t("close")}><X size={15} /></button>
      </header>
      <div className="browser-toolbar">
        <button type="button" aria-label={t("browserBack")} onClick={() => { try { viewRef.current?.goBack(); } catch { /* not ready */ } }}><ArrowLeft size={14} /></button>
        <button type="button" aria-label={t("browserForward")} onClick={() => { try { viewRef.current?.goForward(); } catch { /* not ready */ } }}><ArrowRight size={14} /></button>
        <button type="button" aria-label={t("browserReload")} onClick={() => { try { viewRef.current?.reload(); } catch { /* not ready */ } }}><RotateCw size={13} /></button>
        <input
          value={address}
          spellCheck={false}
          onChange={(event) => setAddress(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter") navigate(); }}
          aria-label={t("browserAddress")}
        />
      </div>
      <WebView
        key={url}
        ref={viewRef}
        className="browser-webview"
        src={url}
        useragent={CHROME_USER_AGENT}
        allowpopups="true"
      />
    </section>
  );
}
