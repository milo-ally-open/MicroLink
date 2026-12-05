import { useCallback, useEffect, useRef, useState } from "react";
import type { CodexLoginState, DeepSeekLoginState, HarnessId } from "@shared/contracts/harness";
import { readableIpcError } from "../model";

/** The fields every Harness sign-in dialect reports; the poll relies on these. */
export interface LoginState {
  running: boolean;
  signedIn: boolean;
  url?: string;
  code?: string;
  updatedAt?: number;
  error?: string;
}

/** What differs between the Codex and DeepSeek sign-in flows. */
export interface LoginAdapter<State extends LoginState> {
  getState(harnessId: HarnessId): Promise<State>;
  start(harnessId: HarnessId): Promise<unknown>;
  cancel(harnessId: HarnessId): Promise<void>;
  /** How often a running sign-in is polled, in milliseconds. */
  pollMs: number;
}

export interface LoginOptions {
  open: boolean;
  /** Harnesses that use this flow; only their state is tracked. */
  harnessIds: HarnessId[];
  /** Called once per attempt when the page and any one-time code are available. */
  onUrl?: (harnessId: HarnessId, url: string, code?: string) => void;
  /** Called when an attempt actually changes the stored account grant. */
  onSignedIn?: (harnessId: HarnessId) => void;
}

export interface LoginControls<State extends LoginState> {
  states: Partial<Record<HarnessId, State>>;
  startingId: HarnessId | null;
  error: { harnessId: HarnessId; message: string } | null;
  start: (harnessId: HarnessId) => Promise<void>;
  cancel: (harnessId: HarnessId) => Promise<void>;
}

const CODEX_LOGIN: LoginAdapter<CodexLoginState> = {
  getState: (harnessId) => window.microlink.getCodexLoginState(harnessId),
  start: (harnessId) => window.microlink.startCodexLogin(harnessId),
  cancel: (harnessId) => window.microlink.cancelCodexLogin(harnessId),
  pollMs: 1200
};

const DEEPSEEK_LOGIN: LoginAdapter<DeepSeekLoginState> = {
  getState: (harnessId) => window.microlink.getDeepSeekLoginState(harnessId),
  start: (harnessId) => window.microlink.startDeepSeekLogin(harnessId),
  cancel: (harnessId) => window.microlink.cancelDeepSeekLogin(harnessId),
  pollMs: 1500
};

/**
 * Follows one Harness-level sign-in flow. The main process owns the CLI or web
 * server; this hook only starts it, polls its state, reports the page URL once
 * per attempt, and stops it when the user is done.
 */
function useHarnessLogin<State extends LoginState>(adapter: LoginAdapter<State>, { open, harnessIds, onUrl, onSignedIn }: LoginOptions): LoginControls<State> {
  const [states, setStates] = useState<Partial<Record<HarnessId, State>>>({});
  const [startingId, setStartingId] = useState<HarnessId | null>(null);
  const [error, setError] = useState<LoginControls<State>["error"]>(null);
  const statesRef = useRef(states);
  const onSignedInRef = useRef(onSignedIn);
  onSignedInRef.current = onSignedIn;
  const onUrlRef = useRef(onUrl);
  onUrlRef.current = onUrl;
  const notifiedUrls = useRef(new Set<string>());
  const idsRef = useRef(harnessIds);
  idsRef.current = harnessIds;

  const refresh = useCallback(async (ids: HarnessId[]) => {
    if (!ids.length) return;
    const entries = await Promise.all(ids.map(async (id) => {
      try {
        return [id, await adapter.getState(id)] as const;
      } catch {
        return [id, statesRef.current[id] ?? ({ running: false, signedIn: false } as State)] as const;
      }
    }));
    const previous = statesRef.current;
    const next: Partial<Record<HarnessId, State>> = { ...previous };
    const gained: HarnessId[] = [];
    const ready: Array<{ harnessId: HarnessId; url: string; code?: string }> = [];
    for (const [id, state] of entries) {
      next[id] = state;
      // A flow only "signs in" when an attempt was already being followed.
      if (state.signedIn && previous[id] && !previous[id].signedIn) gained.push(id);
      if (state.running && state.url) {
        const key = `${id}:${state.url}`;
        if (!notifiedUrls.current.has(key)) {
          notifiedUrls.current.add(key);
          ready.push({ harnessId: id, url: state.url, code: state.code });
        }
      }
    }
    statesRef.current = next;
    setStates(next);
    for (const item of ready) onUrlRef.current?.(item.harnessId, item.url, item.code);
    for (const id of gained) onSignedInRef.current?.(id);
  }, [adapter]);

  useEffect(() => {
    if (!open) return;
    setError(null);
    void refresh(idsRef.current);
  }, [open, refresh]);

  const runningKey = Object.entries(states)
    .filter(([, state]) => state.running)
    .map(([id]) => id)
    .sort()
    .join(",");

  useEffect(() => {
    if (!open || !runningKey) return;
    const ids = runningKey.split(",").filter((id): id is HarnessId => id === "codex" || id === "deepseek");
    const timer = setInterval(() => { void refresh(ids); }, adapter.pollMs);
    return () => clearInterval(timer);
  }, [open, runningKey, refresh, adapter.pollMs]);

  const start = async (harnessId: HarnessId) => {
    setStartingId(harnessId);
    setError(null);
    try {
      await adapter.start(harnessId);
      await refresh([harnessId]);
    } catch (reason) {
      setError({ harnessId, message: readableIpcError(reason) });
      await refresh([harnessId]);
    } finally {
      setStartingId(null);
    }
  };

  const cancel = async (harnessId: HarnessId) => {
    try {
      await adapter.cancel(harnessId);
    } catch (reason) {
      setError({ harnessId, message: readableIpcError(reason) });
    }
    await refresh([harnessId]);
  };

  return { states, startingId, error, start, cancel };
}

/**
 * Codex sign-in always starts a fresh device-code flow, so the button opens a
 * browser window even when Codex is already signed in.
 */
export function useCodexLogin(options: LoginOptions): LoginControls<CodexLoginState> {
  return useHarnessLogin(CODEX_LOGIN, options);
}

/** DeepSeek sign-in hosts dsh's own page in a temporary loopback profile. */
export function useDeepSeekLogin(options: LoginOptions): LoginControls<DeepSeekLoginState> {
  return useHarnessLogin(DEEPSEEK_LOGIN, options);
}
