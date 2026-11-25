import { useEffect, useState } from "react";
import { CheckCircle2, PlugZap, X } from "lucide-react";
import type { HarnessConfiguration, HarnessId, HarnessProbeReport } from "@shared/types";
import { HarnessConnectionEditor } from "./HarnessConnectionEditor";
import { useCodexLogin } from "../hooks/useCodexLogin";
import { useDeepSeekLogin } from "../hooks/useDeepSeekLogin";
import { readableIpcError } from "../model";
import { useI18n } from "../i18n";

interface Props {
  open: boolean;
  harnesses: HarnessConfiguration[];
  onClose: () => void;
  onSave: (harnesses: HarnessConfiguration[]) => Promise<void>;
  onOpenBrowser: (url: string, kind: "codex" | "deepseek", harnessId: HarnessId, code?: string) => void;
}

function cloneHarness(harness: HarnessConfiguration): HarnessConfiguration {
  return {
    ...harness,
    args: [...harness.args],
    env: { ...harness.env },
    ...(harness.verification ? { verification: { ...harness.verification } } : {})
  };
}

/**
 * First-run Harness setup: nothing is enabled implicitly, the user names a
 * command and proves it works before the app is considered ready. It can be
 * dismissed, and the same editor is available later under Settings.
 */
export function HarnessSetupDialog({ open, harnesses, onClose, onSave, onOpenBrowser }: Props) {
  const { t } = useI18n();
  const [drafts, setDrafts] = useState<HarnessConfiguration[]>([]);
  const [reports, setReports] = useState<Record<HarnessId, HarnessProbeReport>>({});
  const [testingId, setTestingId] = useState<HarnessId | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  // Codex may need a sign-in before its models work, so the same Harness-level
  // login is available during first-run setup.
  const codexLogin = useCodexLogin({
    open,
    harnessIds: harnesses.filter((harness) => harness.capabilityProfile === "codex").map((harness) => harness.id),
    onUrl: (targetHarnessId, url, code) => onOpenBrowser(url, "codex", targetHarnessId, code)
  });
  const deepseekLogin = useDeepSeekLogin({
    open,
    harnessIds: harnesses.filter((harness) => harness.capabilityProfile === "deepseek").map((harness) => harness.id),
    onUrl: (targetHarnessId, url) => onOpenBrowser(url, "deepseek", targetHarnessId)
  });

  useEffect(() => {
    if (!open) return;
    setDrafts(harnesses.map(cloneHarness));
    setReports({});
    setTestingId(null);
    setError("");
    // The draft is seeded once per opening; live status updates must not
    // overwrite what the user is typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const readyCount = drafts.filter((harness) => reports[harness.id]?.ok || harness.verification?.ok).length;

  const update = (id: HarnessId, patch: Partial<HarnessConfiguration>) => {
    setDrafts((current) => current.map((harness) => harness.id === id ? { ...harness, ...patch } : harness));
  };

  const test = async (harness: HarnessConfiguration) => {
    setTestingId(harness.id);
    setError("");
    try {
      const report = await window.microlink.testHarnessConfiguration(harness);
      setReports((current) => ({ ...current, [harness.id]: report }));
    } catch (reason) {
      setError(readableIpcError(reason));
    } finally {
      setTestingId(null);
    }
  };

  const start = async () => {
    setSaving(true);
    setError("");
    try {
      await onSave(drafts);
    } catch (reason) {
      setError(readableIpcError(reason));
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop harness-setup-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="harness-setup-dialog modal-panel" role="dialog" aria-modal="true" aria-labelledby="harness-setup-title">
        <header className="modal-header">
          <div>
            <span className="eyebrow">{t("localConnections")}</span>
            <h2 id="harness-setup-title">{t("harnessSetupTitle")}</h2>
            <p>{t("harnessSetupIntro")}</p>
          </div>
          <button className="icon-button" type="button" onClick={onClose} aria-label={t("close")}><X size={17} /></button>
        </header>

        <div className="harness-setup-body">
          {drafts.map((harness) => <HarnessConnectionEditor
            key={harness.id}
            harness={harness}
            defaultOpen
            onChange={(patch) => update(harness.id, patch)}
            onTest={() => void test(harness)}
            testing={testingId === harness.id}
            report={reports[harness.id] ?? null}
            codexLogin={harness.capabilityProfile === "codex" ? {
              state: codexLogin.states[harness.id],
              starting: codexLogin.startingId === harness.id,
              error: codexLogin.error?.harnessId === harness.id ? codexLogin.error.message : "",
              onStart: () => void codexLogin.start(harness.id),
              onCancel: () => void codexLogin.cancel(harness.id)
            } : undefined}
            deepseekLogin={harness.capabilityProfile === "deepseek" ? {
              state: deepseekLogin.states[harness.id],
              starting: deepseekLogin.startingId === harness.id,
              error: deepseekLogin.error?.harnessId === harness.id ? deepseekLogin.error.message : "",
              onStart: () => void deepseekLogin.start(harness.id),
              onCancel: () => void deepseekLogin.cancel(harness.id)
            } : undefined}
          />)}
          {error && <div className="form-error">{error}</div>}
        </div>

        <footer className="modal-footer harness-setup-footer">
          <span className="harness-setup-status">
            {readyCount > 0 ? <><CheckCircle2 size={14} />{t("harnessSetupReady", { count: readyCount })}</> : <><PlugZap size={14} />{t("harnessSetupRequirement")}</>}
          </span>
          <div className="harness-setup-actions">
            <button type="button" className="secondary-button" onClick={onClose}>{t("harnessSetupLater")}</button>
            <button type="button" className="primary-button" disabled={saving || readyCount === 0} onClick={() => void start()}>
              {saving ? <span className="button-spinner" /> : <CheckCircle2 size={15} />}
              {saving ? t("saving") : t("harnessSetupStart")}
            </button>
          </div>
        </footer>
        <p className="harness-setup-note">{t("harnessSetupFooter")}</p>
      </section>
    </div>
  );
}
