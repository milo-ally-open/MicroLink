import { useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Bot, ChevronRight, FolderClosed, FolderOpen, FolderPlus, MessageSquareText, Pencil, Plus, Search, SquarePen, Trash2, X } from "lucide-react";
import brandMarkUrl from "../assets/brand-mark.png";
import type { Conversation, ProjectWorkspace, UserProfile } from "../model";
import { formatConversationTime } from "../model";
import { UserAvatar } from "./AgentAvatar";
import { useI18n } from "../i18n";

interface Props {
  workspaces: ProjectWorkspace[];
  conversations: Conversation[];
  activeId: string;
  activeWorkspaceId: string;
  connectedAgents: number;
  profile: UserProfile;
  isOpen: boolean;
  onNew: (workspaceId?: string) => void;
  onSelect: (id: string) => void;
  onDeleteConversation: (id: string) => void;
  onRenameConversation: (id: string, title: string) => void;
  onSelectWorkspace: (id: string) => void;
  onRemoveWorkspace: (id: string) => void;
  onAddFolders: (id: string) => void;
  onEditWorkspace: (id: string) => void;
  onCreateWorkspace: () => void;
  onEditProfile: () => void;
  onRecruitMembers: () => void;
}

export function AppSidebar(props: Props) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [editingConversationId, setEditingConversationId] = useState<string | null>(null);
  const [conversationTitleDraft, setConversationTitleDraft] = useState("");
  const conversationTitleInput = useRef<HTMLInputElement>(null);
  const visibleConversations = useMemo(() => {
    const sorted = [...props.conversations].sort((a, b) => b.updatedAt - a.updatedAt);
    if (!query.trim()) return sorted;
    return sorted.filter((room) => room.title.toLowerCase().includes(query.trim().toLowerCase()));
  }, [props.conversations, query]);
  const visibleIds = new Set(visibleConversations.map((room) => room.id));
  const orderedWorkspaces = [...props.workspaces].sort((a, b) => b.updatedAt - a.updatedAt);

  const beginRenameConversation = (room: Conversation) => {
    setEditingConversationId(room.id);
    setConversationTitleDraft(getConversationTitle(room, t("unnamedConversation")));
    requestAnimationFrame(() => { conversationTitleInput.current?.focus(); conversationTitleInput.current?.select(); });
  };

  const finishRenameConversation = (save: boolean) => {
    const roomId = editingConversationId;
    if (!roomId) return;
    if (save && conversationTitleDraft.trim()) props.onRenameConversation(roomId, conversationTitleDraft.trim());
    setEditingConversationId(null);
  };

  return (
    <aside className={`sidebar ${props.isOpen ? "is-open" : "is-closed"}`} aria-hidden={!props.isOpen} inert={!props.isOpen}>
      <div className="brand-row">
        <img className="brand-mark-image" src={brandMarkUrl} alt="" />
        <div className="brand-copy"><strong>MicroLink</strong><small>{t("workspaceSubtitle")}</small></div>
        <span className="brand-version">0.3</span>
      </div>

      <button className="new-chat-button" onClick={() => props.onNew(props.activeWorkspaceId)}>
        <SquarePen size={16} strokeWidth={1.8} />
        <span>{t("newChat")}</span>
        <kbd>Ctrl N</kbd>
      </button>

      <div className="sidebar-section-heading workspace-section-heading">
        <span>{t("workspaces")}</span>
        <button className="icon-button sidebar-add" aria-label={t("createWorkspace")} title={t("createWorkspace")} onClick={props.onCreateWorkspace}><Plus size={16} /></button>
      </div>
      <label className="conversation-search">
        <Search size={14} />
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("searchConversations")} />
      </label>

      <nav className="conversation-list workspace-list" aria-label={t("workspaceNavigation")}>
        {orderedWorkspaces.length ? orderedWorkspaces.map((workspace) => {
          const rooms = visibleConversations.filter((room) => room.workspaceId === workspace.id);
          const expanded = !collapsed[workspace.id];
          return (
            <section className={`workspace-group ${workspace.id === props.activeWorkspaceId ? "is-active" : ""}`} key={workspace.id}>
              <div className="workspace-group-heading">
                <button type="button" className="workspace-group-toggle" aria-expanded={expanded} aria-label={expanded ? `${t("closeWorkspace")} ${workspace.name}` : `${t("openWorkspace")} ${workspace.name}`} title={expanded ? t("closeWorkspace") : t("openWorkspace")} onClick={() => setCollapsed((current) => ({ ...current, [workspace.id]: !current[workspace.id] }))}>
                  {expanded ? <FolderOpen size={15} strokeWidth={1.8} /> : <FolderClosed size={15} strokeWidth={1.8} />}
                </button>
                <button className="workspace-group-title" onClick={() => props.onSelectWorkspace(workspace.id)} title={workspace.name}>
                  <span>{workspace.name}</span>
                </button>
                <button className="workspace-action" aria-label={`${t("editWorkspace")} ${workspace.name}`} title={t("editWorkspace")} onClick={() => props.onEditWorkspace(workspace.id)}><Pencil size={13} /></button>
                <button className="workspace-action" aria-label={`${t("addFolder")}：${workspace.name}`} title={t("addFolder")} onClick={() => props.onAddFolders(workspace.id)}><FolderPlus size={14} /></button>
                <button className="workspace-action" aria-label={`${t("newWorkspaceChat")}：${workspace.name}`} title={t("newWorkspaceChat")} onClick={() => props.onNew(workspace.id)}><Plus size={15} /></button>
                <button className="workspace-action workspace-remove-action" aria-label={t("removeWorkspaceNamed", { name: workspace.name })} title={t("removeWorkspace")} onClick={() => props.onRemoveWorkspace(workspace.id)}><Trash2 size={13} /></button>
              </div>
              {expanded && <div className="workspace-group-content is-expanded">
                <div className="workspace-group-inner">
                  {!workspace.folders.length && (
                    <button className="workspace-empty-folders" onClick={() => props.onAddFolders(workspace.id)}>{t("addFolderStart")}</button>
                  )}
                  {rooms.filter((room) => visibleIds.has(room.id)).map((room) => (
                    <div key={room.id} className={`conversation-entry ${room.id === props.activeId ? "is-active" : ""}`}>
                      <button className={`conversation-row ${room.id === props.activeId ? "is-active" : ""}`} onClick={() => props.onSelect(room.id)} onDoubleClick={() => beginRenameConversation(room)} title={t("renameConversationHint")}>
                        <MessageSquareText className="conversation-icon" size={14} strokeWidth={1.8} />
                        <span className="conversation-copy"><b>{getConversationTitle(room, t("unnamedConversation"))}</b><small>{room.messages.at(-1)?.text.replace(/\s+/g, " ").slice(0, 48) || t("startCollaboration")}</small></span>
                        <time>{formatConversationTime(room.updatedAt)}</time>
                      </button>
                      <button type="button" className="conversation-delete" aria-label={`${t("delete")} ${t("conversation")} ${getConversationTitle(room, t("unnamedConversation"))}`} title={t("delete")} onClick={() => props.onDeleteConversation(room.id)}><Trash2 size={13} /></button>
                    </div>
                  ))}
                  {rooms.length === 0 && workspace.folders.length > 0 && <div className="workspace-no-sessions">{t("noConversations")}</div>}
                </div>
              </div>}
            </section>
          );
        }) : <div className="sidebar-empty">{t("noWorkspaces")}</div>}
        {query.trim() && visibleConversations.length === 0 && <div className="sidebar-empty">{t("noSearchResults")}</div>}
      </nav>

      {editingConversationId && createPortal(<div className="modal-backdrop conversation-rename-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) finishRenameConversation(false); }}>
        <form className="conversation-rename-dialog modal-panel" role="dialog" aria-modal="true" aria-labelledby="conversation-rename-title" onSubmit={(event) => { event.preventDefault(); finishRenameConversation(true); }} onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); finishRenameConversation(false); } }}>
          <header className="modal-header"><div><h2 id="conversation-rename-title">{t("renameConversation")}</h2><p>{t("renameConversationDescription")}</p></div><button type="button" className="icon-button" aria-label={t("close")} onClick={() => finishRenameConversation(false)}><X size={17} /></button></header>
          <div className="profile-dialog-body"><label className="profile-name-field"><span>{t("conversationName")}</span><input ref={conversationTitleInput} value={conversationTitleDraft} maxLength={80} aria-label={t("renameConversationNamed", { name: conversationTitleDraft })} onChange={(event) => setConversationTitleDraft(event.target.value)} /></label></div>
          <footer className="modal-footer conversation-rename-footer"><div><button type="button" className="secondary-button" onClick={() => finishRenameConversation(false)}>{t("cancel")}</button><button type="submit" className="primary-button" disabled={!conversationTitleDraft.trim()}>{t("save")}</button></div></footer>
        </form>
      </div>, document.querySelector(".app-shell") ?? document.body)}

      <div className="sidebar-bottom">
        <div className="connection-summary"><i className={props.connectedAgents ? "status-led is-on" : "status-led"} /><span>{t("configuredAgents", { count: props.connectedAgents })}</span></div>
        <button className="recruit-members-button" onClick={props.onRecruitMembers}><Bot size={15} strokeWidth={1.8} /><span>{t("recruitMembers")}</span><Plus size={14} className="recruit-members-plus" /></button>
        <button className="profile-row" onClick={props.onEditProfile}>
          <UserAvatar profile={props.profile} className="profile-avatar" />
          <span className="profile-copy"><b>{props.profile.name}</b><small>{t("profile")}</small></span>
          <ChevronRight size={15} strokeWidth={1.8} />
        </button>
      </div>
    </aside>
  );
}

function getConversationTitle(room: Conversation, unnamed: string): string {
  if (!room.title || (room.title === "新的协作" && !room.titleManuallySet && room.messages.length === 0)) return unnamed;
  return room.title;
}
