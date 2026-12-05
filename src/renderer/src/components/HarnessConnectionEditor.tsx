import { useEffect, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, ChevronDown, Copy, KeyRound, LoaderCircle, PlugZap, RefreshCw } from "lucide-react";
import type { CodexLoginState, DeepSeekLoginState, HarnessConfiguration, HarnessInstallationInfo, HarnessProbeReport } from "@shared/contracts/harness";
import { AgentBrandLogo } from "./AgentBrandLogo";
import { useI18n } from "../i18n";

interface Props {
  harness: HarnessConfiguration;
  onChange: (patch: Partial<HarnessConfiguration>) => void;
  onTest: () => void;
  testing: boolean;
  /** The most recent test in this dialog, or null when it has not been run. */
  report: HarnessProbeReport | null;
  defaultOpen?: boolean;
  /** Nested under a Harness heading: the summary only names the section. */
  compactSummary?: boolean;
  /** Codex profile only: a fresh device-code login in the in-app browser. */
  codexLogin?: {
    state?: CodexLoginState;
    starting: boolean;
    error: string;
    onStart: () => void;
    onCancel: () => void;
  };
  /** DeepSeek profile only: dsh's own sign-in through a web profile. */
  deepseekLogin?: {
    state?: DeepSeekLoginState;
    starting: boolean;
    error: string;
    onStart: () => void;
    onCancel: () => void;
  };
}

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

export function HarnessConnectionEditor({ harness, onChange, onTest, testing, report, defaultOpen = false, compactSummary = false, codexLogin, deepseekLogin }: Props) {
  const { t, language } = useI18n();
  const [argsText, setArgsText] = useState(harness.args.join("\n"));
  const [envText, setEnvText] = useState(formatEnvText(harness.env));
  const [copiedCode, setCopiedCode] = useState(false);
  const [refreshingInstallation, setRefreshingInstallation] = useState(false);
  const [installationError, setInstallationError] = useState("");
  const cardRef = useRef<HTMLDetailsElement>(null);
  const reportRef = useRef<HTMLDivElement>(null);
  const loginRef = useRef<HTMLDivElement>(null);

  // A sign-in panel must be visible as soon as a login starts.
  useEffect(() => {
    if (!codexLogin?.state?.running && !deepseekLogin?.state?.running) return;
    const frame = requestAnimationFrame(() => loginRef.current?.scrollIntoView({ block: "nearest" }));
    return () => cancelAnimationFrame(frame);
  }, [codexLogin?.state?.running, deepseekLogin?.state?.running]);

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
    (report?.capabilities ?? verification?.capabilities)?.additionalDirectories ? t("harnessCapAdditionalDirectories") : "",
    (report?.capabilities ?? verification?.capabilities)?.sessionList ? t("harnessCapSessionList") : "",
    (report?.capabilities ?? verification?.capabilities)?.sessionResume ? t("harnessCapSessionResume") : "",
    (report?.capabilities ?? verification?.capabilities)?.systemPrompt ? t("harnessCapSystemPrompt") : ""
  ].filter(Boolean);

  const pickExecutable = async () => {
    try {
      const selected = await window.microlink.chooseHarnessExecutable();
      if (selected) onChange({ launchMode: "manual", command: selected });
    } catch { /* the native picker is optional */ }
  };

  const refreshInstallation = async () => {
    setRefreshingInstallation(true);
    setInstallationError("");
    try {
      const harnesses = await window.microlink.refreshHarnessInstallations([harness]);
      const refreshed = harnesses.find((entry) => entry.id === harness.id)?.installation;
      if (refreshed) onChange({ installation: refreshed });
    } catch (error) {
      setInstallationError(error instanceof Error ? error.message : String(error));
    } finally {
      setRefreshingInstallation(false);
    }
  };

  const pickDirectory = async () => {
    try {
      const selected = await window.microlink.chooseHarnessDirectory();
      if (selected) onChange({ cwd: selected });
    } catch { /* the native picker is optional */ }
  };

  const deepseekUpdatedLabel = deepseekLogin?.state?.updatedAt
    ? t("deepseekLoginUpdated", { time: new Date(deepseekLogin.state.updatedAt).toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit" }) })
    : "";
  const codexUpdatedLabel = codexLogin?.state?.updatedAt
    ? t("codexLoginUpdated", { time: new Date(codexLogin.state.updatedAt).toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit" }) })
    : "";
  const automatic = harness.launchMode !== "manual";
  const installation: HarnessInstallationInfo | undefined = harness.installation;
  const installationSource = installation?.source === "desktop" ? t("harnessSourceDesktop")
    : installation?.source === "path" ? t("harnessSourcePath")
      : installation?.source === "managed" ? t("harnessSourceManaged")
        : installation?.source === "manual" ? t("harnessSourceManual") : "";
  const summaryCommand = automatic
    ? installation?.executablePath || t("harnessNotDetected")
    : [harness.command || t("harnessCommandMissing"), ...harness.args].join(" ");

  return (
    <details className="harness-connection-card" ref={cardRef} open={defaultOpen || undefined}>
      <summary className="harness-connection-summary">
        {compactSummary ? <>
          <span className="harness-connection-summary-copy"><b>{t("harnessConnectionSection")}</b><small>{summaryCommand}</small></span>
        </> : <>
          <span className={`harness-connection-logo provider-${harness.id}`}><AgentBrandLogo harnessId={harness.id} name={harness.name} /></span>
          <span className="harness-connection-summary-copy">
            <b>{harness.name || t("harnessDefaultName")}</b>
            <small>{summaryCommand}</small>
          </span>
        </>}
        <span className={`harness-status is-${state}`}><i className="status-led" />{statusLabel}</span>
        <ChevronDown size={15} className="harness-connection-chevron" />
      </summary>

      <div className="harness-connection-body">
        <p className="harness-connection-help">{t("harnessConnectionHelp")}</p>

        <div className="harness-launch-mode" role="group" aria-label={t("harnessConnectionMode")}>
          <button type="button" className={automatic ? "is-selected" : ""} onClick={() => onChange({ launchMode: "auto" })}>{t("harnessModeAuto")}</button>
          <button type="button" className={!automatic ? "is-selected" : ""} onClick={() => onChange({ launchMode: "manual" })}>{t("harnessModeManual")}</button>
        </div>

        {automatic && <section className="harness-installation-card">
          <header>
            <b className={`is-${installation?.state ?? "missing"}`}>{installation?.state === "ready" ? t("harnessDetected") : installation?.state === "bridgeMissing" ? t("harnessBridgeMissing") : t("harnessNotDetected")}</b>
            <div className="harness-installation-actions">
              <button type="button" className="secondary-button" onClick={() => void refreshInstallation()} disabled={refreshingInstallation}>
                {refreshingInstallation ? <LoaderCircle size={13} className="spin" /> : <RefreshCw size={13} />}
                {refreshingInstallation ? t("harnessRefreshing") : t("harnessRefreshInstall")}
              </button>
            </div>
          </header>
          {installation?.executablePath && <div className="harness-installation-row"><span>{t("harnessExecutable")}</span><code title={installation.executablePath}>{installation.executablePath}</code></div>}
          {installationSource && <div className="harness-installation-row"><span>{t("harnessInstallSource")}</span><small>{installationSource}</small></div>}
          {installation?.version && <div className="harness-installation-row"><span>{t("harnessInstalledVersion")}</span><code>{installation.version}{installation.adapterVersion ? ` · ACP ${installation.adapterVersion}` : ""}</code></div>}
          {installation && <div className="harness-installation-row"><span>{t("harnessAccountHome")}</span><code title={installation.accountHomePath}>{installation.accountHomePath}</code></div>}
          {installation && <div className="harness-installation-row"><span>{t("harnessAccountState")}</span><small>{installation.signedIn ? t("harnessSignedIn") : t("harnessSignedOut")}</small></div>}
          {(installation?.detail || installationError) && <p className="harness-installation-detail">{installationError || installation?.detail}</p>}
        </section>}

        {!report && verification?.ok && <div className="harness-test-report is-ok harness-saved-verification">
          <dl>
            <dt>{t("harnessAgent")}</dt><dd>{[verification.agentName, verification.agentVersion].filter(Boolean).join(" ") || t("harnessAgentUnknown")}</dd>
            <dt>{t("harnessProtocol")}</dt><dd>ACP v{verification.protocolVersion ?? 1}</dd>
            <dt>{t("harnessCapabilities")}</dt><dd>{capabilityItems.length ? capabilityItems.join(" · ") : t("harnessCapNone")}</dd>
          </dl>
        </div>}

        <div className="harness-connection-fields">
          {!automatic && <>
          <label className="harness-connection-field-wide">
            <span>{t("harnessCommand")}</span>
            <div className="harness-field-row">
              <input value={harness.command} spellCheck={false} placeholder={harness.capabilityProfile === "deepseek" ? "dsh" : "codex-acp"} onChange={(event) => onChange({ launchMode: "manual", command: event.target.value })} />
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
                onChange({ launchMode: "manual", args: event.target.value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean) });
              }}
            />
          </label>
          </>}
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
          <button className="primary-button" type="button" onClick={onTest} disabled={testing || Boolean(codexLogin?.starting) || Boolean(deepseekLogin?.starting)}>
            {testing ? <LoaderCircle size={14} className="spin" /> : <PlugZap size={14} />}
            {testing ? t("harnessTesting") : t("harnessTestConnection")}
          </button>
          {codexLogin && harness.capabilityProfile === "codex" && <button className="secondary-button" type="button" onClick={codexLogin.onStart} disabled={codexLogin.starting || Boolean(codexLogin.state?.running) || testing}>
            {codexLogin.starting ? <LoaderCircle size={14} className="spin" /> : <KeyRound size={14} />}
            {codexLogin.starting ? t("codexLoginStarting") : codexLogin.state?.signedIn ? t("loginCodexAgain") : t("loginCodex")}
          </button>}
          {deepseekLogin && harness.capabilityProfile === "deepseek" && <button className="secondary-button" type="button" onClick={deepseekLogin.onStart} disabled={deepseekLogin.starting || Boolean(deepseekLogin.state?.running) || testing}>
            {deepseekLogin.starting ? <LoaderCircle size={14} className="spin" /> : <KeyRound size={14} />}
            {deepseekLogin.starting ? t("deepseekLoginStarting") : deepseekLogin.state?.signedIn ? t("deepseekRelogin") : t("deepseekLogin")}
          </button>}
        </div>

        {deepseekLogin?.starting && <p className="harness-connection-note">{t("deepseekLoginSlow")}</p>}

        {codexLogin && harness.capabilityProfile === "codex" && <>
          <p className="harness-connection-note">{t("harnessCodexLoginHint")}</p>
          {codexLogin.state?.running && <div className="harness-login-panel" ref={loginRef}>
            <b>{t("codexLoginOpened")}</b>
            {codexLogin.state.code && <div className="harness-login-code">
              <span>{t("codexLoginCodeLabel")}</span>
              <code>{codexLogin.state.code}</code>
              <button className="secondary-button" type="button" onClick={() => {
                void navigator.clipboard.writeText(codexLogin.state?.code ?? "").then(() => {
                  setCopiedCode(true);
                  window.setTimeout(() => setCopiedCode(false), 1800);
                }).catch(() => undefined);
              }}>{copiedCode ? t("copiedLoginCode") : <><Copy size={12} />{t("copyLoginCode")}</>}</button>
            </div>}
            <small>{t("codexLoginInstructions")}</small>
            {codexUpdatedLabel
              ? <p className="harness-login-success"><CheckCircle2 size={13} />{codexUpdatedLabel}</p>
              : <p>{t("codexLoginWaiting")}</p>}
            {codexLogin.state.error && <p className="model-list-note has-error">{codexLogin.state.error}</p>}
            <div className="harness-login-actions">
              <button className="secondary-button" type="button" onClick={codexLogin.onCancel}>{t("codexLoginCancel")}</button>
            </div>
          </div>}
          {!codexLogin.state?.running && codexUpdatedLabel && <p className="harness-login-success"><CheckCircle2 size={13} />{codexUpdatedLabel}</p>}
          {codexLogin.error && <p className="model-list-note has-error">{codexLogin.error}</p>}
        </>}

        {deepseekLogin && harness.capabilityProfile === "deepseek" && <>
          <p className="harness-connection-note">{t("deepseekLoginHint")}</p>
          {deepseekLogin.state?.running && <div className="harness-login-panel" ref={loginRef}>
            <b>{t("deepseekLoginOpened")}</b>
            <small>{t("deepseekLoginTemp")}</small>
            {deepseekUpdatedLabel
              ? <p className="harness-login-success"><CheckCircle2 size={13} />{deepseekUpdatedLabel}</p>
              : <p>{deepseekLogin.state.signedIn ? t("deepseekLoginAlready") : t("deepseekLoginWaiting")}</p>}
            {deepseekLogin.state.error && <p className="model-list-note has-error">{deepseekLogin.state.error}</p>}
            <div className="harness-login-actions">
              <button className="secondary-button" type="button" onClick={deepseekLogin.onCancel}>{t("deepseekLoginFinish")}</button>
            </div>
          </div>}
          {!deepseekLogin.state?.running && deepseekUpdatedLabel && <p className="harness-login-success"><CheckCircle2 size={13} />{deepseekUpdatedLabel}</p>}
          {deepseekLogin.error && <p className="model-list-note has-error">{deepseekLogin.error}</p>}
        </>}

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
