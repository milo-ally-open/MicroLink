import type { FileEntryWithStats, SFTPWrapper } from "ssh2";

/** ssh2 exposes SFTP v3 error status values as numeric Error.code properties. */
export function isRemoteNotFound(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = (error as { code?: unknown }).code;
  return code === 2 || code === 10 || code === "ENOENT" || code === "ENOTDIR" || code === "SSH_FX_NO_SUCH_FILE" || code === "SSH_FX_NO_SUCH_PATH";
}

/** SFTP v3 uses STATUS_EOF to signal the end of a directory handle. */
export function isRemoteEndOfDirectory(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = (error as { code?: unknown }).code;
  return code === 1 || code === "SSH_FX_EOF";
}

/** Read a bounded directory page-by-page; EOF is a successful end marker in SFTP. */
export async function readRemoteDirectory(
  sftp: SFTPWrapper,
  remotePath: string,
  maxEntries: number,
  timeoutMs = 15_000
): Promise<FileEntryWithStats[]> {
  const call = <T>(invoke: (callback: (error: Error | null | undefined, value: T) => void) => void) =>
    new Promise<T>((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        reject(new Error("Remote SFTP operation timed out."));
      }, timeoutMs);
      try {
        invoke((error, value) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (error) reject(error); else resolve(value);
        });
      } catch (error) {
        clearTimeout(timer);
        reject(error);
      }
    });

  const handle = await call<Buffer>((done) => sftp.opendir(remotePath, done));
  const entries: FileEntryWithStats[] = [];
  try {
    while (entries.length < maxEntries) {
      let page: FileEntryWithStats[] | false;
      try {
        page = await call<FileEntryWithStats[] | false>((done) => sftp.readdir(handle, done));
      } catch (error) {
        if (isRemoteEndOfDirectory(error)) break;
        throw error;
      }
      if (page === false || page.length === 0) break;
      entries.push(...page.slice(0, maxEntries - entries.length));
    }
  } finally {
    await call<void>((done) => sftp.close(handle, done)).catch(() => undefined);
  }
  return entries;
}

/** Read remote bytes incrementally and stop as soon as the operation's cap is exceeded. */
export async function readRemoteBuffer(sftp: SFTPWrapper, remotePath: string, maxBytes: number): Promise<Buffer> {
  const stream = sftp.createReadStream(remotePath, { highWaterMark: 64 * 1024 });
  // The async iterator removes its own error listener as soon as iteration ends.
  // ssh2 may still be waiting for the SFTP CLOSE response triggered by its
  // autoClose behavior; if the SSH channel drops in that window, cleanupRequests
  // delivers a late error to this stream after the iterator has already resolved.
  // Keep an error sink for the stream lifetime so that cleanup cannot escape as
  // an uncaught Electron main-process exception. Errors during the read still
  // reject the async iterator and are returned to the caller below.
  stream.on("error", () => undefined);
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for await (const chunk of stream) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += buffer.byteLength;
      if (size > maxBytes) {
        stream.destroy();
        throw new Error(`Remote files larger than ${Math.floor(maxBytes / (1024 * 1024))} MB cannot be read by this operation.`);
      }
      chunks.push(buffer);
    }
  } catch (error) {
    stream.destroy();
    throw error;
  }
  return Buffer.concat(chunks, size);
}
