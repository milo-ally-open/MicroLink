import { useCallback, useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { AgentId, RuntimeStatus } from "@shared/contracts/agent";
import type { AppLanguage, PersistedAppData } from "@shared/contracts/application";
import {
  clearLegacyApplicationStorage, createConversation, createWorkspace, DEFAULT_WORKSPACE_ID,
  loadConversations, loadUserProfile, loadWorkspaces, readLegacyLanguage, workspaceNameFromPath
} from "../model";
import type { Conversation, ProjectWorkspace, UserProfile } from "../model";

type Translator = (key: string, values?: Record<string, string | number>) => string;

interface Options {
  language: AppLanguage;
  setLanguage: (language: AppLanguage) => void;
  translate: Translator;
  statusRef: MutableRefObject<RuntimeStatus | null>;
  setRuntimeError: Dispatch<SetStateAction<string>>;
}

/** Owns persisted workspace, chat, and profile state plus its Main-process sync. */
export function useApplicationData({ language, setLanguage, translate, statusRef, setRuntimeError }: Options) {
  const [workspaces, setWorkspaces] = useState<ProjectWorkspace[]>(loadWorkspaces);
  const workspacesRef = useRef(workspaces);
  const [conversations, setConversations] = useState<Conversation[]>(loadConversations);
  const [activeId, setActiveId] = useState(conversations[0]?.id ?? "");
  const activeWorkspaceIdRef = useRef(conversations[0]?.workspaceId ?? DEFAULT_WORKSPACE_ID);
  const [userProfile, setUserProfile] = useState<UserProfile>(loadUserProfile);
  const [dataHydrated, setDataHydrated] = useState(false);
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  const translateRef = useRef(translate);
  translateRef.current = translate;

  const persistSnapshot = useCallback((snapshot: PersistedAppData): Promise<void> => {
    const task = saveQueue.current.then(() => window.microlink.saveAppData(snapshot));
    saveQueue.current = task.catch((error: unknown) => {
      setRuntimeError(translateRef.current("databaseSaveError", { error: error instanceof Error ? error.message : String(error) }));
    });
    return task;
  }, [setRuntimeError]);

  useEffect(() => {
    let disposed = false;
    const hydrate = async () => {
      try {
        const stored = await window.microlink.loadAppData();
        const data: PersistedAppData = stored ?? {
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
          await window.microlink.saveAppData({ ...data, workspaces: restoredWorkspaces, conversations: restoredConversations, userProfile: restoredProfile });
          clearLegacyApplicationStorage();
        }
        if (disposed) return;
        workspacesRef.current = restoredWorkspaces;
        setWorkspaces(restoredWorkspaces);
        setConversations(restoredConversations);
        setActiveId(restoredConversations[0]?.id ?? "");
        activeWorkspaceIdRef.current = restoredConversations[0]?.workspaceId ?? restoredWorkspaces[0]?.id ?? DEFAULT_WORKSPACE_ID;
        setUserProfile(restoredProfile);
        setLanguage(data.language === "ja" || data.language === "en" ? data.language : "zh-CN");
        setDataHydrated(true);
      } catch (error) {
        if (disposed) return;
        setRuntimeError(translateRef.current("databaseLoadError", { error: error instanceof Error ? error.message : String(error) }));
        setDataHydrated(true);
      }
    };
    void hydrate();
    return () => { disposed = true; };
  }, [setLanguage, statusRef, setRuntimeError]);

  useEffect(() => { workspacesRef.current = workspaces; }, [workspaces]);

  useEffect(() => {
    if (!dataHydrated) return;
    const snapshot: PersistedAppData = { workspaces, conversations, userProfile, language };
    void persistSnapshot(snapshot).catch(() => undefined);
  }, [conversations, workspaces, userProfile, language, dataHydrated, persistSnapshot]);

  return {
    workspaces, setWorkspaces, workspacesRef,
    conversations, setConversations,
    activeId, setActiveId, activeWorkspaceIdRef,
    userProfile, setUserProfile, dataHydrated, persistSnapshot
  };
}
