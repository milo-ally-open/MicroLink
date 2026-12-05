import { useState } from "react";
import { Search } from "lucide-react";
import type { AgentCapabilitySettings } from "@shared/contracts/agent";
import type { CapabilityKind, HarnessCapabilityProfile, HarnessExtensionInventory } from "@shared/contracts/harness";
import { AGENT_CAPABILITY_OPTIONS, type AgentCapabilityOption } from "@shared/agentCapabilities";
import { useI18n } from "../i18n";

interface Props {
  profile: HarnessCapabilityProfile;
  value: AgentCapabilitySettings;
  inventory?: HarnessExtensionInventory | null;
  onChange: (value: AgentCapabilitySettings) => void;
}

const groups: Array<{ kind: CapabilityKind; titleKey: string }> = [
  { kind: "tools", titleKey: "capabilityTools" },
  { kind: "mcpServers", titleKey: "capabilityMcp" },
  { kind: "skills", titleKey: "capabilitySkills" },
  { kind: "plugins", titleKey: "capabilityPlugins" }
];

function optionDescription(kind: CapabilityKind, id: string, profile: HarnessCapabilityProfile, t: (key: string) => string): string {
  if (kind === "mcpServers" && id === "deepseek_mcp_resources") return t("deepseekMcpResourcesDescription");
  if (kind === "mcpServers") return t("communicationMcpDescription");
  if (profile === "deepseek" && kind === "tools" && id === "send_message") return t("deepseekNativeAgentToolDescription");
  if (kind === "skills" && id === "bundled") return t("codexSkillsDescription");
  if (kind === "skills" && id === "skills") return t("deepseekSkillsDescription");
  if (kind === "plugins" && id === "installed") return t("codexPluginsDescription");
  return t("capabilityOptionHelp");
}

export function AgentCapabilitiesEditor({ profile, value, inventory, onChange }: Props) {
  const { t } = useI18n();
  const [search, setSearch] = useState("");
  const [expandedGroups, setExpandedGroups] = useState<Record<CapabilityKind, boolean>>({ tools: true, mcpServers: false, skills: false, plugins: false });
  const options = AGENT_CAPABILITY_OPTIONS[profile];
  const isWindows = typeof navigator !== "undefined" && /Windows/i.test(navigator.userAgent);
  const selectableOptions = (kind: CapabilityKind) => options[kind].filter(({ platform }) =>
    !platform || (platform === "windows") === isWindows
  );

  const setMode = (mode: AgentCapabilitySettings["mode"]) => {
    if (mode === "preset") {
      onChange({ mode, tools: [], mcpServers: [], mcpTools: {}, skills: [], plugins: [] });
      return;
    }
    onChange({
      mode,
      tools: selectableOptions("tools").map(({ id }) => id),
      mcpServers: selectableOptions("mcpServers").map(({ id }) => id),
      mcpTools: Object.fromEntries(selectableOptions("mcpServers").map(({ id, tools }) => [id, tools?.map(({ id: toolId }) => toolId) ?? []])),
      skills: selectableOptions("skills").map(({ id }) => id),
      plugins: selectableOptions("plugins").map(({ id }) => id)
    });
  };

  const setGroup = (kind: CapabilityKind, selected: string[]) => {
    if (kind === "mcpServers") {
      onChange({ ...value, mcpServers: selected });
      return;
    }
    onChange({ ...value, [kind]: selected });
  };

  const setMcpTools = (serverId: string, selected: string[]) => onChange({
    ...value,
    mcpTools: { ...value.mcpTools, [serverId]: selected }
  });

  return (
    <section className="agent-capabilities-editor" aria-label="Tools, MCP, Skills, Plugins">
      <div className="capability-mode-picker" role="group" aria-label={t("capabilityMode")}>
        <button type="button" className={value.mode === "preset" ? "selected" : ""} onClick={() => setMode("preset")}>
          <b>{t("presetMode")}</b><small>{t("presetModeDescription")}</small>
        </button>
        <button type="button" className={value.mode === "custom" ? "selected" : ""} onClick={() => setMode("custom")}>
          <b>{t("customMode")}</b><small>{t("customModeDescription")}</small>
        </button>
      </div>
      {profile === "codex" && <p className="capability-boundary-note">{t("codexNativeToolBoundary")}</p>}
      <label className="capability-search"><Search size={13} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t("searchCapabilities")} /></label>
      <div className="capability-groups">
        {groups.map(({ kind, titleKey }) => {
          const entries = selectableOptions(kind);
          const query = search.trim().toLowerCase();
          const visibleEntries = query
            ? entries.filter(({ label, id, tools: nested }) => {
              const matchesEntry = `${label} ${id}`.toLowerCase().includes(query);
              const matchesTool = nested?.some(({ label: nestedLabel, id: nestedId }) => `${nestedLabel} ${nestedId}`.toLowerCase().includes(query)) ?? false;
              return matchesEntry || matchesTool;
            })
            : entries;
          const availableIds = new Set(entries.map(({ id }) => id));
          const selected = new Set(value.mode === "preset" ? availableIds : value[kind].filter((id) => availableIds.has(id)));
          const allSelected = entries.length > 0 && entries.every(({ id }) => selected.has(id));
          const selectedMcpToolCount = kind === "mcpServers"
            ? entries.reduce((count, server) => count + (value.mode === "preset" ? server.tools?.length ?? 0 : (value.mcpTools[server.id] ?? []).length), 0)
            : 0;
          const discoveredItems = kind === "mcpServers" ? inventory?.mcpServers : kind === "skills" ? inventory?.skills : kind === "plugins" ? inventory?.plugins : undefined;
          const inventoryNote = inventory?.notes[kind];
          return (
            <details className="capability-group" key={kind} open={expandedGroups[kind]} onToggle={(event) => {
              const open = event.currentTarget.open;
              setExpandedGroups((current) => current[kind] === open ? current : { ...current, [kind]: open });
            }}>
              <summary><span>{t(titleKey)}</span><small>{entries.length ? t("capabilitySelectedCount", { selected: selected.size, total: entries.length }) : t(kind === "plugins" ? "capabilityPluginsUnsupported" : "capabilityToolsUnsupported")}</small></summary>
              {entries.length === 0 ? (inventoryNote ? null : <p className="capability-empty-note">{t(kind === "plugins" ? "capabilityPluginsUnsupported" : "capabilityToolsUnsupported")}</p>) : visibleEntries.length === 0 ? <p className="capability-empty-note">{t("noMatchingCapabilities")}</p> : <>
                <div className="capability-group-actions">
                  <small>{value.mode === "preset" ? t("presetAllEnabled") : t("customEnableOnly")}{kind === "mcpServers" ? ` · ${t("mcpToolsSelectedCount", { count: selectedMcpToolCount })}` : ""}</small>
                  {value.mode === "custom" && <button type="button" onClick={() => setGroup(kind, allSelected ? [] : entries.map(({ id }) => id))}>{allSelected ? t("clearCapabilities") : t("selectAllCapabilities")}</button>}
                </div>
                {kind === "mcpServers" ? <div className="capability-options">
                  {visibleEntries.map((server) => <McpServerOption
                    key={server.id}
                    server={server}
                    enabled={selected.has(server.id)}
                    mode={value.mode}
                    selectedTools={value.mode === "preset" ? (server.tools ?? []).map(({ id }) => id) : value.mcpTools[server.id] ?? []}
                    query={query}
                    onToggleServer={() => setGroup("mcpServers", selected.has(server.id) ? [...selected].filter((id) => id !== server.id) : [...selected, server.id])}
                    onToggleTool={(toolId, checked) => {
                      const current = new Set(value.mcpTools[server.id] ?? []);
                      if (checked) current.add(toolId); else current.delete(toolId);
                      setMcpTools(server.id, [...current]);
                    }}
                    description={optionDescription(kind, server.id, profile, t)}
                    toolDescription={server.id === "deepseek_mcp_resources" ? t("deepseekMcpToolDescription") : t("communicationMcpDescription")}
                  />)}
                </div> : <div className="capability-options">
                  {visibleEntries.map(({ id, label }) => <label key={id} className={value.mode === "preset" ? "capability-option is-preset" : "capability-option"}>
                    <input type="checkbox" checked={selected.has(id)} disabled={value.mode === "preset"} onChange={(event) => {
                      const next = new Set(selected);
                      if (event.currentTarget.checked) next.add(id); else next.delete(id);
                      setGroup(kind, [...next]);
                    }} />
                    <span><b>{label}</b><small>{optionDescription(kind, id, profile, t)}</small></span>
                  </label>)}
                </div>}
              </>}
              {(discoveredItems?.length || inventoryNote) ? <details className="capability-inventory">
                <summary><span>{t("capabilityLocalInventory", { count: discoveredItems?.length ?? 0 })}</span><small>{t("capabilityReadOnly")}</small></summary>
                {inventoryNote && <p>{t(inventoryNote)}</p>}
                {discoveredItems?.length ? <ul>{discoveredItems.map((item) => <li key={item}><code>{item}</code></li>)}</ul> : null}
              </details> : null}
            </details>
          );
        })}
      </div>
      <small className="capability-effective-note">{t("capabilityNextSession")}</small>
    </section>
  );
}

interface McpServerOptionProps {
  server: AgentCapabilityOption;
  enabled: boolean;
  mode: AgentCapabilitySettings["mode"];
  selectedTools: string[];
  query: string;
  description: string;
  toolDescription: string;
  onToggleServer(): void;
  onToggleTool(toolId: string, checked: boolean): void;
}

function McpServerOption({ server, enabled, mode, selectedTools, query, description, toolDescription, onToggleServer, onToggleTool }: McpServerOptionProps) {
  const { t } = useI18n();
  const serverMatches = `${server.label} ${server.id}`.toLowerCase().includes(query);
  const tools = server.tools ?? [];
  const visibleTools = query && !serverMatches
    ? tools.filter(({ label, id }) => `${label} ${id}`.toLowerCase().includes(query))
    : tools;
  return <div className="capability-mcp-server">
    <label className={mode === "preset" ? "capability-option is-preset" : "capability-option"}>
      <input type="checkbox" checked={enabled} disabled={mode === "preset"} onChange={onToggleServer} />
      <span><b>{server.label}</b><small>{description}</small></span>
    </label>
    {visibleTools.length > 0 && <div className="capability-mcp-tools" aria-label={t("mcpTools")}>
      {visibleTools.map(({ id, label }) => <label key={id} className={mode === "preset" ? "capability-option capability-mcp-tool is-preset" : "capability-option capability-mcp-tool"}>
        <input type="checkbox" checked={selectedTools.includes(id)} disabled={mode === "preset" || !enabled} onChange={(event) => onToggleTool(id, event.currentTarget.checked)} />
        <span><b>{label}</b><small>{toolDescription}</small></span>
      </label>)}
    </div>}
  </div>;
}
