import { useEffect, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, ChevronDown, LoaderCircle, LogIn, PlugZap, Trash2 } from "lucide-react";
import type { HarnessCapabilityProfile, HarnessConfiguration, HarnessProbeReport } from "@shared/types";
import { AgentBrandLogo } from "./AgentBrandLogo";
import { useI18n } from "../i18n";

interface Props {
  harness: HarnessConfiguration;
  onChange: (patch: Partial<HarnessConfiguration>) => void;
  onTest: () => void;
  onRemove?: () => void;
  removeHint?: string;
  testing: boolean;
  /** The most recent test in this dialog, or null when it has not been run. */
  report: HarnessProbeReport | null;
  defaultOpen?: boolean;
  /** Nested under a Harness heading: the summary only names the section. */
  compactSummary?: boolean;
  /** Present only where sign-in can be started, i.e. the Harness settings. */
  onAuthenticate?: () => void;
  authenticating?: boolean;
  authenticationUrl?: { url: string; message: string } | null;
  authenticationBrowserError?: string;
  authenticationError?: string;
  onBrowserError?: (message: string) => void;
}

const PROFILES: HarnessCapabilityProfile[] = ["codex", "deepseek", "generic"];

/** `KEY=VALUE` per line; anything malformed is ignored rather than stored. */
export function parseEnvText(text: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!match) continue;
    env[match[1]] = match[2].trim();
  }
  return env;
}

function formatEnvText(env: Record<string, string>): string {
  return Object.entries(env).map(([key, value]) => `${key}=${value}`).join("\n");
}

function formatDuration(durationMs: number): string {
  return durationMs < 1000 ? `${durationMs} ms` : `${(durationMs / 1000).toFixed(1)} s`;
}

/** Model catalogs can be long; keep the panel readable without hiding counts. */
function formatList(values: string[] | undefined, empty: string, visible = 6): string {
  if (!values?.length) return empty;
  if (values.length <= visible) return values.join(" · ");
  return `${values.slice(0, visible).join(" · ")} +${values.length - visible}`;
}

export function HarnessConnectionEditor({ harness, onChange, onTest, onRemove, removeHint, testing, report, defaultOpen = false, compactSummary = false, onAuthenticate, authenticating = false, authenticationUrl = null, authenticationBrowserError = "", authenticationError = "", onBrowserError }: Props) {
  const { t, language } = useI18n();
  const [argsText, setArgsText] = useState(harness.args.join("\n"));
  const [envText, setEnvText] = useState(formatEnvText(harness.env));
  const cardRef = useRef<HTMLDetailsElement>(null);
  const reportRef = useRef<HTMLDivElement>(null);

  // A finished test must be visible: the panel opens and the verdict is
  // scrolled into view even when the user had collapsed the section.
  useEffect(() => {
    if (!report) return;
    if (cardRef.current) cardRef.current.open = true;
    const frame = requestAnimationFrame(() => reportRef.current?.scrollIntoView({ block: "nearest" }));
    return () => cancelAnimationFrame(frame);
  }, [report]);

  const verification = harness.verification;
  const state = report ? (report.ok ? "ok" : "failed") : verification ? (verification.ok ? "ok" : "failed") : "untested";
  const checkedAt = report?.checkedAt ?? verification?.checkedAt;
  const statusLabel = state === "ok"
    ? t("harnessVerifiedAt", { time: checkedAt ? new Date(checkedAt).toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit" }) : "" })
    : state === "failed"
      ? t("harnessVerifyFailedAt", { time: checkedAt ? new Date(checkedAt).toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit" }) : "" })
      : t("harnessUntested");

  const capabilityItems = [
    report?.capabilities?.additionalDirectories ? t("harnessCapAdditionalDirectories") : "",
    report?.capabilities?.sessionList ? t("harnessCapSessionList") : "",
    report?.capabilities?.sessionResume ? t("harnessCapSessionResume") : "",
    report?.capabilities?.systemPrompt ? t("harnessCapSystemPrompt") : ""
  ].filter(Boolean);

  const pickExecutable = async () => {
    try {
      const selected = await window.microlink.chooseHarnessExecutable();
      if (selected) onChange({ command: selected });
    } catch { /* the native picker is optional */ }
  };

  const pickDirectory = async () => {
    try {
      const selected = await window.microlink.chooseHarnessDirectory();
      if (selected) onChange({ cwd: selected });
    } catch { /* the native picker is optional */ }
  };

  return (
    <details className="harness-connection-card" ref={cardRef} open={defaultOpen || undefined}>
      <summary className="harness-connection-summary">
        {compactSummary ? <>
          <span className="harness-connection-summary-copy"><b>{t("harnessConnectionSection")}</b><small>{[harness.command || t("harnessCommandMissing"), ...harness.args].join(" ")}</small></span>
        </> : <>
          <span className={`harness-connection-logo provider-${harness.id}`}><AgentBrandLogo harnessId={harness.id} name={harness.name} /></span>
          <span className="harness-connection-summary-copy">
            <b>{harness.name || t("harnessDefaultName")}</b>
            <small>{[harness.command || t("harnessCommandMissing"), ...harness.args].join(" ")}</small>
          </span>
        </>}
        <span className={`harness-status is-${state}`}><i className="status-led" />{statusLabel}</span>
        <ChevronDown size={15} className="harness-connection-chevron" />
      </summary>

      <div className="harness-connection-body">
        <p className="harness-connection-help">{t("harnessConnectionHelp")}</p>

        <div className="harness-connection-fields">
          <label>
            <span>{t("harnessName")}</span>
            <input value={harness.name} maxLength={60} onChange={(event) => onChange({ name: event.target.value })} />
          </label>
          <label>
            <span>{t("harnessProfile")}</span>
            <select value={harness.capabilityProfile} onChange={(event) => onChange({ capabilityProfile: event.target.value as HarnessCapabilityProfile })}>
              {PROFILES.map((profile) => <option key={profile} value={profile}>{t(profile === "codex" ? "harnessProfileCodex" : profile === "deepseek" ? "harnessProfileDeepSeek" : "harnessProfileGeneric")}</option>)}
            </select>
          </label>
          <label className="harness-connection-field-wide">
            <span>{t("harnessCommand")}</span>
            <div className="harness-field-row">
              <input value={harness.command} spellCheck={false} placeholder={harness.capabilityProfile === "deepseek" ? "dsh" : "codex-acp"} onChange={(event) => onChange({ command: event.target.value })} />
              <button type="button" className="secondary-button" onClick={() => void pickExecutable()}>{t("harnessChooseFile")}</button>
            </div>
          </label>
          <label className="harness-connection-field-wide">
            <span>{t("harnessArguments")} <small>{t("harnessArgumentsHint")}</small></span>
            <textarea
              rows={2}
              value={argsText}
              spellCheck={false}
              placeholder={"--profile\nacp"}
              onChange={(event) => {
                setArgsText(event.target.value);
                // One argument per line keeps paths with spaces intact.
                onChange({ args: event.target.value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean) });
              }}
            />
          </label>
          <label className="harness-connection-field-wide">
            <span>{t("harnessWorkingDirectory")}</span>
            <div className="harness-field-row">
              <input value={harness.cwd} spellCheck={false} placeholder={t("harnessWorkingDirectoryPlaceholder")} onChange={(event) => onChange({ cwd: event.target.value })} />
              <button type="button" className="secondary-button" onClick={() => void pickDirectory()}>{t("harnessChooseFolder")}</button>
            </div>
          </label>
          <label className="harness-connection-field-wide">
            <span>{t("harnessEnv")} <small>{t("harnessEnvHint")}</small></span>
            <textarea
              rows={2}
              value={envText}
              spellCheck={false}
              placeholder={"DSH_HOME=D:\\dsh-home"}
              onChange={(event) => {
                setEnvText(event.target.value);
                onChange({ env: parseEnvText(event.target.value) });
              }}
            />
          </label>
        </div>

        <p className="harness-connection-note">{t("harnessTestReadOnly")}</p>

        <div className="harness-connection-actions">
          <button className="primary-button" type="button" onClick={onTest} disabled={testing || authenticating}>
            {testing ? <LoaderCircle size={14} className="spin" /> : <PlugZap size={14} />}
            {testing ? t("harnessTesting") : t("harnessTestConnection")}
          </button>
          {onAuthenticate && harness.capabilityProfile === "codex" && <button className="secondary-button" type="button" onClick={onAuthenticate} disabled={authenticating || testing}>
            {authenticating ? <LoaderCircle size={14} className="spin" /> : <LogIn size={14} />}
            {authenticating ? t("waitingForDeviceLogin") : t("loginCodex")}
          </button>}
          {onRemove && <button className="secondary-button harness-connection-remove" type="button" onClick={onRemove} disabled={Boolean(removeHint)} title={removeHint || t("harnessRemove")}>
            <Trash2 size={13} />{t("harnessRemove")}
          </button>}
          {removeHint && <small className="harness-connection-remove-hint">{removeHint}</small>}
        </div>

        {onAuthenticate && harness.capabilityProfile === "codex" && <p className="harness-connection-note">{t("harnessCodexLoginHint")}</p>}
        {authenticationError && <p className="model-list-note has-error">{authenticationError}</p>}

        {authenticationUrl && <div className="auth-url-card">
          <div><b>{t("authBrowserHeading")}</b><p>{authenticationUrl.message}</p><code>{authenticationUrl.url}</code></div>
          {authenticationBrowserError && <p className="model-list-note has-error">{t("browserLaunchError", { error: authenticationBrowserError })}</p>}
          <button className="secondary-button" type="button" onClick={() => {
            onBrowserError?.("");
            void window.microlink.openExternal(authenticationUrl.url).catch((reason: unknown) => onBrowserError?.(reason instanceof Error ? reason.message : String(reason)));
          }}>{t("openSystemBrowser")}</button>
        </div>}

        {testing && <div className="harness-test-pending"><LoaderCircle size={13} className="spin" />{t("harnessTestPending")}</div>}

        {report?.ok && <div className="harness-test-report is-ok" ref={reportRef}>
          <header><CheckCircle2 size={15} /><b>{t("harnessTestSuccess")}</b><span>{formatDuration(report.durationMs)}</span></header>
          <dl>
            <dt>{t("harnessAgent")}</dt><dd>{[report.agentName, report.agentVersion].filter(Boolean).join(" ") || t("harnessAgentUnknown")}</dd>
            <dt>{t("harnessProtocol")}</dt><dd>ACP v{report.protocolVersion ?? 1}</dd>
            {report.executable && <><dt>{t("harnessExecutable")}</dt><dd className="is-mono">{report.executable}</dd></>}
            <dt>{t("harnessModels")}</dt><dd>{formatList(report.models, t("harnessNoModels"))}</dd>
            <dt>{t("harnessReasoning")}</dt><dd>{formatList(report.reasoningEfforts, t("harnessNoReasoning"))}</dd>
            <dt>{t("harnessCapabilities")}</dt><dd>{capabilityItems.length ? capabilityItems.join(" · ") : t("harnessCapNone")}</dd>
          </dl>
        </div>}

        {report && !report.ok && <div className="harness-test-report is-error" ref={reportRef}>
          <header><AlertCircle size={15} /><b>{t("harnessTestFailed")}</b><span>{formatDuration(report.durationMs)}</span></header>
          <p>{report.error?.message}</p>
          {report.error?.nextStep && <p className="harness-test-next">{t("harnessNextStep", { step: report.error.nextStep })}</p>}
          {report.error?.stderr && <details className="harness-test-stderr">
            <summary>{t("harnessStderr")}</summary>
            <pre>{report.error.stderr}</pre>
          </details>}
        </div>}
      </div>
    </details>
  );
}
