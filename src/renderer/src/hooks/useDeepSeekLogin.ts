import { useCallback, useEffect, useRef, useState } from "react";
import type { DeepSeekLoginState, HarnessId } from "@shared/types";
import { readableIpcError } from "../model";

interface Options {
  open: boolean;
  /** Harnesses that use the DeepSeek profile; only their state is tracked. */
  harnessIds: HarnessId[];
  /** Called once per attempt when the login page URL is available. */
  onUrl?: (harnessId: HarnessId, url: string) => void;
  /** Called when an attempt actually changes the stored account grant. */
  onSignedIn?: (harnessId: HarnessId) => void;
}

export interface DeepSeekLoginControls {
  states: Record<HarnessId, DeepSeekLoginState>;
  startingId: HarnessId | null;
  error: { harnessId: HarnessId; message: string } | null;
  start: (harnessId: HarnessId) => Promise<void>;
  cancel: (harnessId: HarnessId) => Promise<void>;
}

/**
 * Drives the temporary dsh web profile that hosts DeepSeek sign-in. The main
 * process owns the server; this hook only starts it, follows its state, and
 * stops it when the user is done.
 */
export function useDeepSeekLogin({ open, harnessIds, onUrl, onSignedIn }: Options): DeepSeekLoginControls {
  const [states, setStates] = useState<Record<HarnessId, DeepSeekLoginState>>({});
  const [startingId, setStartingId] = useState<HarnessId | null>(null);
  const [error, setError] = useState<DeepSeekLoginControls["error"]>(null);
  const statesRef = useRef(states);
  const onSignedInRef = useRef(onSignedIn);
  onSignedInRef.current = onSignedIn;
  const onUrlRef = useRef(onUrl);
  onUrlRef.current = onUrl;
  const notifiedUrls = useRef(new Set<string>());
  const idsRef = useRef(harnessIds);
  idsRef.current = harnessIds;

  const applyStates = (next: Record<HarnessId, DeepSeekLoginState>) => {
    statesRef.current = next;
    setStates(next);
  };

  const refresh = useCallback(async (ids: HarnessId[]) => {
    if (!ids.length) return;
    const entries = await Promise.all(ids.map(async (id) => {
      try {
        return [id, await window.microlink.getDeepSeekLoginState(id)] as const;
      } catch {
        return [id, statesRef.current[id] ?? { running: false, signedIn: false }] as const;
      }
    }));
    const previous = statesRef.current;
    const next = { ...previous };
    const gained: HarnessId[] = [];
    const ready: Array<{ harnessId: HarnessId; url: string }> = [];
    for (const [id, state] of entries) {
      next[id] = state;
      if (state.signedIn && previous[id] && !previous[id].signedIn) gained.push(id);
      if (state.running && state.url) {
        const key = `${id}:${state.url}`;
        if (!notifiedUrls.current.has(key)) {
          notifiedUrls.current.add(key);
          ready.push({ harnessId: id, url: state.url });
        }
      }
    }
    applyStates(next);
    for (const item of ready) onUrlRef.current?.(item.harnessId, item.url);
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
    const timer = setInterval(() => { void refresh(ids); }, 1500);
    return () => clearInterval(timer);
  }, [open, runningKey, refresh]);

  const start = async (harnessId: HarnessId) => {
    setStartingId(harnessId);
    setError(null);
    try {
      await window.microlink.startDeepSeekLogin(harnessId);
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
      await window.microlink.cancelDeepSeekLogin(harnessId);
    } catch (reason) {
      setError({ harnessId, message: readableIpcError(reason) });
    }
    await refresh([harnessId]);
  };

  return { states, startingId, error, start, cancel };
}
