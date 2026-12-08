import { useCallback, useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { AgentId, RuntimeStatus } from "@shared/contracts/agent";
import type { AppLanguage, ApplicationDataCommand } from "@shared/contracts/application";
import {
  clearLegacyApplicationStorage, createConversation, createWorkspace, DEFAULT_USER_PROFILE, DEFAULT_WORKSPACE_ID,
  loadConversations, loadUserProfile, loadWorkspaces, readLegacyLanguage, workspaceNameFromPath
} from "../model";
import type { Conversation, ProjectWorkspace, UserProfile } from "../model";

type Translator = (key: string, values?: Record<string, string | number>) => string;

function entityChanges<T extends { id: string }>(previous: T[], next: T[]) {
  const previousById = new Map(previous.map((item) => [item.id, item]));
  const nextById = new Map(next.map((item) => [item.id, item]));
  const upsert = next.filter((item) => {
    const old = previousById.get(item.id);
    return !old || JSON.stringify(old) !== JSON.stringify(item);
  });
  const deleteIds = previous.filter((item) => !nextById.has(item.id)).map((item) => item.id);
  return { upsert, deleteIds };
}

interface Options {
  language: AppLanguage;
  setLanguage: (language: AppLanguage) => void;
  translate: Translator;
  statusRef: MutableRefObject<RuntimeStatus | null>;
  setRuntimeError: Dispatch<SetStateAction<string>>;
}

/** Renderer state is a UI cache; Core is the only writer of persisted application data. */
export function useApplicationData({ setLanguage, translate, statusRef, setRuntimeError }: Options) {
  const [workspaces, setWorkspacesState] = useState<ProjectWorkspace[]>([]);
  const workspacesRef = useRef(workspaces);
  const [conversations, setConversationsState] = useState<Conversation[]>([]);
  const conversationsRef = useRef(conversations);
  const [activeId, setActiveId] = useState("");
  const activeWorkspaceIdRef = useRef(DEFAULT_WORKSPACE_ID);
  const [userProfile, setUserProfileState] = useState<UserProfile>(DEFAULT_USER_PROFILE);
  const userProfileRef = useRef(userProfile);
  const [dataHydrated, setDataHydrated] = useState(false);
  const hydratedRef = useRef(false);
  const pendingWritesRef = useRef<Promise<void>>(Promise.resolve());
  const translateRef = useRef(translate);
  translateRef.current = translate;

  const execute = useCallback((command: ApplicationDataCommand) => {
    const write = pendingWritesRef.current.then(async () => {
      try { await window.core.updateAppData(command); }
      catch (error) {
        setRuntimeError(translateRef.current("databaseSaveError", { error: error instanceof Error ? error.message : String(error) }));
      }
    });
    pendingWritesRef.current = write;
    return write;
  }, [setRuntimeError]);

  const waitForPendingWrites = useCallback(() => pendingWritesRef.current, []);

  const setWorkspaces: Dispatch<SetStateAction<ProjectWorkspace[]>> = useCallback((action) => {
    const previous = workspacesRef.current;
    const next = typeof action === "function" ? action(previous) : action;
    workspacesRef.current = next;
    setWorkspacesState(next);
    if (hydratedRef.current) {
      const changes = entityChanges(previous, next);
      if (changes.upsert.length || changes.deleteIds.length) void execute({ type: "mutate-workspaces", ...changes });
    }
  }, [execute]);

  const setConversations: Dispatch<SetStateAction<Conversation[]>> = useCallback((action) => {
    const previous = conversationsRef.current;
    const next = typeof action === "function" ? action(previous) : action;
    conversationsRef.current = next;
    setConversationsState(next);
    if (hydratedRef.current) {
      const changes = entityChanges(previous, next);
      if (changes.upsert.length || changes.deleteIds.length) void execute({ type: "mutate-conversations", ...changes });
    }
  }, [execute]);

  const setUserProfile: Dispatch<SetStateAction<UserProfile>> = useCallback((action) => {
    const next = typeof action === "function" ? action(userProfileRef.current) : action;
    userProfileRef.current = next;
    setUserProfileState(next);
    if (hydratedRef.current) void execute({ type: "set-user-profile", userProfile: next });
  }, [execute]);

  useEffect(() => {
    let disposed = false;
    const hydrate = async () => {
      try {
        const stored = await window.core.loadAppData();
        const data = stored ?? {
          workspaces: loadWorkspaces(),
          conversations: loadConversations(),
          userProfile: loadUserProfile(),
          language: readLegacyLanguage()
        };
        let restoredWorkspaces = Array.isArray(data.workspaces) ? data.workspaces as ProjectWorkspace[] : [];
        let restoredConversations = Array.isArray(data.conversations) && data.conversations.length
          ? data.conversations as Conversation[]
          : [createConversation(DEFAULT_WORKSPACE_ID)];
        const initialStatus = statusRef.current;
        if (!restoredWorkspaces.length && initialStatus) {
          restoredWorkspaces = [createWorkspace(workspaceNameFromPath(initialStatus.workspace), [initialStatus.workspace], DEFAULT_WORKSPACE_ID)];
        }
        if (restoredWorkspaces.length) {
          const workspaceIds = new Set(restoredWorkspaces.map((workspace) => workspace.id));
          restoredConversations = restoredConversations.map((room) => workspaceIds.has(room.workspaceId)
            ? room
            : { ...room, workspaceId: restoredWorkspaces[0].id });
        }
        const restoredProfile = data.userProfile && typeof data.userProfile.name === "string" ? data.userProfile : loadUserProfile();
        if (!stored) {
          await window.core.updateAppData({ type: "initialize", data: {
            workspaces: restoredWorkspaces,
            conversations: restoredConversations,
            userProfile: restoredProfile,
            language: data.language
          } });
          clearLegacyApplicationStorage();
        }
        if (disposed) return;
        workspacesRef.current = restoredWorkspaces;
        conversationsRef.current = restoredConversations;
        setWorkspacesState(restoredWorkspaces);
        setConversationsState(restoredConversations);
        setActiveId(restoredConversations[0]?.id ?? "");
        activeWorkspaceIdRef.current = restoredConversations[0]?.workspaceId ?? restoredWorkspaces[0]?.id ?? DEFAULT_WORKSPACE_ID;
        setUserProfileState(restoredProfile);
        userProfileRef.current = restoredProfile;
        const restoredLanguage = data.language === "ja" || data.language === "en" ? data.language : "zh-CN";
        setLanguage(restoredLanguage);
        hydratedRef.current = true;
        setDataHydrated(true);
      } catch (error) {
        if (disposed) return;
        setRuntimeError(translateRef.current("databaseLoadError", { error: error instanceof Error ? error.message : String(error) }));
        setDataHydrated(true);
        hydratedRef.current = true;
      }
    };
    void hydrate();
    return () => { disposed = true; };
  }, [setLanguage, statusRef, setRuntimeError]);

  useEffect(() => { workspacesRef.current = workspaces; }, [workspaces]);

  return {
    workspaces, setWorkspaces, workspacesRef,
    conversations, setConversations,
    activeId, setActiveId, activeWorkspaceIdRef,
    userProfile, setUserProfile, dataHydrated, waitForPendingWrites
  };
}
