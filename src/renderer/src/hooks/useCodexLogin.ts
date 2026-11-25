import { useCallback, useEffect, useRef, useState } from "react";
import type { CodexLoginState, HarnessId } from "@shared/types";
import { readableIpcError } from "../model";

interface Options {
  open: boolean;
  harnessIds: HarnessId[];
  /** Called once per attempt when the page and one-time code are available. */
  onUrl?: (harnessId: HarnessId, url: string, code: string) => void;
  /** Called when a login attempt actually completes. */
  onSignedIn?: (harnessId: HarnessId) => void;
}

export interface CodexLoginControls {
  states: Record<HarnessId, CodexLoginState>;
  startingId: HarnessId | null;
  error: { harnessId: HarnessId; message: string } | null;
  start: (harnessId: HarnessId) => Promise<void>;
  cancel: (harnessId: HarnessId) => Promise<void>;
}

/**
 * Starts and follows the Codex CLI device-code login. Every start is a fresh
 * flow, so the button always opens a browser window, even when Codex is already
 * signed in; the one-time code arrives through the state poll.
 */
export function useCodexLogin({ open, harnessIds, onUrl, onSignedIn }: Options): CodexLoginControls {
  const [states, setStates] = useState<Record<HarnessId, CodexLoginState>>({});
  const [startingId, setStartingId] = useState<HarnessId | null>(null);
  const [error, setError] = useState<CodexLoginControls["error"]>(null);
  const statesRef = useRef(states);
  const onSignedInRef = useRef(onSignedIn);
  onSignedInRef.current = onSignedIn;
  const onUrlRef = useRef(onUrl);
  onUrlRef.current = onUrl;
  const notifiedUrls = useRef(new Set<string>());
  const idsRef = useRef(harnessIds);
  idsRef.current = harnessIds;

  const applyStates = (next: Record<HarnessId, CodexLoginState>) => {
    statesRef.current = next;
    setStates(next);
  };

  const refresh = useCallback(async (ids: HarnessId[]) => {
    if (!ids.length) return;
    const entries = await Promise.all(ids.map(async (id) => {
      try {
        return [id, await window.microlink.getCodexLoginState(id)] as const;
      } catch {
        return [id, statesRef.current[id] ?? { running: false, signedIn: false }] as const;
      }
    }));
    const previous = statesRef.current;
    const next = { ...previous };
    const gained: HarnessId[] = [];
    const ready: Array<{ harnessId: HarnessId; url: string; code: string }> = [];
    for (const [id, state] of entries) {
      next[id] = state;
      if (state.signedIn && previous[id]?.running && !previous[id]?.signedIn) gained.push(id);
      if (state.running && state.url && state.code) {
        const key = `${id}:${state.url}`;
        if (!notifiedUrls.current.has(key)) {
          notifiedUrls.current.add(key);
          ready.push({ harnessId: id, url: state.url, code: state.code });
        }
      }
    }
    applyStates(next);
    for (const item of ready) onUrlRef.current?.(item.harnessId, item.url, item.code);
    for (const id of gained) onSignedInRef.current?.(id);
  }, []);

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
    const ids = runningKey.split(",");
    const timer = setInterval(() => { void refresh(ids); }, 1200);
    return () => clearInterval(timer);
  }, [open, runningKey, refresh]);

  const start = async (harnessId: HarnessId) => {
    setStartingId(harnessId);
    setError(null);
    try {
      await window.microlink.startCodexLogin(harnessId);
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
      await window.microlink.cancelCodexLogin(harnessId);
    } catch (reason) {
      setError({ harnessId, message: readableIpcError(reason) });
    }
    await refresh([harnessId]);
  };

  return { states, startingId, error, start, cancel };
}

