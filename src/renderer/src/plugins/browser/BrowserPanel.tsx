import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Compass, Copy, RotateCw } from "lucide-react";
import { useI18n } from "../../i18n";
import { BrowserDownloads } from "./BrowserDownloads";

interface Props {
  url: string;
  /** One-time device code shown above the page (Codex sign-in). */
  code?: string;
  /** Called when the address bar requests a page; the tab stores it. */
  onNavigate: (url: string) => void;
}

const CHROME_USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const WebView = "webview" as unknown as React.ElementType;

function normalizeUrl(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  try {
    const url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : "";
  } catch {
    return "";
  }
}

/**
 * One browser tab of the right inspector. Sign-in pages load here so every
 * login click shows a page inside VibeStudio; an empty tab shows a small start
 * page and lets the user type an address.
 */
export function BrowserPanel({ url, code, onNavigate }: Props) {
  const { t } = useI18n();
  const viewRef = useRef<any>(null);
  const [address, setAddress] = useState(url);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setAddress(url);
  }, [url]);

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

  const go = () => {
    const target = normalizeUrl(address);
    if (!target) return;
    if (target === url) {
      try { viewRef.current?.loadURL(target); } catch { /* not ready */ }
      return;
    }
    onNavigate(target);
  };

  return (
    <div className="browser-panel">
      <div className="browser-toolbar">
        <button type="button" aria-label={t("browserBack")} title={t("browserBack")} onClick={() => { try { viewRef.current?.goBack(); } catch { /* not ready */ } }}><ArrowLeft size={14} /></button>
        <button type="button" aria-label={t("browserForward")} title={t("browserForward")} onClick={() => { try { viewRef.current?.goForward(); } catch { /* not ready */ } }}><ArrowRight size={14} /></button>
        <button type="button" aria-label={t("browserReload")} title={t("browserReload")} onClick={() => { if (url) { try { viewRef.current?.reload(); } catch { /* not ready */ } } else { go(); } }}><RotateCw size={13} /></button>
        <input
          value={address}
          spellCheck={false}
          placeholder={t("browserAddressPlaceholder")}
          onChange={(event) => setAddress(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter") go(); }}
          aria-label={t("browserAddress")}
        />
        <BrowserDownloads />
      </div>
      {code && <div className="browser-code-row">
        <span>{t("codexLoginCodeLabel")}</span>
        <code>{code}</code>
        <button type="button" className="secondary-button" onClick={() => {
          void navigator.clipboard.writeText(code).then(() => {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1600);
          }).catch(() => undefined);
        }}>{copied ? t("copiedLoginCode") : <><Copy size={11} />{t("copyLoginCode")}</>}</button>
      </div>}
      {url
        ? <div className="browser-page">
          <WebView
            key={url}
            ref={viewRef}
            className="browser-webview"
            src={url}
            useragent={CHROME_USER_AGENT}
            allowpopups="true"
          />
        </div>
        : <div className="browser-start">
          <span className="browser-start-mark"><Compass size={30} /></span>
          <h3>{t("browserStartTitle")}</h3>
          <p>{t("browserStartHint")}</p>
        </div>}
    </div>
  );
}
