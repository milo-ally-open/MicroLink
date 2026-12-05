import { useCallback, useState } from "react";

/** Tracks refresh generations per workspace so background changes are retained. */
export function useWorkspaceTodoRevisions() {
  const [revisions, setRevisions] = useState<Record<string, number>>({});
  const markWorkspaceTodoChanged = useCallback((workspaceId: string) => {
    setRevisions((current) => ({ ...current, [workspaceId]: (current[workspaceId] ?? 0) + 1 }));
  }, []);
  return { revisions, markWorkspaceTodoChanged };
}
