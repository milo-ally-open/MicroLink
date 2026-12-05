import { useCallback, useEffect, useId, useRef, useState } from "react";
import { LoaderCircle, RefreshCw, Save, Trash2 } from "lucide-react";
import type { HarnessCapabilityProfile, HarnessId, HarnessUsageSnapshot, HarnessUsageStatus } from "@shared/contracts/harness";
import { useI18n } from "../i18n";

interface Props {
  harnessId: HarnessId;
  harnessName: string;
  profile: HarnessCapabilityProfile;
  active: boolean;
  variant?: "settings" | "summary";
  onConfigure?: (harnessId: HarnessId) => void;
}

export function HarnessUsagePanel({ harnessId, harnessName, profile, active, variant = "settings", onConfigure }: Props) {
  const { t, language } = useI18n();
  const id = useId();
  const [usage, setUsage] = useState<HarnessUsageSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [keySaved, setKeySaved] = useState(false);
  const [keyDraft, setKeyDraft] = useState("");
  const [keyBusy, setKeyBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const inFlight = useRef(false);

  const refresh = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setLoading(true);
    try {
      const result = await window.microlink.getHarnessUsage(harnessId);
      setUsage(result);
    } catch {
      setUsage({ harnessId, status: "error", checkedAt: Date.now() });
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  }, [harnessId]);

  useEffect(() => {
    if (!active) return;
    if (profile === "deepseek") void window.microlink.hasDeepSeekUsageApiKey().then(setKeySaved).catch(() => setKeySaved(false));
    void refresh();
    const timer = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, 30_000);
    const onFocus = () => { if (!document.hidden) void refresh(); };
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [active, harnessId, profile, refresh]);

  const saveKey = async (remove = false) => {
    setKeyBusy(true);
    setNotice("");
    try {
      await window.microlink.saveDeepSeekUsageApiKey(remove ? "" : keyDraft);
      setKeySaved(!remove);
      setKeyDraft("");
      setNotice(t("usageKeySaved"));
      await refresh();
    } catch (error) {
      const message = error instanceof Error && error.message.includes("secure credential storage") ? t("usageSecureStorageError") : t("usageError");
      setNotice(message);
    } finally {
      setKeyBusy(false);
    }
  };

  const statusText = usage ? usageStatusText(usage.status, t) : t("usageLoading");
  const updatedAt = usage ? new Intl.DateTimeFormat(language, { hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(usage.checkedAt) : "";
  const summary = variant === "summary";

  return <section className={`harness-usage-panel${summary ? " is-summary" : ""}`}>
    <header className="harness-usage-heading">
      <div><h3>{t("usageHeading")}</h3>{!summary && <p>{t("usageDescription")}</p>}</div>
      <button type="button" className="secondary-button harness-usage-refresh" onClick={() => void refresh()} disabled={loading} title={t("usageRefresh")} aria-label={t("usageRefresh")}>
        {loading ? <LoaderCircle size={13} className="spin" /> : <RefreshCw size={13} />}{!summary && t("usageRefresh")}
      </button>
    </header>

    {usage?.status === "ready" && profile === "codex" && usage.windows?.length ? <div className="harness-usage-windows">
      {usage.windows.filter((window) => window.windowDurationMinutes === 300 || window.windowDurationMinutes === 10080).map((window) => {
        const label = window.windowDurationMinutes === 300 ? t("usageFiveHour") : t("usageSevenDay");
        const percent = Math.round(window.usedPercent);
        const resets = window.resetsAt ? new Intl.DateTimeFormat(language, { hour: "2-digit", minute: "2-digit" }).format(new Date(window.resetsAt * 1000)) : "";
        return <div className="harness-usage-window" key={window.windowDurationMinutes}>
          <div className="harness-usage-window-label"><b>{label}</b><span>{t("usageUsed", { percent })}</span></div>
          <div className="harness-usage-meter" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}><i style={{ width: `${percent}%` }} /></div>
          {resets && <small>{t("usageResetTime", { time: resets })}</small>}
        </div>;
      })}
    </div> : null}

    {usage?.status === "ready" && profile === "deepseek" ? <div className="harness-usage-balance">
      <b className={usage.balanceAvailable ? "is-available" : "is-unavailable"}>{usage.balanceAvailable ? t("usageBalanceAvailable") : t("usageBalanceUnavailable")}</b>
      {usage.balances?.length ? usage.balances.map((balance) => <div className="harness-usage-currency" key={balance.currency}>
        <strong>{balance.currency} {balance.totalBalance}</strong>
        <span>{t("usageCurrencyGranted")} {balance.grantedBalance}</span>
        <span>{t("usageCurrencyToppedUp")} {balance.toppedUpBalance}</span>
      </div>) : <small>{t("usageNoBalance")}</small>}
    </div> : null}

    {usage && usage.status !== "ready" ? <div className={`harness-usage-state is-${usage.status}`}>
      <span>{statusText}</span>
      {usage.status === "needsApiKey" && onConfigure && <button className="text-button" type="button" onClick={() => onConfigure(harnessId)}>{t("configureHarness", { name: harnessName })}</button>}
    </div> : null}

    {!summary && profile === "deepseek" && <div className="harness-usage-key">
      <label htmlFor={`deepseek-usage-key-${id}`}>{t("usageApiKey")}</label>
      <div className="harness-usage-key-controls">
        <input
          id={`deepseek-usage-key-${id}`}
          type="password"
          value={keyDraft}
          maxLength={4096}
          autoComplete="new-password"
          placeholder={keySaved ? "••••••••••••••••" : t("usageApiKeyPlaceholder")}
          onChange={(event) => setKeyDraft(event.currentTarget.value)}
        />
        <button type="button" className="secondary-button" disabled={keyBusy || !keyDraft.trim()} onClick={() => void saveKey()}>{keyBusy ? <LoaderCircle size={13} className="spin" /> : <Save size={13} />}{t("usageSaveKey")}</button>
        {keySaved && <button type="button" className="icon-button harness-usage-remove-key" disabled={keyBusy} title={t("usageRemoveKey")} aria-label={t("usageRemoveKey")} onClick={() => void saveKey(true)}><Trash2 size={14} /></button>}
      </div>
      <p>{t("usageApiKeyHelp")}</p>
      {notice && <small className="harness-usage-notice">{notice}</small>}
    </div>}

    <footer className="harness-usage-footer">
      <small>{loading ? t("usageLoading") : updatedAt ? t("usageUpdated", { time: updatedAt }) : t("usageChecking")}</small>
      {!summary && <small>{t("usageChecking")}</small>}
    </footer>
  </section>;
}

function usageStatusText(status: HarnessUsageStatus, t: (key: string) => string): string {
  switch (status) {
    case "needsLogin": return t("usageNeedsLogin");
    case "needsApiKey": return t("usageNeedApiKey");
    case "invalidApiKey": return t("usageInvalidKey");
    case "noWindows": return t("usageNoCodexWindows");
    case "notSupported": return t("usageNotSupported");
    default: return t("usageError");
  }
}
