import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Copy, House, Search, RotateCw } from "lucide-react";
import { useI18n } from "../../i18n";
import brandMarkUrl from "../../assets/brand-mark.png";
import { BrowserDownloads } from "./BrowserDownloads";
import { resolveBrowserTarget } from "./browserNavigation";

interface Props {
  url: string;
  /** One-time device code shown above the page (Codex sign-in). */
  code?: string;
  /** Called when the address bar requests a page; the tab stores it. */
  onNavigate: (url: string) => void;
}

const CHROME_USER_AGENT = navigator.userAgent.replace(/\sElectron\/[\d.]+/i, "");
const WebView = "webview" as unknown as React.ElementType;

/**
 * One browser tab of the right inspector. Sign-in pages load here so every
 * login click shows a page inside VibeStudio; an empty tab shows a small start
 * page and lets the user type an address.
 */
export function BrowserPanel({ url, code, onNavigate }: Props) {
  const { t } = useI18n();
  const viewRef = useRef<any>(null);
  const homeSearchRef = useRef<HTMLInputElement>(null);
  const [address, setAddress] = useState(url);
  const [homeSearch, setHomeSearch] = useState("");
  const [copied, setCopied] = useState(false);
  const [canGoBack, setCanGoBack] = useState(false);
  const [canGoForward, setCanGoForward] = useState(false);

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
        setCanGoBack(Boolean(view.canGoBack?.()));
        setCanGoForward(Boolean(view.canGoForward?.()));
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
  }, [Boolean(url)]);

  const go = (value = address) => {
    const target = resolveBrowserTarget(value);
    if (!target) return;
    setAddress(target);
    if (target === url) {
      try { void viewRef.current?.loadURL(target); } catch { /* webview is not ready yet */ }
    } else onNavigate(target);
  };

  return (
    <div className="browser-panel">
      <div className="browser-toolbar">
        <button type="button" aria-label={t("browserBack")} title={t("browserBack")} disabled={!canGoBack} onClick={() => { try { viewRef.current?.goBack(); } catch { /* not ready */ } }}><ArrowLeft size={15} /></button>
        <button type="button" aria-label={t("browserForward")} title={t("browserForward")} disabled={!canGoForward} onClick={() => { try { viewRef.current?.goForward(); } catch { /* not ready */ } }}><ArrowRight size={15} /></button>
        <button type="button" aria-label={t("browserReload")} title={t("browserReload")} onClick={() => { if (url) { try { viewRef.current?.reload(); } catch { /* not ready */ } } else { homeSearchRef.current?.focus(); } }}><RotateCw size={15} /></button>
        <button type="button" aria-label={t("browserHome")} title={t("browserHome")} onClick={() => { setAddress(""); setHomeSearch(""); onNavigate(""); }}><House size={14} /></button>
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
      {code && url && <div className="browser-code-row">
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
            ref={viewRef}
            className="browser-webview"
            src={url}
            useragent={CHROME_USER_AGENT}
            allowpopups="true"
          />
        </div>
        : <main className="browser-start">
          <div className="browser-home-content">
            <div className="browser-home-brand"><img src={brandMarkUrl} alt="" /><span>Vibe Studio</span></div>
            <h1>{t("browserStartTitle")}</h1>
            <p>{t("browserStartHint")}</p>
            <form className="browser-home-search" onSubmit={(event) => { event.preventDefault(); go(homeSearch); }}>
              <Search size={18} aria-hidden="true" />
              <input ref={homeSearchRef} value={homeSearch} onChange={(event) => setHomeSearch(event.target.value)} placeholder={t("browserSearchPlaceholder")} aria-label={t("browserSearchPlaceholder")} />
              <button type="submit" aria-label={t("browserSearchAction")} title={t("browserSearchAction")}><Search size={17} /></button>
            </form>
            <div className="browser-home-shortcuts" aria-label={t("browserPopularSites")}>
              {["Google", "Bilibili", "GitHub"].map((site) => <button key={site} type="button" onClick={() => go(site === "Google" ? "https://www.google.com" : site === "Bilibili" ? "https://www.bilibili.com" : "https://github.com")}>{site}</button>)}
            </div>
          </div>
        </main>}
    </div>
  );
}
