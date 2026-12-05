export type DownloadState = "progressing" | "completed" | "failed" | "cancelled";

export interface DownloadItem {
  id: string;
  name: string;
  url: string;
  /** Absolute destination; present from the moment the transfer starts. */
  path?: string;
  /** Display name of the destination folder, e.g. `Downloads`. */
  folder: string;
  receivedBytes: number;
  totalBytes: number;
  state: DownloadState;
  error?: string;
  /** True when the real Downloads folder was not writable and the file went elsewhere. */
  fallback: boolean;
  startedAt: number;
  updatedAt: number;
  /** Bytes per second over the last progress interval. */
  speedBytesPerSecond: number;
}
