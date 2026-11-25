import { useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type CSSProperties, type FormEvent, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, ImagePlus, LoaderCircle, Plus, RefreshCw, Save, Trash2, X } from "lucide-react";
import type { AgentConfiguration, AgentId, AgentModelCatalog, AgentUpdate, HarnessConfiguration, HarnessId, HarnessProbeReport, RuntimeStatus } from "@shared/types";
import { AgentBrandLogo } from "./AgentBrandLogo";
import { AgentAvatar } from "./AgentAvatar";
import { HarnessConnectionEditor } from "./HarnessConnectionEditor";
import { ReasoningEffortField } from "./ReasoningEffortField";
import { HarnessUsagePanel } from "./HarnessUsagePanel";
import { harnessName } from "../model";
import { useI18n } from "../i18n";

type ModelLookup = { model: string; state: "loading" } | { model: string; state: "ready"; catalog: AgentModelCatalog } | { model: string; state: "error"; message: string };
type ModelPickerOption = AgentModelCatalog["options"][number] & { kind: "default" | "model" | "custom" };

interface Props {
  open: boolean;
  harnessId: HarnessId | null;
  status: RuntimeStatus | null;
  onClose: () => void;
  onSave: (updates: AgentUpdate[], harnesses: HarnessConfiguration[]) => Promise<void>;
}

function cloneHarness(harness: HarnessConfiguration): HarnessConfiguration {
  return {
    ...harness,
    args: [...harness.args],
    env: { ...harness.env },
    ...(harness.verification ? { verification: { ...harness.verification } } : {})
  };
}

export function SettingsDialog({ open, harnessId, status, onClose, onSave }: Props) {
  const { t } = useI18n();
  const [agents, setAgents] = useState<AgentConfiguration[]>([]);
  const [harnesses, setHarnesses] = useState<HarnessConfiguration[]>([]);
  const [testReports, setTestReports] = useState<Record<HarnessId, HarnessProbeReport>>({});
  const [testingHarnessId, setTestingHarnessId] = useState<HarnessId | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [modelLookups, setModelLookups] = useState<Partial<Record<AgentId, ModelLookup>>>({});
  const [authenticatingAgent, setAuthenticatingAgent] = useState<AgentId | null>(null);
  const [authenticationUrl, setAuthenticationUrl] = useState<{ agentId: AgentId; url: string; message: string } | null>(null);
  const [authenticationBrowserError, setAuthenticationBrowserError] = useState("");
  const modelLookupRequests = useRef<Partial<Record<AgentId, number>>>({});
  const modelLookupState = useRef<Partial<Record<AgentId, ModelLookup>>>({});
  const modelLookupInflight = useRef(new Map<string, Promise<void>>());

  const setModelLookup = (agentId: AgentId, lookup: ModelLookup) => {
    modelLookupState.current[agentId] = lookup;
    setModelLookups((current) => ({ ...current, [agentId]: lookup }));
  };

  const loadModels = async (agent: AgentConfiguration, modelOverride = agent.model, force = false) => {
    const model = modelOverride.trim();
    const current = modelLookupState.current[agent.id];
    if (!force && current?.model === model && current.state === "ready") return;
    const inflightKey = `${agent.id}\0${model}`;
    const existingRequest = modelLookupInflight.current.get(inflightKey);
    if (!force && existingRequest) return existingRequest;
    const requestId = (modelLookupRequests.current[agent.id] ?? 0) + 1;
    modelLookupRequests.current[agent.id] = requestId;
    setModelLookup(agent.id, { state: "loading", model });
    const request = Promise.resolve().then(async () => {
      try {
        const catalog = await window.microlink.listAgentModels(agent.id, model);
        if (modelLookupRequests.current[agent.id] === requestId) setModelLookup(agent.id, { state: "ready", model, catalog });
      } catch (reason) {
        if (modelLookupRequests.current[agent.id] === requestId) setModelLookup(agent.id, {
          state: "error",
          model,
          message: reason instanceof Error ? reason.message : String(reason)
        });
      } finally {
        if (modelLookupInflight.current.get(inflightKey) === request) modelLookupInflight.current.delete(inflightKey);
      }
    });
    modelLookupInflight.current.set(inflightKey, request);
    return request;
  };

  const authenticate = async (agent: AgentConfiguration) => {
    setAuthenticatingAgent(agent.id);
    setAuthenticationUrl(null);
    setAuthenticationBrowserError("");
    let authenticated = false;
    try {
      await window.microlink.authenticateAgent(agent.id);
      authenticated = true;
    } catch (reason) {
      setModelLookup(agent.id, { state: "error", model: agent.model.trim(), message: reason instanceof Error ? reason.message : String(reason) });
    } finally {
      setAuthenticatingAgent(null);
      setAuthenticationUrl(null);
    }
    if (authenticated && agent.harnessProfile === "codex") void loadModels(agent, agent.model, true);
  };

  useEffect(() => {
    if (!open) {
      setAuthenticationUrl(null);
      return;
    }
    return window.microlink.onEvent((event) => {
      if (event.type === "auth_url") {
        setAuthenticationUrl({ agentId: event.agentId, url: event.url, message: event.message });
        setAuthenticationBrowserError(event.browserError || "");
      }
    });
  }, [open]);

  const agentConfigurationKey = JSON.stringify((status?.agents ?? []).map(({ id, harnessId, harnessName, harnessProfile, name, role, description, instructions, avatar, configured, model, reasoningEffort }) => ({ id, harnessId, harnessName, harnessProfile, name, role, description, instructions, avatar, configured, model, reasoningEffort })));

  useEffect(() => {
    if (open) {
      const available = (status?.agents ?? []).map((agent) => ({ ...agent }));
      setAgents(available);
      modelLookupRequests.current = Object.fromEntries(Object.entries(modelLookupRequests.current).map(([id, requestId]) => [id, (requestId ?? 0) + 1]));
      modelLookupState.current = {};
      modelLookupInflight.current.clear();
      setModelLookups({});
      setError("");
      for (const agent of available) if (agent.configured && agent.harnessProfile !== "codex") void loadModels(agent);
    }
  // Runtime status objects can be replaced while the dialog is open. Only reset the
  // draft and reload catalogs when the persisted agent configuration actually changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, harnessId, agentConfigurationKey]);

  useEffect(() => {
    if (!open) return;
    // Harness drafts are independent of Agent drafts: editing a launch command
    // while a model lookup is in flight must not reset what the user typed.
    setHarnesses((status?.harnesses ?? []).map(cloneHarness));
    setTestReports({});
    setTestingHarnessId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, harnessId]);

  if (!open) return null;

  const updateHarness = (id: HarnessId, patch: Partial<HarnessConfiguration>) => {
    setHarnesses((current) => current.map((harness) => harness.id === id ? { ...harness, ...patch } : harness));
  };

  const addHarness = () => {
    setHarnesses((current) => {
      let index = current.length + 1;
      while (current.some((harness) => harness.id === `custom-${index}`)) index += 1;
      const id = `custom-${index}`;
      return [...current, {
        id,
        name: t("harnessDefaultName"),
        description: "",
        command: "",
        args: [],
        cwd: "",
        env: {},
        capabilityProfile: "generic",
        builtIn: false
      }];
    });
  };

  const removeHarness = (id: HarnessId) => {
    setHarnesses((current) => current.filter((harness) => harness.id !== id));
    setTestReports((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
  };

  const testHarness = async (harness: HarnessConfiguration) => {
    setTestingHarnessId(harness.id);
    setError("");
    try {
      const report = await window.microlink.testHarnessConfiguration(harness);
      setTestReports((current) => ({ ...current, [harness.id]: report }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setTestingHarnessId(null);
    }
  };

  const updateAgent = (id: AgentId, field: "name" | "role" | "description" | "avatar" | "model" | "reasoningEffort" | "instructions", value: string) => {
    setAgents((current) => current.map((agent) => agent.id !== id ? agent : { ...agent, [field]: value }));
  };

  const updateModel = (agent: AgentConfiguration, value: string) => {
    updateAgent(agent.id, "model", value);
    if (agent.configured) void loadModels({ ...agent, model: value }, value);
  };

  const removeAgent = (id: AgentId) => setAgents((current) => current.filter((agent) => agent.id !== id));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const unsupportedEffortAgent = agents.find((agent) => {
      if (agent.harnessProfile !== "deepseek" || !agent.reasoningEffort) return false;
      const lookup = modelLookups[agent.id];
      if (lookup?.state === "loading") return true;
      return lookup?.state === "ready" && (!lookup.catalog.reasoningOption?.advertised || !lookup.catalog.reasoningOption.options.some((option) => option.value === agent.reasoningEffort));
    });
    if (unsupportedEffortAgent) {
      setError(modelLookups[unsupportedEffortAgent.id]?.state === "loading" ? t("loadingEffortOptions") : t("unsupportedEffortSave", { name: unsupportedEffortAgent.name }));
      return;
    }
    setSaving(true);
    setError("");
    try {
      await onSave(
        agents.map(({ id, harnessId, name, role, description, instructions, avatar, model, reasoningEffort }) => ({ id, harnessId, name, role, description, instructions, avatar, model, reasoningEffort })),
        harnesses
      );
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="settings-dialog modal-panel" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <header className="modal-header">
          <div><span className="eyebrow">{t("localConnections")}</span><h2 id="settings-title">{harnessId ? t("harnessSettingsTitle", { name: harnessName(status?.harnesses, harnessId) }) : t("harnessGlobalSettingsTitle")}</h2><p>{harnessId ? t("harnessSettingsDescription") : t("harnessGlobalSettingsDescription")}</p></div>
          <button className="icon-button" onClick={onClose} aria-label={t("close")}><X size={17} /></button>
        </header>
        <div className="runtime-facts"><span>{t("nodeRuntime", { version: status?.nodeVersion ?? t("compatibleNodeNotFound") })}</span></div>

        <form onSubmit={(event) => { void submit(event); }}>
          <div className="settings-agent-list">
            {(harnessId ? harnesses.filter((harness) => harness.id === harnessId) : harnesses).map((harness) => {
              const assigned = agents.filter((agent) => agent.harnessId === harness.id);
              const savedAgentCount = (status?.agents ?? []).filter((agent) => agent.harnessId === harness.id).length;
              const removeHint = harnessId !== null ? undefined
                : harnesses.length <= 1 ? t("harnessKeepOne")
                  : savedAgentCount > 0 ? t("harnessDeleteBlocked", { count: savedAgentCount })
                    : undefined;
              return <section className="settings-harness-group" key={harness.id}>
                <div className="settings-harness-heading">
                  <span className={`settings-harness-logo provider-${harness.id}`}><AgentBrandLogo harnessId={harness.id} name={harness.name} /></span>
                  <div><b>{harness.name}</b><small>{t("agentInstanceCount", { count: agents.filter((agent) => agent.harnessId === harness.id).length })}</small></div>
                </div>
                <HarnessConnectionEditor
                  harness={harness}
                  compactSummary
                  onChange={(patch) => updateHarness(harness.id, patch)}
                  onTest={() => void testHarness(harness)}
                  testing={testingHarnessId === harness.id}
                  report={testReports[harness.id] ?? null}
                  onRemove={harnessId === null ? () => removeHarness(harness.id) : undefined}
                  removeHint={removeHint}
                />
                <HarnessUsagePanel harnessId={harness.id} harnessName={harness.name} profile={harness.capabilityProfile} active={open} />
                {assigned.map((agent) => <AgentSettings
                  key={agent.id}
                  agent={agent}
                  update={updateAgent}
                  updateModel={(value) => updateModel(agent, value)}
                  refreshModelList={(value) => loadModels(agent, value)}
                  canRemove
                  onRemove={() => removeAgent(agent.id)}
                  modelLookup={modelLookups[agent.id]}
                  authenticating={authenticatingAgent === agent.id}
                  authenticationUrl={authenticationUrl?.agentId === agent.id ? authenticationUrl : null}
                  authenticationBrowserError={authenticationBrowserError}
                  setAuthenticationBrowserError={setAuthenticationBrowserError}
                  onAuthenticate={() => void authenticate(agent)}
                  onRefreshModels={() => void loadModels(agent, agent.model, true)}
                />)}
                {!assigned.length && <div className="settings-empty-state">{t("noAgentsInHarness")}</div>}
              </section>;
            })}
            {harnessId === null && <div className="settings-harness-add">
              <button type="button" className="secondary-button" onClick={addHarness}><Plus size={14} />{t("harnessAdd")}</button>
              <small>{t("harnessCustomHint")}</small>
            </div>}
          </div>
          {error && <div className="form-error">{error}</div>}
          <footer className="modal-footer"><span>{t("harnessSettingsFooter")}</span><button className="primary-button" type="submit" disabled={saving}>{saving ? <span className="button-spinner" /> : <Save size={15} />}{saving ? t("saving") : t("saveSettings")}</button></footer>
        </form>
      </section>
    </div>
  );
}

function AgentSettings({ agent, update, updateModel, refreshModelList, canRemove, onRemove, modelLookup, authenticating, authenticationUrl, authenticationBrowserError, setAuthenticationBrowserError, onAuthenticate, onRefreshModels }: {
  agent: AgentConfiguration;
  update: (id: AgentId, field: "name" | "role" | "description" | "avatar" | "model" | "reasoningEffort" | "instructions", value: string) => void;
  updateModel: (value: string) => void;
  refreshModelList: (model: string) => Promise<void>;
  canRemove: boolean;
  onRemove: () => void;
  modelLookup?: ModelLookup;
  authenticating: boolean;
  authenticationUrl: { url: string; message: string } | null;
  authenticationBrowserError: string;
  setAuthenticationBrowserError: (message: string) => void;
  onAuthenticate: () => void;
  onRefreshModels: () => void;
}) {
  const { t } = useI18n();
  const [avatarError, setAvatarError] = useState("");
const catalog = modelLookup?.state === "ready" ? modelLookup.catalog : null;
  // An empty model is an explicit choice: defer to the Harness default. Do not
  // replace it with catalog.currentValue, or a default of DeepSeek Flash appears
  // selected and the user's selection is visually lost.
  const selectedValue = agent.model;

  const uploadAvatar = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp", "image/gif"].includes(file.type)) { setAvatarError(t("imageTypes")); return; }
    if (file.size > 1024 * 1024) { setAvatarError(t("avatarSizeLimit")); return; }
    try {
      const avatar = await readImage(file);
      update(agent.id, "avatar", avatar);
      setAvatarError("");
    } catch { setAvatarError(t("avatarReadFailed")); }
  };

  return (
    <details className="agent-settings-card">
      <summary className="agent-settings-summary">
        <AgentAvatar agent={agent} className="agent-avatar agent-settings-summary-avatar" />
        <span className="agent-settings-summary-copy"><b>{agent.name}</b><small>{agent.role} · {agent.model || t("useDefaultModel")}</small></span>
        <span className={`config-state ${agent.configured ? "ready" : "not-ready"}`}><i className="status-led" />{agent.configured ? t("configured") : t("unconfigured")}</span>
        <ChevronDown className="agent-settings-summary-chevron" size={15} />
      </summary>
      <div className="agent-settings-content">
      <div className="agent-settings-heading">
        <div className="agent-avatar-control">
          <label className="agent-avatar-upload" title={t("keepHarnessLogo")}>
            <AgentAvatar agent={agent} />
            <span className="agent-avatar-upload-mark"><ImagePlus size={12} /></span>
            <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={(event) => void uploadAvatar(event)} />
          </label>
          {agent.avatar && <button type="button" className="agent-avatar-reset" title={t("restoreLogo")} aria-label={t("restoreLogo")} onClick={() => update(agent.id, "avatar", "")}><Trash2 size={12} /></button>}
        </div>
        <div className="agent-name-editor"><input value={agent.name} onChange={(event) => update(agent.id, "name", event.target.value)} aria-label={t("agentName")} maxLength={60} /><small>{agent.role}</small></div>
        {canRemove && <button type="button" className="agent-remove-button" title={t("removeAgentInstance")} aria-label={t("removeAgentNamed", { name: agent.name })} onClick={onRemove}><Trash2 size={14} /></button>}
      </div>

      {agent.setupHint && <p className="setup-hint">{agent.setupHint}</p>}
      {avatarError && <p className="avatar-upload-error">{avatarError}</p>}

      <div className="agent-identity-fields">
        <label><span>{t("role")}</span><input value={agent.role} onChange={(event) => update(agent.id, "role", event.target.value)} maxLength={100} /></label>
        <label><span>{t("description")}</span><input value={agent.description} onChange={(event) => update(agent.id, "description", event.target.value)} maxLength={1000} /></label>
      </div>

      <section className="agent-settings-section" aria-labelledby={`model-section-${agent.id}`}>
        <div className="agent-settings-section-heading">
          <div><span className="section-eyebrow">{t("model")}</span><h3 id={`model-section-${agent.id}`}>{t("model")}</h3><p>{t("modelPickerHelp")}</p></div>
          <div className="model-list-actions">
            {agent.harnessProfile === "codex" && <button className="secondary-button" type="button" onClick={onAuthenticate} disabled={authenticating || !agent.configured}>
            {authenticating ? <LoaderCircle size={14} className="spin" /> : null}{authenticating ? t("waitingForDeviceLogin") : t("loginCodex")}
            </button>}
            <button className="secondary-button" type="button" onClick={onRefreshModels} disabled={authenticating || modelLookup?.state === "loading" || !agent.configured}>
              {modelLookup?.state === "loading" ? <LoaderCircle size={14} className="spin" /> : <RefreshCw size={14} />}
              {modelLookup?.state === "loading" ? t("loading") : t("refresh")}
            </button>
          </div>
        </div>

        {authenticationUrl && <div className="auth-url-card">
          <div><b>{t("authBrowserHeading")}</b><p>{authenticationUrl.message}</p><code>{authenticationUrl.url}</code></div>
          {authenticationBrowserError && <p className="model-list-note has-error">{t("browserLaunchError", { error: authenticationBrowserError })}</p>}
          <button className="secondary-button" type="button" onClick={() => {
            setAuthenticationBrowserError("");
            void window.microlink.openExternal(authenticationUrl.url).catch((reason: unknown) => setAuthenticationBrowserError(reason instanceof Error ? reason.message : String(reason)));
          }}>{t("openSystemBrowser")}</button>
        </div>}

        {catalog?.advertised ? <ModelPicker agentId={agent.id} agentName={agent.name} catalog={catalog} value={selectedValue} onChange={updateModel} /> : <div className={`model-list-note model-list-status ${modelLookup?.state === "error" ? "has-error" : ""}`}>
          {modelLookup?.state === "loading" ? t("connectingModelList") : modelLookup?.state === "error" ? t("modelListFailed") : catalog ? t("serverNoModels") : agent.harnessProfile === "codex" ? t("loginToListModels") : agent.setupHint || t("modelsNotLoaded")}
        </div>}

        {modelLookup?.state === "error" && /\b(?:EPERM|EACCES)\b|operation not permitted|permission denied/i.test(modelLookup.message) && <p className="model-list-note has-error">{t("agentStateWriteError")}</p>}
        {modelLookup?.state === "error" && <details className="model-list-error"><summary>{t("viewStartupError")}</summary><pre>{modelLookup.message}</pre></details>}
        {catalog?.advertised && <p className="model-list-note">{t("serverCurrentModel", { model: catalog.currentValue || t("default") })}</p>}

        <label className="agent-model-id-field"><span>{t("agentModelId")} <small>{t("modelIdHelp")}</small></span><input value={agent.model} onChange={(event) => update(agent.id, "model", event.target.value)} onBlur={(event) => { const model = event.currentTarget.value.trim(); if (agent.configured && agent.harnessProfile === "deepseek" && model !== modelLookup?.model) void refreshModelList(model); }} placeholder={agent.harnessProfile === "codex" ? t("codexDefaultModelPlaceholder") : agent.harnessProfile === "deepseek" ? "deepseek-flash" : t("inheritHarnessModel")} spellCheck={false} /></label>
        <ReasoningEffortField profile={agent.harnessProfile} agentId={agent.id} value={agent.reasoningEffort ?? ""} catalog={catalog} loading={modelLookup?.state === "loading"} onChange={(value) => update(agent.id, "reasoningEffort", value)} className="agent-model-id-field" />
      </section>

      <section className="agent-settings-section prompt-settings-section" aria-labelledby={`prompt-section-${agent.id}`}>
        <div className="agent-settings-section-heading prompt-heading"><div><span className="section-eyebrow">{t("instructions")}</span><h3 id={`prompt-section-${agent.id}`}>{t("instructions")}</h3><p>{t("promptPrefixHelp")}</p></div></div>
        <textarea className="agent-instructions-editor" rows={6} value={agent.instructions} onChange={(event) => update(agent.id, "instructions", event.target.value)} spellCheck={false} aria-label={`${agent.name} ${t("instructions")}`} />
      </section>

      </div>
    </details>
  );
}

function ModelPicker({ agentId, agentName, catalog, value, onChange }: {
  agentId: AgentId;
  agentName: string;
  catalog: AgentModelCatalog;
  value: string;
  onChange: (value: string) => void;
}) {
  const { t } = useI18n();
  const pickerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [menuStyle, setMenuStyle] = useState<CSSProperties>();
  const menuId = `agent-model-list-${agentId}`;

  const options: ModelPickerOption[] = [
    { value: "", name: t("useDefaultModel"), description: t("defaultModelDescription"), kind: "default" },
    ...catalog.options.map((option) => ({ ...option, kind: "model" as const })),
    ...(value && !catalog.options.some((option) => option.value === value) ? [{ value, name: `${t("customModel")} · ${value}`, description: t("customModelDescription"), kind: "custom" as const }] : [])
  ];
  const selectedIndex = Math.max(0, options.findIndex((option) => option.value === value));
  const selectedOption = options[selectedIndex];

  useLayoutEffect(() => {
    if (!open) return;
    const updatePosition = () => {
      const trigger = triggerRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const maxHeight = Math.max(160, Math.min(340, window.innerHeight - 32));
      const width = Math.min(Math.max(rect.width, 300), window.innerWidth - 24, 560);
      const left = Math.min(Math.max(12, rect.left), window.innerWidth - width - 12);
      const estimatedHeight = Math.min(options.length * 62 + 12, maxHeight);
      const showAbove = rect.bottom + estimatedHeight + 10 > window.innerHeight && rect.top > estimatedHeight + 10;
      const top = showAbove ? rect.top - estimatedHeight - 8 : rect.bottom + 8;
      setMenuStyle({ position: "fixed", top, left, width, maxHeight });
    };
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open, options.length]);

  useLayoutEffect(() => {
    if (open) optionRefs.current[activeIndex]?.focus({ preventScroll: true });
  }, [open, activeIndex]);

  useEffect(() => {
    if (!open) return;
    setActiveIndex(selectedIndex);
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!pickerRef.current?.contains(target) && !menuRef.current?.contains(target)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, selectedIndex]);

  const moveTo = (index: number) => {
    const next = (index + options.length) % options.length;
    setActiveIndex(next);
    optionRefs.current[next]?.focus();
  };

  const handleTriggerKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex(selectedIndex);
      setOpen(true);
    }
  };

  const handleOptionKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key === "ArrowDown") { event.preventDefault(); moveTo(index + 1); }
    else if (event.key === "ArrowUp") { event.preventDefault(); moveTo(index - 1); }
    else if (event.key === "Home") { event.preventDefault(); moveTo(0); }
    else if (event.key === "End") { event.preventDefault(); moveTo(options.length - 1); }
    else if (event.key === "Escape") { event.preventDefault(); setOpen(false); triggerRef.current?.focus(); }
    else if (event.key === "Tab") setOpen(false);
  };

  const selectOption = (option: ModelPickerOption) => {
    onChange(option.value);
    setOpen(false);
    triggerRef.current?.focus();
  };

  return (
    <div className="model-picker" ref={pickerRef}>
      <button
        ref={triggerRef}
        id={`agent-model-${agentId}`}
        className={`model-picker-trigger ${open ? "is-open" : ""}`}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={t("availableModelsFor", { name: agentName })}
        onClick={() => { if (!open) setActiveIndex(selectedIndex); setOpen((current) => !current); }}
        onKeyDown={handleTriggerKeyDown}
      >
        <span className="model-picker-trigger-copy"><b>{selectedOption.name}</b><small>{selectedOption.kind === "default" ? catalog.currentValue ? t("currentModel", { model: catalog.currentValue }) : t("serverDefault") : selectedOption.value}</small></span>
        <ChevronDown size={16} className="model-picker-chevron" />
      </button>

      {open && menuStyle ? createPortal(<div className="model-picker-menu" ref={menuRef} id={menuId} role="listbox" aria-label={t("availableModelsFor", { name: agentName })} style={menuStyle}>
        {options.map((option, index) => <button
          key={`${option.kind}:${option.value}`}
          ref={(element) => { optionRefs.current[index] = element; }}
          className={`model-picker-option ${index === activeIndex ? "is-active" : ""} ${option.value === value ? "is-selected" : ""}`}
          type="button"
          role="option"
          aria-selected={option.value === value}
          tabIndex={index === activeIndex ? 0 : -1}
          onPointerEnter={() => setActiveIndex(index)}
          onKeyDown={(event) => handleOptionKeyDown(event, index)}
          onClick={() => selectOption(option)}
        >
          <span className="model-picker-option-copy"><b>{option.name}</b><small>{option.description || (option.kind === "default" ? t("useConfiguredServerModel") : option.value)}</small></span>
          {option.value === value && <Check size={15} className="model-picker-check" />}
        </button>)}
      </div>, pickerRef.current?.closest(".modal-backdrop") ?? document.body) : null}
    </div>
  );
}

function readImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Invalid image"));
    reader.onerror = () => reject(reader.error ?? new Error("Could not read image"));
    reader.readAsDataURL(file);
  });
}
