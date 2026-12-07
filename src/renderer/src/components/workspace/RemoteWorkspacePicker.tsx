import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Check, ChevronDown, ChevronLeft, File, Folder, FolderOpen, Home, Link2, LoaderCircle, Pencil, Plus, RefreshCw, Server, ShieldCheck, Trash2, X } from "lucide-react";
import type { RemoteConnectionInput, RemoteConnectionProfile, RemoteDirectoryEntry, RemoteDirectoryListing, RemoteAuthMethod, WorkspaceFolderAssociation } from "@shared/contracts/workspace";
import { useI18n } from "../../i18n";

interface Props {
  open: boolean;
  onClose: () => void;
  /** Return false when the workspace folder limit would be exceeded. */
  onAttach: (associations: WorkspaceFolderAssociation[]) => boolean;
}

const EMPTY_INPUT: RemoteConnectionInput = { name: "", host: "", port: 22, username: "", authMethod: "password" };

interface SelectedRemoteFolder {
  connectionId: string;
  path: string;
}

/** Cross-platform SFTP folder browser. No local file dialog or remote shell is used. */
export function RemoteWorkspacePicker({ open, onClose, onAttach }: Props) {
  const { t } = useI18n();
  const [connections, setConnections] = useState<RemoteConnectionProfile[]>([]);
  const [connectionId, setConnectionId] = useState("");
  const [path, setPath] = useState("~");
  const [pathInput, setPathInput] = useState("~");
  const [entries, setEntries] = useState<RemoteDirectoryEntry[]>([]);
  const [selectedFolders, setSelectedFolders] = useState<SelectedRemoteFolder[]>([]);
  const [highlightedPath, setHighlightedPath] = useState("");
  const [input, setInput] = useState<RemoteConnectionInput>(EMPTY_INPUT);
  const [adding, setAdding] = useState(false);
  const [editingConnectionId, setEditingConnectionId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadingConnections, setLoadingConnections] = useState(false);
  const [fingerprint, setFingerprint] = useState("");
  const [trusted, setTrusted] = useState(false);
  const [error, setError] = useState("");
  const requestId = useRef(0);

  const authenticationOptions = [
    { value: "password", label: t("remoteAuthPassword") },
    { value: "private-key", label: t("remoteAuthKey") },
    { value: "ssh-agent", label: t("remoteAuthAgent") }
  ] as const;

  const browseTo = useCallback(async (target: string, targetConnectionId = connectionId) => {
    if (!targetConnectionId) return;
    const currentRequest = ++requestId.current;
    setBusy(true);
    setError("");
    try {
      const result: RemoteDirectoryListing = await window.microlink.browseRemoteDirectory(targetConnectionId, target);
      if (currentRequest !== requestId.current) return;
      setPath(result.path);
      setPathInput(result.path);
      setEntries(sortEntries(result.entries));
      setHighlightedPath("");
    } catch (reason) {
      if (currentRequest === requestId.current) setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      if (currentRequest === requestId.current) setBusy(false);
    }
  }, [connectionId]);

  useEffect(() => {
    if (!open) return;
    let current = true;
    setError("");
    setLoadingConnections(true);
    setSelectedFolders([]);
    setEditingConnectionId(null);
    setInput(EMPTY_INPUT);
    void window.microlink.listRemoteConnections()
      .then((profiles) => {
        if (!current) return;
        setConnections(profiles);
        setConnectionId((selected) => profiles.some((profile) => profile.id === selected) ? selected : profiles[0]?.id ?? "");
        setAdding(profiles.length === 0);
      })
      .catch((reason) => { if (current) setError(reason instanceof Error ? reason.message : String(reason)); })
      .finally(() => { if (current) setLoadingConnections(false); });
    return () => { current = false; requestId.current += 1; };
  }, [open]);

  useEffect(() => {
    if (!open || !connectionId) {
      setEntries([]);
      setBusy(false);
      return;
    }
    void browseTo("~", connectionId);
  }, [open, connectionId, browseTo]);

  useEffect(() => {
    if (!open) return;
    const closeOnEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      onClose();
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [open, onClose]);

  if (!open) return null;

  const updateInput = (patch: Partial<RemoteConnectionInput>) => {
    setInput((current) => ({ ...current, ...patch }));
    if ("host" in patch || "port" in patch || "username" in patch || "authMethod" in patch || "password" in patch || "privateKey" in patch || "passphrase" in patch) {
      setFingerprint("");
      setTrusted(false);
    }
  };

  const test = async () => {
    setBusy(true); setError(""); setFingerprint(""); setTrusted(false);
    try {
      const result = await window.microlink.testRemoteConnection(input);
      setFingerprint(result.fingerprint);
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(false); }
  };

  const save = async () => {
    if (!trusted || !fingerprint) return;
    setBusy(true); setError("");
    try {
      const profile = await window.microlink.saveRemoteConnection(input, fingerprint);
      const profiles = await window.microlink.listRemoteConnections();
      setConnections(profiles);
      setConnectionId(profile.id);
      setPath("~"); setPathInput("~"); setAdding(false); setEditingConnectionId(null); setInput(EMPTY_INPUT); setFingerprint(""); setTrusted(false);
      void browseTo("~", profile.id);
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(false); }
  };

  const deleteConnection = async (profile: RemoteConnectionProfile) => {
    if (!window.confirm(t("remoteDeleteHostConfirm", { name: profile.name }))) return;
    setBusy(true);
    setError("");
    try {
      await window.microlink.deleteRemoteConnection(profile.id);
      const profiles = await window.microlink.listRemoteConnections();
      setConnections(profiles);
      setSelectedFolders((current) => current.filter((folder) => folder.connectionId !== profile.id));
      if (editingConnectionId === profile.id) { setEditingConnectionId(null); setInput(EMPTY_INPUT); setAdding(false); }
      if (connectionId === profile.id) {
        setConnectionId(profiles[0]?.id ?? "");
        setPath("~");
        setPathInput("~");
        setAdding(profiles.length === 0);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  };

  const selected = connections.find((item) => item.id === connectionId);
  const parentPath = path === "/" ? "/" : path.replace(/\/+$/, "").split("/").slice(0, -1).join("/") || "/";
  const selectionKey = (folder: SelectedRemoteFolder) => `${folder.connectionId}\0${folder.path}`;
  const hasSelection = (folder: SelectedRemoteFolder) => selectedFolders.some((item) => selectionKey(item) === selectionKey(folder));
  const toggleFolder = (folder: SelectedRemoteFolder) => setSelectedFolders((current) =>
    current.some((item) => selectionKey(item) === selectionKey(folder))
      ? current.filter((item) => selectionKey(item) !== selectionKey(folder))
      : [...current, folder]
  );
  const addCurrentFolder = () => {
    if (!selected || !path) return;
    const folder = { connectionId: selected.id, path };
    if (!hasSelection(folder)) setSelectedFolders((current) => [...current, folder]);
  };
  const attachSelected = () => {
    const associations: WorkspaceFolderAssociation[] = selectedFolders.map((folder) => ({
      id: crypto.randomUUID(), kind: "remote", connectionId: folder.connectionId, path: folder.path
    }));
    if (!associations.length) { setError(t("remoteSelectFoldersFirst")); return; }
    if (!onAttach(associations)) { setError(t("workspaceFolderLimit")); return; }
    onClose();
  };
  const openPath = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    void browseTo(pathInput);
  };
  const changeConnection = (profileId: string) => {
    setConnectionId(profileId);
    setPath("~"); setPathInput("~"); setAdding(false); setEditingConnectionId(null); setInput(EMPTY_INPUT); setFingerprint(""); setTrusted(false); setError("");
  };
  const editConnection = (profile: RemoteConnectionProfile) => {
    setConnectionId(profile.id);
    setAdding(true);
    setEditingConnectionId(profile.id);
    setInput({ id: profile.id, name: profile.name, host: profile.host, port: profile.port, username: profile.username, authMethod: profile.authMethod, ...(profile.identityFile ? { identityFile: profile.identityFile } : {}) });
    setFingerprint(""); setTrusted(false); setError("");
  };
  const startAddingConnection = () => {
    setAdding(true); setEditingConnectionId(null); setInput(EMPTY_INPUT); setFingerprint(""); setTrusted(false); setError("");
  };

  return <div className="remote-browser-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="remote-browser-dialog" role="dialog" aria-modal="true" aria-labelledby="remote-browser-title">
      <header className="remote-browser-header">
        <div className="remote-browser-title-icon"><FolderOpen size={17} /></div>
        <div><span className="eyebrow">{t("linkedRemotePaths")}</span><h2 id="remote-browser-title">{t("remoteBrowserTitle")}</h2><p>{t("remoteBrowserDoubleClickHint")}</p></div>
        <button type="button" className="icon-button" onClick={onClose} aria-label={t("close")}><X size={17} /></button>
      </header>

      <div className="remote-browser-layout">
        <aside className="remote-browser-sidebar">
          <div className="remote-browser-sidebar-heading"><b>{t("remoteConnectionList")}</b><button type="button" className="secondary-button" onClick={startAddingConnection}><Plus size={13} />{t("remoteAddHost")}</button></div>
          <div className="remote-browser-connections">
            {connections.map((profile) => <div key={profile.id} className="remote-browser-connection-item">
              <button type="button" className={`remote-browser-connection ${profile.id === connectionId ? "is-selected" : ""}`} onClick={() => changeConnection(profile.id)}>
                <Server size={15} /><span><b>{profile.name}</b><small>{profile.username}@{profile.host}:{profile.port}</small></span>{profile.id === connectionId && <Check size={14} />}
              </button>
              <button type="button" className="remote-browser-edit-connection" disabled={busy} aria-label={`${t("remoteEditHost")} ${profile.name}`} title={`${t("remoteEditHost")} ${profile.name}`} onClick={() => editConnection(profile)}><Pencil size={14} /></button>
              <button type="button" className="remote-browser-delete-connection" disabled={busy} aria-label={`${t("delete")} ${profile.name}`} title={`${t("delete")} ${profile.name}`} onClick={() => void deleteConnection(profile)}><Trash2 size={14} /></button>
            </div>)}
            {loadingConnections && <div className="remote-browser-empty"><LoaderCircle className="spin" size={14} />{t("loading")}</div>}
            {!loadingConnections && connections.length === 0 && <div className="remote-browser-empty">{t("remoteNoConnections")}</div>}
          </div>
          <div className="remote-selection-panel">
            <div className="remote-selection-heading"><b>{t("remoteSelectedFolders")}</b><span>{selectedFolders.length}</span></div>
            {selectedFolders.length === 0 && <small>{t("remoteNoSelection")}</small>}
            {selectedFolders.map((folder) => {
              const profile = connections.find((item) => item.id === folder.connectionId);
              return <div className="remote-selected-folder" key={selectionKey(folder)}><span><b>{profile?.name ?? folder.connectionId}</b><small>{folder.path}</small></span><button type="button" aria-label={`${t("delete")} ${folder.path}`} onClick={() => setSelectedFolders((current) => current.filter((item) => selectionKey(item) !== selectionKey(folder)))}><X size={13} /></button></div>;
            })}
          </div>
        </aside>

        <main className="remote-browser-main">
          {adding && <div className="remote-connection-form remote-browser-host-form">
            <div className="remote-browser-form-heading"><b>{t(editingConnectionId ? "remoteEditHost" : "remoteAddHost")}</b>{editingConnectionId && <button type="button" className="text-button" disabled={busy} onClick={() => { setAdding(false); setEditingConnectionId(null); setInput(EMPTY_INPUT); setFingerprint(""); setTrusted(false); setError(""); }}>{t("cancel")}</button>}</div>
            <div className="remote-connection-fields">
              <label><span>{t("remoteConnectionName")}</span><input value={input.name} onChange={(event) => updateInput({ name: event.target.value })} maxLength={80} /></label>
              <label><span>{t("remoteHost")}</span><input value={input.host} onChange={(event) => updateInput({ host: event.target.value })} autoCapitalize="off" /></label>
              <label><span>{t("remotePort")}</span><input type="number" min={1} max={65535} value={input.port} onChange={(event) => updateInput({ port: Number(event.target.value) })} /></label>
              <label><span>{t("remoteUsername")}</span><input value={input.username} onChange={(event) => updateInput({ username: event.target.value })} autoCapitalize="off" /></label>
              <div className="remote-auth-field"><span>{t("remoteAuthentication")}</span><RemoteAuthenticationSelect value={input.authMethod} options={authenticationOptions} label={t("remoteAuthentication")} onChange={(authMethod) => updateInput({ authMethod, password: undefined, privateKey: undefined, passphrase: undefined })} /></div>
              {input.authMethod === "password" && <label className="remote-connection-wide"><span>{t("remotePassword")}</span><input type="password" value={input.password ?? ""} onChange={(event) => updateInput({ password: event.target.value })} autoComplete="new-password" placeholder={editingConnectionId ? t("remoteCredentialKeepHint") : ""} /></label>}
              {input.authMethod === "private-key" && <>
                <label className="remote-connection-wide"><span>{t("remotePrivateKey")}</span><textarea rows={4} value={input.privateKey ?? ""} onChange={(event) => updateInput({ privateKey: event.target.value })} spellCheck={false} autoCapitalize="off" placeholder={editingConnectionId ? t("remoteCredentialKeepHint") : ""} /></label>
                <label className="remote-connection-wide"><span>{t("remotePassphrase")}</span><input type="password" value={input.passphrase ?? ""} onChange={(event) => updateInput({ passphrase: event.target.value })} autoComplete="new-password" placeholder={editingConnectionId ? t("remoteCredentialKeepHint") : ""} /></label>
              </>}
            </div>
            {editingConnectionId && <small className="remote-security-note">{t("remoteCredentialKeepHint")}</small>}
            <small className="remote-security-note">{t("remotePrivateKeyHint")}</small>
            <div className="remote-connection-actions"><button type="button" className="secondary-button" disabled={busy} onClick={() => void test()}>{busy ? <LoaderCircle className="spin" size={14} /> : <ShieldCheck size={14} />}{busy ? t("remoteTesting") : t("remoteTestConnection")}</button></div>
            {fingerprint && <div className="remote-fingerprint-check"><b>{t("remoteTestSuccess")}</b><code>{t("remoteFingerprint")}: {fingerprint}</code><label><input type="checkbox" checked={trusted} onChange={(event) => setTrusted(event.target.checked)} />{t("remoteTrustFingerprint")}</label><button type="button" className="primary-button" disabled={!trusted || busy} onClick={() => void save()}>{busy ? t("saving") : t(editingConnectionId ? "remoteSaveHostChanges" : "remoteSaveConnection")}</button></div>}
          </div>}

          {selected && !adding && <>
            <div className="remote-browser-toolbar">
              <button type="button" className="icon-button" disabled={path === "/" || busy} aria-label={t("remoteUp")} title={t("remoteUp")} onClick={() => void browseTo(parentPath)}><ChevronLeft size={16} /></button>
              <button type="button" className="icon-button" disabled={busy} aria-label={t("remoteHome")} title={t("remoteHome")} onClick={() => void browseTo("~")}><Home size={15} /></button>
              <label className="remote-browser-path"><span>{t("remotePath")}</span><input value={pathInput} onChange={(event) => setPathInput(event.target.value)} onKeyDown={openPath} spellCheck={false} /></label>
              <button type="button" className="icon-button" disabled={busy} aria-label={t("remoteRefresh")} title={t("remoteRefresh")} onClick={() => void browseTo(path)}>{busy ? <LoaderCircle className="spin" size={15} /> : <RefreshCw size={15} />}</button>
            </div>
            <div className="remote-browser-location"><Server size={13} /><b>{selected.name}</b><span>/</span><code>{path}</code></div>
            <div className="remote-browser-filelist" aria-busy={busy}>
              <div className="remote-browser-columns"><span></span><span>{t("remoteNameColumn")}</span><span>{t("remoteSizeColumn")}</span><span>{t("remoteModifiedColumn")}</span></div>
              {busy && <div className="remote-browser-empty"><LoaderCircle className="spin" size={16} />{t("loading")}</div>}
              {!busy && entries.map((entry) => {
                const isDirectory = entry.kind === "directory";
                const selectedFolder = { connectionId: selected.id, path: entry.path };
                const checked = isDirectory && hasSelection(selectedFolder);
                return <div key={entry.path} className={`remote-browser-entry ${highlightedPath === entry.path ? "is-active" : ""} ${isDirectory ? "is-directory" : "is-file"}`}>
                  <input type="checkbox" aria-label={`${t("remoteSelectFolder")} ${entry.name}`} disabled={!isDirectory} checked={checked} onChange={() => toggleFolder(selectedFolder)} />
                  <button type="button" className="remote-browser-entry-name" title={isDirectory ? t("remoteDoubleClickToOpen") : entry.name} onClick={() => setHighlightedPath(entry.path)} onDoubleClick={() => { if (isDirectory) void browseTo(entry.path); }}>
                    {isDirectory ? <Folder size={15} /> : <File size={14} />}<span>{entry.name}</span>
                  </button>
                  <small>{isDirectory ? "—" : formatSize(entry.size)}</small>
                  <time>{entry.modifiedAt ? new Date(entry.modifiedAt).toLocaleString() : "—"}</time>
                </div>;
              })}
              {!busy && entries.length === 0 && <div className="remote-browser-empty">{t("remoteDirectoryEmpty")}</div>}
            </div>
          </>}
          {!selected && !adding && !loadingConnections && <div className="remote-browser-empty remote-browser-no-host">{t("remoteNoConnections")}</div>}
          {error && <div className="form-error remote-picker-error">{error}</div>}
        </main>
      </div>

      <footer className="remote-browser-footer">
        <button type="button" className="secondary-button" disabled={!selected || adding || busy} onClick={addCurrentFolder}><Folder size={14} />{t("remoteSelectCurrentFolder")}</button>
        <div><button type="button" className="secondary-button" onClick={onClose}>{t("cancel")}</button><button type="button" className="primary-button" disabled={!selectedFolders.length || busy} onClick={attachSelected}><Link2 size={14} />{t("remoteLinkSelected", { count: selectedFolders.length })}</button></div>
      </footer>
    </section>
  </div>;
}

function sortEntries(entries: RemoteDirectoryEntry[]): RemoteDirectoryEntry[] {
  return [...entries].filter((entry) => entry.name !== "." && entry.name !== "..").sort((left, right) => {
    if (left.kind !== right.kind) return left.kind === "directory" ? -1 : 1;
    return left.name.localeCompare(right.name, undefined, { numeric: true, sensitivity: "base" });
  });
}

function formatSize(size: number): string {
  if (!Number.isFinite(size) || size < 0) return "—";
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  if (size < 1024 * 1024 * 1024) return `${(size / (1024 * 1024)).toFixed(1)} MB`;
  return `${(size / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

function RemoteAuthenticationSelect({ value, options, label, onChange }: {
  value: RemoteAuthMethod;
  options: ReadonlyArray<{ value: RemoteAuthMethod; label: string }>;
  label: string;
  onChange: (value: RemoteAuthMethod) => void;
}) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(Math.max(0, options.findIndex((option) => option.value === value)));
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const selectedIndex = Math.max(0, options.findIndex((option) => option.value === value));

  useEffect(() => {
    if (!open) return;
    const closeFromOutside = (event: PointerEvent) => { if (!rootRef.current?.contains(event.target as Node)) setOpen(false); };
    const closeOnEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault(); setOpen(false); triggerRef.current?.focus();
    };
    document.addEventListener("pointerdown", closeFromOutside, true);
    document.addEventListener("keydown", closeOnEscape);
    return () => { document.removeEventListener("pointerdown", closeFromOutside, true); document.removeEventListener("keydown", closeOnEscape); };
  }, [open]);
  useEffect(() => { if (open) optionRefs.current[activeIndex]?.focus(); }, [open, activeIndex]);

  const focusOption = (index: number) => {
    const next = (index + options.length) % options.length;
    setActiveIndex(next); optionRefs.current[next]?.focus();
  };
  const handleTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault(); setActiveIndex(event.key === "ArrowDown" ? selectedIndex : (selectedIndex + options.length - 1) % options.length); setOpen(true);
  };
  const handleOptionKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key === "ArrowDown") { event.preventDefault(); focusOption(index + 1); }
    else if (event.key === "ArrowUp") { event.preventDefault(); focusOption(index - 1); }
    else if (event.key === "Home") { event.preventDefault(); focusOption(0); }
    else if (event.key === "End") { event.preventDefault(); focusOption(options.length - 1); }
    else if (event.key === "Tab") setOpen(false);
  };

  return <div className="remote-auth-select" ref={rootRef}>
    <button ref={triggerRef} type="button" className="remote-auth-trigger" role="combobox" aria-label={label} aria-haspopup="listbox" aria-expanded={open} onClick={() => { if (!open) setActiveIndex(selectedIndex); setOpen((current) => !current); }} onKeyDown={handleTriggerKeyDown}>
      <span>{options[selectedIndex]?.label}</span><ChevronDown size={14} aria-hidden="true" />
    </button>
    {open && <div className="remote-auth-menu" role="listbox" aria-label={label}>
      {options.map((option, index) => <button ref={(node) => { optionRefs.current[index] = node; }} key={option.value} type="button" role="option" aria-selected={value === option.value} className={`remote-auth-option ${value === option.value ? "is-selected" : ""}`} onClick={() => { onChange(option.value); setOpen(false); triggerRef.current?.focus(); }} onKeyDown={(event) => handleOptionKeyDown(event, index)}>
        <span>{option.label}</span>{value === option.value && <Check size={13} aria-hidden="true" />}
      </button>)}
    </div>}
  </div>;
}
