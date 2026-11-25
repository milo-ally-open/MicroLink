import { useEffect, useRef, useState } from "react";
import type { HarnessId } from "@shared/types";
import { readableIpcError } from "../model";

interface Options {
  open: boolean;
  /** Agents used only to resolve the Harness of a legacy `auth_url` event. */
  agents: Array<{ id: string; harnessId: HarnessId }>;
  /** Called after a successful sign-in, e.g. to reload affected model lists. */
  onAuthenticated?: (harnessId: HarnessId) => void;
}

export interface HarnessAuthenticationState {
  authenticatingHarnessId: HarnessId | null;
  authenticationUrl: { harnessId: HarnessId; url: string; message: string } | null;
  authenticationBrowserError: string;
  authenticationError: { harnessId: HarnessId; message: string } | null;
  setAuthenticationBrowserError: (message: string) => void;
  authenticate: (harnessId: HarnessId) => Promise<void>;
  resetAuthentication: () => void;
}

/**
 * Codex sign-in is a Harness-level action: the OAuth state belongs to the
 * Harness's own home, so the URL and any failure are tracked per Harness and
 * shown wherever that Harness is being configured.
 */
export function useHarnessAuthentication({ open, agents, onAuthenticated }: Options): HarnessAuthenticationState {
  const [authenticatingHarnessId, setAuthenticatingHarnessId] = useState<HarnessId | null>(null);
  const [authenticationUrl, setAuthenticationUrl] = useState<HarnessAuthenticationState["authenticationUrl"]>(null);
  const [authenticationBrowserError, setAuthenticationBrowserError] = useState("");
  const [authenticationError, setAuthenticationError] = useState<HarnessAuthenticationState["authenticationError"]>(null);
  const agentsRef = useRef(agents);
  agentsRef.current = agents;
  const onAuthenticatedRef = useRef(onAuthenticated);
  onAuthenticatedRef.current = onAuthenticated;

  useEffect(() => {
    if (!open) {
      setAuthenticationUrl(null);
      return;
    }
    return window.microlink.onEvent((event) => {
      if (event.type !== "auth_url") return;
      // Harness-level sign-in carries its Harness; an older per-Agent event
      // falls back to that Agent's Harness.
      const harnessId = event.harnessId ?? agentsRef.current.find((agent) => agent.id === event.agentId)?.harnessId;
      if (!harnessId) return;
      setAuthenticationUrl({ harnessId, url: event.url, message: event.message });
      setAuthenticationBrowserError(event.browserError || "");
    });
  }, [open]);

  const resetAuthentication = () => {
    setAuthenticationUrl(null);
    setAuthenticationBrowserError("");
    setAuthenticationError(null);
  };

  const authenticate = async (harnessId: HarnessId) => {
    setAuthenticatingHarnessId(harnessId);
    resetAuthentication();
    let authenticated = false;
    try {
      await window.microlink.authenticateHarness(harnessId);
      authenticated = true;
    } catch (reason) {
      setAuthenticationError({ harnessId, message: readableIpcError(reason) });
    } finally {
      setAuthenticatingHarnessId(null);
      setAuthenticationUrl(null);
    }
    if (authenticated) onAuthenticatedRef.current?.(harnessId);
  };

  return {
    authenticatingHarnessId,
    authenticationUrl,
    authenticationBrowserError,
    authenticationError,
    setAuthenticationBrowserError,
    authenticate,
    resetAuthentication
  };
}
