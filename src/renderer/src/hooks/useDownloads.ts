import { useEffect, useState } from "react";
import type { DownloadItem } from "@shared/contracts/downloads";

/**
 * Mirrors the download list the main process owns. Every browser tab shows the
 * same list, so the hook subscribes to the broadcast instead of polling.
 */
export function useDownloads(): DownloadItem[] {
  const [items, setItems] = useState<DownloadItem[]>([]);

  useEffect(() => {
    let active = true;
    void window.vibestudio.listDownloads()
      .then((list) => { if (active) setItems(list); })
      .catch(() => undefined);
    const unsubscribe = window.vibestudio.onDownloads((list) => setItems(list));
    return () => { active = false; unsubscribe(); };
  }, []);

  return items;
}
