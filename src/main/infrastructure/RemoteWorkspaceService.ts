import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { Client, type ConnectConfig, type SFTPWrapper, type Stats } from "ssh2";
import type { RemoteConnectionInput, RemoteConnectionProfile, RemoteConnectionTestResult, RemoteDirectoryEntry, RemoteDirectoryListing, WorkspaceFolderAssociation } from "../../shared/contracts/workspace";
import type { WorkspacePreviewAssetKind, WorkspaceFilePreview } from "../../shared/contracts/workspace";
import type { RemoteWorkspacePort } from "../../core/application/ports/RemoteWorkspacePort";
import { MARKDOWN_IMAGE_MIME_TYPES, MIME_TYPES } from "../../shared/workspaceFileTypes";
import { SqliteRemoteConnectionRepository } from "./SqliteRemoteConnectionRepository";
import { isRemoteNotFound, readRemoteBuffer, readRemoteDirectory } from "./remoteWorkspaceIo.ts";

const CONNECT_TIMEOUT_MS = 12_000;
const SFTP_TIMEOUT_MS = 15_000;
const EXEC_TIMEOUT_MS = 60_000;
const MAX_REMOTE_TEXT_BYTES = 5 * 1024 * 1024;
const MAX_REMOTE_COMMAND_OUTPUT_BYTES = 512 * 1024;
const MAX_REMOTE_DIRECTORY_ENTRIES = 1500;
const MAX_REMOTE_WATCH_TARGETS = 64;
const MAX_REMOTE_PREVIEW_BYTES = 32 * 1024 * 1024;
const MAX_REMOTE_MARKDOWN_IMAGE_BYTES = 20 * 1024 * 1024;

/**
 * ssh2 emits channel errors for fatal protocol conditions. Ordinary request and
 * disconnect errors are delivered through operation callbacks. Keep a channel
 * listener so a fatal protocol event cannot become an uncaught main-process error.
 */
function guardSftpChannel(sftp: SFTPWrapper): void {
  sftp.on("error", (error: Error) => {
    if (error.message === "No response from server") return;
    console.warn("[VibeStudio] Remote SFTP channel error:", error.message);
  });
}

export interface RemoteSecretVault {
  isEncryptionAvailable(): boolean;
  encryptString(value: string): Buffer;
  decryptString(value: Buffer): string;
}

interface SecretBundle { password?: string; privateKey?: string; passphrase?: string }

/** SSH/SFTP boundary for remote workspace folders and the Remote Control MCP tools. */
export class RemoteWorkspaceService implements RemoteWorkspacePort {
  private readonly sessionSecrets = new Map<string, SecretBundle>();
  private readonly testedHosts = new Set<string>();
  private readonly watchers = new Map<string, () => void>();
  private readonly activeHostScans = new Set<string>();

  constructor(
    private readonly repository: SqliteRemoteConnectionRepository,
    private readonly vault: RemoteSecretVault,
    private readonly getAssociations: (workspaceId: string) => WorkspaceFolderAssociation[] | null,
    private readonly getAllAssociations: () => WorkspaceFolderAssociation[] = () => []
  ) {}

  listConnections(): RemoteConnectionProfile[] { return this.repository.list(); }

  async testConnection(input: RemoteConnectionInput, trustedFingerprint?: string): Promise<RemoteConnectionTestResult> {
    const normalized = normalizeInput(input);
    const existing = normalized.id ? this.repository.get(normalized.id) : null;
    const secret = await this.resolveInputSecret(normalized, existing);
    const profile = profileOf(normalized, trustedFingerprint ?? "");
    const sameEndpoint = existing && existing.host.toLowerCase() === normalized.host.toLowerCase() && existing.port === normalized.port && existing.username === normalized.username;
    const expectedFingerprint = trustedFingerprint || (sameEndpoint ? existing?.hostFingerprint : undefined);
    const fingerprint = await this.withClient(profile, secret, expectedFingerprint, async (_client, found) => found);
    this.testedHosts.add(trustKey(normalized, fingerprint, secret));
    return { fingerprint, trusted: Boolean(trustedFingerprint && trustedFingerprint === fingerprint), host: `${normalized.host}:${normalized.port}` };
  }

  saveConnection(input: RemoteConnectionInput, trustedFingerprint: string): RemoteConnectionProfile {
    const normalized = normalizeInput(input);
    if (!/^SHA256:[A-Za-z0-9+/=]{20,100}$/.test(trustedFingerprint)) throw new Error("A tested SSH host fingerprint is required before saving this connection.");
    const existing = normalized.id ? this.repository.get(normalized.id) : null;
    const secret = this.resolveInputSecretSync(normalized, existing);
    const testedKey = trustKey(normalized, trustedFingerprint, secret);
    if (!this.testedHosts.has(testedKey)) throw new Error("Test this SSH connection successfully before saving its host fingerprint.");
    this.testedHosts.delete(testedKey);
    if (normalized.authMethod !== "ssh-agent" && !hasSecret(secret)) throw new Error("Authentication details are required.");
    const id = normalized.id && /^[A-Za-z0-9_-]{1,80}$/.test(normalized.id) ? normalized.id : randomUUID();
    const profile = { ...profileOf({ ...normalized, id }, trustedFingerprint), lastTestedAt: Date.now(), credentialStored: false };
    let encrypted: Buffer | null = null;
    this.sessionSecrets.delete(id);
    if (hasSecret(secret)) {
      const serialized = JSON.stringify(secret);
      if (this.vault.isEncryptionAvailable()) {
        encrypted = this.vault.encryptString(serialized);
      } else {
        // Never fall back to plaintext persistence on platforms without OS-backed encryption.
        this.sessionSecrets.set(id, secret);
      }
    }
    this.repository.save({ ...profile, credentialStored: Boolean(encrypted) }, encrypted);
    return this.repository.get(id) ?? profile;
  }

  private async resolveInputSecret(input: RemoteConnectionInput, existing: RemoteConnectionProfile | null): Promise<SecretBundle> {
    const submitted = secretOf(input);
    if (input.authMethod === "ssh-agent") return {};
    if (!existing || existing.authMethod !== input.authMethod || hasSecret(submitted)) return this.mergeSecret(input.authMethod, {}, submitted);
    return this.resolveSecret(existing.id, existing.authMethod);
  }

  private resolveInputSecretSync(input: RemoteConnectionInput, existing: RemoteConnectionProfile | null): SecretBundle {
    const submitted = secretOf(input);
    if (input.authMethod === "ssh-agent") return {};
    if (!existing || existing.authMethod !== input.authMethod || hasSecret(submitted)) return this.mergeSecret(input.authMethod, {}, submitted);
    const session = this.sessionSecrets.get(existing.id);
    if (session) return session;
    const encrypted = this.repository.getEncryptedSecret(existing.id);
    if (!encrypted || !this.vault.isEncryptionAvailable()) throw new Error("This connection's credentials are available only for the current session. Re-enter them and save again on a device with secure credential storage.");
    try { return JSON.parse(this.vault.decryptString(encrypted)) as SecretBundle; }
    catch { throw new Error("Could not decrypt the saved SSH credentials. Re-enter the credentials and save the connection again."); }
  }

  private mergeSecret(authMethod: RemoteConnectionProfile["authMethod"], existing: SecretBundle, submitted: SecretBundle): SecretBundle {
    if (authMethod === "password") return { password: submitted.password ?? existing.password };
    if (authMethod === "private-key") return { privateKey: submitted.privateKey ?? existing.privateKey, passphrase: submitted.passphrase ?? existing.passphrase };
    return {};
  }

  deleteConnection(connectionId: string): void {
    if (this.isConnectionLinked(connectionId)) throw new Error("Remove this host's remote folders from workspaces before deleting its connection.");
    this.sessionSecrets.delete(connectionId);
    this.repository.delete(connectionId);
  }

  async browseDirectory(connectionId: string, remotePath: string): Promise<RemoteDirectoryListing> {
    if (typeof remotePath !== "string" || remotePath.length > 4096 || /\0/.test(remotePath)) throw new Error("Invalid remote directory path.");
    return this.withSavedSftp(connectionId, async (sftp) => {
      const target = await resolveRemotePath(sftp, remotePath);
      const stats = await sftpCall<Stats>(sftp, (done) => sftp.stat(target, done));
      if (!stats.isDirectory()) throw new Error("The selected remote path is not a directory.");
      return { path: target, entries: await this.readDirectory(sftp, target) };
    });
  }

  async listWorkspaceDirectory(workspaceId: string, connectionId: string, remotePath: string): Promise<RemoteDirectoryEntry[]> {
    this.requireLinkedPath(workspaceId, connectionId, remotePath);
    return this.withSavedSftp(connectionId, async (sftp) => this.readDirectory(sftp, await this.resolveLinkedPath(sftp, workspaceId, connectionId, remotePath)));
  }

  async readWorkspaceFile(workspaceId: string, connectionId: string, remotePath: string): Promise<{ content: string; modifiedAt: number; revision: string }> {
    this.requireLinkedPath(workspaceId, connectionId, remotePath);
    return this.withSavedSftp(connectionId, async (sftp) => {
      const target = await this.resolveLinkedPath(sftp, workspaceId, connectionId, remotePath);
      const stats = await sftpCall<Stats>(sftp, (done) => sftp.stat(target, done));
      if (!stats.isFile()) throw new Error("The selected remote path is not a file.");
      if (stats.size > MAX_REMOTE_TEXT_BYTES) throw new Error("Remote text files larger than 5 MB cannot be opened in the workbench.");
      const content = await readRemoteBuffer(sftp, target, MAX_REMOTE_TEXT_BYTES);
      if (content.includes(0)) throw new Error("This remote file appears to be binary and cannot be edited as text.");
      let text: string;
      try { text = new TextDecoder("utf-8", { fatal: true }).decode(content); }
      catch { throw new Error("This remote file is not valid UTF-8 text and cannot be edited safely."); }
      return { content: text, modifiedAt: (stats.mtime ?? 0) * 1000, revision: sha256(content) };
    });
  }

  async writeWorkspaceFile(workspaceId: string, connectionId: string, remotePath: string, content: string, expectedRevision?: string, overwriteExternal = false): Promise<{ modifiedAt: number; revision: string }> {
    this.requireLinkedPath(workspaceId, connectionId, remotePath);
    const bytes = Buffer.from(content, "utf8");
    if (bytes.byteLength > MAX_REMOTE_TEXT_BYTES) throw new Error("Remote text files larger than 5 MB cannot be saved from the workbench.");
    return this.withSavedSftp(connectionId, async (sftp) => {
      const target = await this.resolveLinkedPath(sftp, workspaceId, connectionId, remotePath, true);
      let prior: Stats | null = null;
      try { prior = await sftpCall<Stats>(sftp, (done) => sftp.stat(target, done)); }
      catch (error) { if (!isRemoteNotFound(error)) throw error; }
      if (prior && !prior.isFile()) throw new Error("The selected remote path is not a file.");
      if (prior && expectedRevision && !overwriteExternal) {
        if (prior.size > MAX_REMOTE_TEXT_BYTES) throw new Error("The remote file changed outside the editor. Reload it or explicitly overwrite the external change.");
        const existing = await readRemoteBuffer(sftp, target, MAX_REMOTE_TEXT_BYTES);
        if (sha256(existing) !== expectedRevision) throw new Error("The remote file changed outside the editor. Reload it or explicitly overwrite the external change.");
      }
      await sftpCall<void>(sftp, (done) => sftp.writeFile(target, bytes, done));
      const stats = await sftpCall<Stats>(sftp, (done) => sftp.stat(target, done));
      return { modifiedAt: (stats.mtime ?? 0) * 1000, revision: sha256(bytes) };
    });
  }

  async createWorkspaceTextFile(workspaceId: string, connectionId: string, remoteDirectory: string, fileName: string): Promise<RemoteDirectoryEntry> {
    if (!/^[^/\\\0]{1,180}$/.test(fileName) || fileName === "." || fileName === "..") throw new Error("Invalid remote file name.");
    this.requireLinkedPath(workspaceId, connectionId, remoteDirectory);
    return this.withSavedSftp(connectionId, async (sftp) => {
      const directory = await this.resolveLinkedPath(sftp, workspaceId, connectionId, remoteDirectory);
      const target = await this.resolveLinkedPath(sftp, workspaceId, connectionId, path.posix.join(directory, fileName), true);
      await sftpCall<void>(sftp, (done) => sftp.writeFile(target, "", { flag: "wx" }, done));
      const stats = await sftpCall<Stats>(sftp, (done) => sftp.stat(target, done));
      return { name: fileName, path: target, kind: "file", size: stats.size, modifiedAt: (stats.mtime ?? 0) * 1000 };
    });
  }

  async previewWorkspaceFile(workspaceId: string, connectionId: string, remotePath: string): Promise<WorkspaceFilePreview> {
    const requested = this.requireLinkedPath(workspaceId, connectionId, remotePath);
    const name = path.posix.basename(requested);
    const mime = MIME_TYPES[path.posix.extname(name).toLowerCase()];
    if (!mime) throw new Error("This remote file format does not have an in-app preview.");
    return this.withSavedSftp(connectionId, async (sftp) => {
      const target = await this.resolveLinkedPath(sftp, workspaceId, connectionId, requested);
      const stats = await sftpCall<Stats>(sftp, (done) => sftp.stat(target, done));
      if (!stats.isFile() || stats.size < 1 || stats.size > MAX_REMOTE_PREVIEW_BYTES) throw new Error("This remote file is empty or exceeds the 32 MB in-app preview limit.");
      const bytes = await readRemoteBuffer(sftp, target, MAX_REMOTE_PREVIEW_BYTES);
      return { name, mimeType: mime.mimeType, kind: mime.kind, size: stats.size, modifiedAt: (stats.mtime ?? 0) * 1000, url: `data:${mime.mimeType};base64,${bytes.toString("base64")}` };
    });
  }

  async importWorkspaceMarkdownImage(workspaceId: string, connectionId: string, markdownPath: string, fileName: string, content: Uint8Array): Promise<{ relativePath: string }> {
    const requestedMarkdownFile = this.requireLinkedPath(workspaceId, connectionId, markdownPath);
    if (!/\.(?:md|markdown|mkd|mdown)$/i.test(requestedMarkdownFile)) throw new Error("Images can only be added to a Markdown file.");
    if (!(content instanceof Uint8Array) || content.byteLength < 1 || content.byteLength > MAX_REMOTE_MARKDOWN_IMAGE_BYTES) throw new Error("Markdown images must be between 1 byte and 20 MB.");
    const extension = path.posix.extname(fileName).toLowerCase();
    if (!MARKDOWN_IMAGE_MIME_TYPES[extension]) throw new Error("Supported Markdown images are PNG, JPEG, WebP, GIF, and AVIF.");
    return this.withSavedSftp(connectionId, async (sftp) => {
      const markdownFile = await this.resolveLinkedPath(sftp, workspaceId, connectionId, requestedMarkdownFile);
      const directory = path.posix.dirname(markdownFile);
      const basename = path.posix.basename(markdownFile, path.posix.extname(markdownFile));
      const destination = await this.resolveLinkedPath(sftp, workspaceId, connectionId, path.posix.join(directory, `${basename}-image-${randomUUID().slice(0, 8)}${extension}`), true);
      await sftpCall<void>(sftp, (done) => sftp.writeFile(destination, Buffer.from(content), { flag: "wx" }, done));
      return { relativePath: path.posix.relative(directory, destination) };
    });
  }

  async resolveWorkspaceMarkdownImage(workspaceId: string, connectionId: string, markdownPath: string, imageSource: string): Promise<string | null> {
    if (!imageSource || imageSource.length > 4096) return null;
    const source = imageSource.trim().replace(/^<([\s\S]*)>$/, "$1");
    if (!source || source.startsWith("/") || source.startsWith("\\\\") || /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(source)) return null;
    let relative: string;
    try { relative = decodeURIComponent(source.split(/[?#]/, 1)[0]); } catch { return null; }
    if (!relative || relative.includes("\0")) return null;
    const markdownFile = this.requireLinkedPath(workspaceId, connectionId, markdownPath);
    const requestedTarget = path.posix.resolve(path.posix.dirname(markdownFile), relative.replace(/\\/g, "/"));
    if (!this.isPathLinked(workspaceId, connectionId, requestedTarget)) return null;
    const mime = MARKDOWN_IMAGE_MIME_TYPES[path.posix.extname(requestedTarget).toLowerCase()];
    if (!mime) return null;
    try {
      return await this.withSavedSftp(connectionId, async (sftp) => {
        const target = await this.resolveLinkedPath(sftp, workspaceId, connectionId, requestedTarget);
        const stats = await sftpCall<Stats>(sftp, (done) => sftp.stat(target, done));
        if (!stats.isFile() || stats.size < 1 || stats.size > MAX_REMOTE_MARKDOWN_IMAGE_BYTES) return null;
        const bytes = await readRemoteBuffer(sftp, target, MAX_REMOTE_MARKDOWN_IMAGE_BYTES);
        return `data:${mime};base64,${bytes.toString("base64")}`;
      });
    } catch { return null; }
  }

  async executeWorkspaceCommand(workspaceId: string, connectionId: string, cwd: string, command: string): Promise<{ exitCode: number | null; stdout: string; stderr: string; outputTruncated: boolean }> {
    if (!command.trim() || command.length > 12_000 || /\0/.test(command)) throw new Error("Invalid remote command.");
    this.requireLinkedPath(workspaceId, connectionId, cwd);
    return this.withSavedClient(connectionId, async (client) => {
      const directory = await this.resolveLinkedPath(await this.openSftp(client), workspaceId, connectionId, cwd);
      const shellCommand = `cd -- ${quotePosix(directory)} && ${command}`;
      return new Promise((resolve, reject) => {
      let stdout: Buffer<ArrayBufferLike> = Buffer.alloc(0);
      let stderr: Buffer<ArrayBufferLike> = Buffer.alloc(0);
      let truncated = false;
      let settled = false;
      let channel: import("ssh2").ClientChannel | null = null;
      const timer = setTimeout(() => {
        channel?.close();
        if (!settled) { settled = true; reject(new Error("Remote command exceeded the 60 second execution limit.")); }
      }, EXEC_TIMEOUT_MS);
      const append = (current: Buffer<ArrayBufferLike>, chunk: Buffer<ArrayBufferLike>): Buffer<ArrayBufferLike> => {
        const remaining = MAX_REMOTE_COMMAND_OUTPUT_BYTES - stdout.byteLength - stderr.byteLength;
        if (remaining <= 0) { truncated = true; channel?.close(); return current; }
        if (chunk.byteLength > remaining) truncated = true;
        return Buffer.concat([current, chunk.subarray(0, Math.max(0, remaining))]);
      };
      client.exec(shellCommand, (error, stream) => {
        if (error) { clearTimeout(timer); settled = true; reject(error); return; }
        channel = stream;
        stream.on("data", (chunk: Buffer) => { stdout = append(stdout, Buffer.from(chunk)); });
        stream.stderr.on("data", (chunk: Buffer) => { stderr = append(stderr, Buffer.from(chunk)); });
        stream.once("error", (streamError: Error) => {
          clearTimeout(timer);
          if (!settled) { settled = true; reject(streamError); }
        });
        stream.once("close", (code: number | null) => {
          clearTimeout(timer);
          if (settled) return;
          settled = true;
          resolve({ exitCode: code, stdout: stdout.toString("utf8"), stderr: stderr.toString("utf8"), outputTruncated: truncated });
        });
      });
      });
    });
  }

  /** Only metadata for linked remote directories is polled; no whole-host crawl is performed. */
  async watchWorkspace(workspaceId: string, subscriptionId: string, targets: Array<{ folderIndex: number; relativePath: string }>, listener: (change: { folderIndex: number; relativePath: string; kind: "add" | "change" | "unlink" | "addDir" | "unlinkDir"; size: number; modifiedAt: number }) => void, isForeground: () => boolean): Promise<() => void> {
    this.watchers.get(subscriptionId)?.();
    const associations = this.getAssociations(workspaceId) ?? [];
    const remoteTargets = targets.slice(0, MAX_REMOTE_WATCH_TARGETS).flatMap((target) => {
      const association = associations[target.folderIndex];
      if (!association || association.kind !== "remote") return [];
      const absolute = target.relativePath ? path.posix.resolve(association.path, ...target.relativePath.split(/[\\/]+/)) : association.path;
      return [{ ...target, connectionId: association.connectionId, path: this.requireLinkedPath(workspaceId, association.connectionId, absolute) }];
    });
    if (!remoteTargets.length) return () => undefined;
    let stopped = false;
    let running = false;
    const snapshots = new Map<string, Map<string, RemoteDirectoryEntry>>();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const groups = new Map<string, typeof remoteTargets>();
    for (const target of remoteTargets) groups.set(target.connectionId, [...(groups.get(target.connectionId) ?? []), target]);
    const publishDiff = (target: typeof remoteTargets[number], entries: RemoteDirectoryEntry[]) => {
      const next = new Map(entries.map((entry) => [entry.name, entry]));
      const key = `${target.folderIndex}:${target.path}`;
      const previous = snapshots.get(key);
      if (previous) {
        for (const [name, entry] of next) {
          const before = previous.get(name);
          const changed = before && (before.size !== entry.size || before.modifiedAt !== entry.modifiedAt || before.kind !== entry.kind);
          if (!before || changed) listener({ folderIndex: target.folderIndex, relativePath: path.posix.join(target.relativePath, name), kind: !before ? entry.kind === "directory" ? "addDir" : "add" : "change", size: entry.size, modifiedAt: entry.modifiedAt });
        }
        for (const [name, entry] of previous) if (!next.has(name)) listener({ folderIndex: target.folderIndex, relativePath: path.posix.join(target.relativePath, name), kind: entry.kind === "directory" ? "unlinkDir" : "unlink", size: 0, modifiedAt: Date.now() });
      }
      snapshots.set(key, next);
    };
    const poll = async () => {
      if (stopped || running) return;
      running = true;
      try {
        for (const [connectionId, hostTargets] of groups) {
          if (stopped) break;
          // Multiple open workbench tabs can watch the same host. Skip overlapping
          // scans instead of queueing SSH work that would accumulate while offline.
          if (this.activeHostScans.has(connectionId)) continue;
          this.activeHostScans.add(connectionId);
          try {
            const entriesByPath = await this.withSavedSftp(connectionId, async (sftp) => {
              const resolvedPaths = await Promise.all(hostTargets.map((target) => this.resolveLinkedPath(sftp, workspaceId, connectionId, target.path)));
              const entries: RemoteDirectoryEntry[][] = [];
              for (const target of resolvedPaths) entries.push(await this.readDirectory(sftp, target));
              return entries;
            });
            hostTargets.forEach((target, index) => publishDiff(target, entriesByPath[index] ?? []));
          } catch { /* A temporarily unreachable server does not stop future polling. */ }
          finally { this.activeHostScans.delete(connectionId); }
        }
      } finally {
        running = false;
        if (!stopped) timer = setTimeout(() => void poll(), isForeground() ? 5_000 : 30_000);
      }
    };
    void poll();
    const stop = () => { stopped = true; if (timer) clearTimeout(timer); if (this.watchers.get(subscriptionId) === stop) this.watchers.delete(subscriptionId); };
    this.watchers.set(subscriptionId, stop);
    return stop;
  }

  isPathLinked(workspaceId: string, connectionId: string, target: string): boolean {
    try { this.requireLinkedPath(workspaceId, connectionId, target); return true; } catch { return false; }
  }

  dispose(): void { for (const stop of this.watchers.values()) stop(); this.watchers.clear(); this.sessionSecrets.clear(); this.testedHosts.clear(); }

  private isConnectionLinked(connectionId: string): boolean {
    return this.getAllAssociations().some((association) => association.kind === "remote" && association.connectionId === connectionId);
  }

  private requireLinkedPath(workspaceId: string, connectionId: string, requested: string): string {
    const target = normalizeRemotePath(requested);
    const association = (this.getAssociations(workspaceId) ?? []).find((folder) => folder.kind === "remote" && folder.connectionId === connectionId && isWithin(folder.path, target));
    if (!association || association.kind !== "remote") throw new Error("The remote path is outside folders linked to this workspace.");
    return target;
  }

  private async resolveLinkedPath(sftp: SFTPWrapper, workspaceId: string, connectionId: string, requested: string, allowMissingLeaf = false): Promise<string> {
    const lexicalTarget = this.requireLinkedPath(workspaceId, connectionId, requested);
    const association = (this.getAssociations(workspaceId) ?? []).find((folder) => folder.kind === "remote" && folder.connectionId === connectionId && isWithin(folder.path, lexicalTarget));
    if (!association || association.kind !== "remote") throw new Error("The remote path is outside folders linked to this workspace.");
    const canonicalRoot = await resolveRemotePath(sftp, association.path);
    let canonicalTarget: string;
    try {
      canonicalTarget = await resolveRemotePath(sftp, lexicalTarget);
    } catch (error) {
      if (!allowMissingLeaf || !isRemoteNotFound(error)) throw error;
      const parent = await resolveRemotePath(sftp, path.posix.dirname(lexicalTarget));
      canonicalTarget = path.posix.join(parent, path.posix.basename(lexicalTarget));
    }
    if (!isWithin(canonicalRoot, canonicalTarget)) throw new Error("The remote path resolves outside the folder linked to this workspace.");
    return canonicalTarget;
  }

  private async withSavedClient<T>(connectionId: string, action: (client: Client) => Promise<T>): Promise<T> {
    const profile = this.repository.get(connectionId);
    if (!profile) throw new Error("Remote connection was not found.");
    return this.withClient(profile, await this.resolveSecret(connectionId, profile.authMethod), profile.hostFingerprint, action);
  }

  private async withSavedSftp<T>(connectionId: string, action: (sftp: SFTPWrapper) => Promise<T>): Promise<T> {
    return this.withSavedClient(connectionId, (client) => new Promise<T>((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => { if (!settled) { settled = true; client.end(); reject(new Error("Remote SFTP request timed out.")); } }, SFTP_TIMEOUT_MS);
      client.sftp((error, sftp) => {
        if (error) { clearTimeout(timer); settled = true; reject(error); return; }
        guardSftpChannel(sftp);
        void action(sftp).then((value) => { clearTimeout(timer); if (!settled) { settled = true; resolve(value); } }, (reason: unknown) => { clearTimeout(timer); if (!settled) { settled = true; reject(reason); } });
      });
    }));
  }

  private openSftp(client: Client): Promise<SFTPWrapper> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Remote SFTP channel setup timed out.")), SFTP_TIMEOUT_MS);
      client.sftp((error, sftp) => {
        clearTimeout(timer);
        if (error) reject(error);
        else {
          guardSftpChannel(sftp);
          resolve(sftp);
        }
      });
    });
  }

  private async resolveSecret(connectionId: string, authMethod: RemoteConnectionProfile["authMethod"]): Promise<SecretBundle> {
    if (authMethod === "ssh-agent") return {};
    const session = this.sessionSecrets.get(connectionId);
    if (session) return session;
    const encrypted = this.repository.getEncryptedSecret(connectionId);
    if (!encrypted || !this.vault.isEncryptionAvailable()) throw new Error("This connection's credentials are available only for the current session. Re-enter them and save again on a device with secure credential storage.");
    try { return JSON.parse(this.vault.decryptString(encrypted)) as SecretBundle; }
    catch { throw new Error("Could not decrypt the saved SSH credentials. Re-enter the credentials and save the connection again."); }
  }

  private async withClient<T>(profile: RemoteConnectionProfile, secret: SecretBundle, expectedFingerprint: string | undefined, action: (client: Client, fingerprint: string) => Promise<T>): Promise<T> {
    const client = new Client();
    let fingerprint = "";
    const config: ConnectConfig = {
      host: profile.host, port: profile.port, username: profile.username,
      readyTimeout: CONNECT_TIMEOUT_MS, timeout: CONNECT_TIMEOUT_MS,
      keepaliveInterval: 10_000, keepaliveCountMax: 2,
      hostHash: "sha256",
      hostVerifier: (hash: Buffer) => {
        fingerprint = `SHA256:${hash.toString("base64").replace(/=+$/, "")}`;
        return !expectedFingerprint || expectedFingerprint === fingerprint;
      },
      agentForward: false,
      ...(profile.authMethod === "password" ? { password: secret.password } : {}),
      ...(profile.authMethod === "private-key" ? { privateKey: secret.privateKey ? Buffer.from(secret.privateKey) : undefined, passphrase: secret.passphrase } : {}),
      ...(profile.authMethod === "ssh-agent" ? { agent: sshAgentPath() } : {})
    };
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => { if (!settled) { settled = true; client.end(); reject(new Error(`SSH connection to ${profile.host}:${profile.port} timed out.`)); } }, CONNECT_TIMEOUT_MS + 2_000);
      client.once("ready", () => { if (settled) return; settled = true; clearTimeout(timer); resolve(); });
      // Keep a listener for the entire connection lifetime. ssh2 may emit more than
      // one transport error while closing channels; without a listener for later
      // errors Node treats the second one as an uncaught main-process exception.
      client.on("error", (error) => {
        if (settled) {
          console.warn(`[VibeStudio] SSH transport for ${profile.host}:${profile.port} closed with an error: ${error.message}`);
          return;
        }
        settled = true;
        clearTimeout(timer);
        reject(new Error(`SSH connection failed for ${profile.host}:${profile.port}: ${error.message}`));
      });
      client.connect(config);
    });
    try {
      if (!fingerprint) throw new Error("The SSH host did not present a verifiable key fingerprint.");
      if (expectedFingerprint && fingerprint !== expectedFingerprint) throw new Error("The remote SSH host key changed. Connection refused; verify the host fingerprint out of band before trusting it again.");
      return await action(client, fingerprint);
    } finally { client.end(); }
  }

  private async readDirectory(sftp: SFTPWrapper, target: string): Promise<RemoteDirectoryEntry[]> {
    const entries = await readRemoteDirectory(sftp, target, MAX_REMOTE_DIRECTORY_ENTRIES, SFTP_TIMEOUT_MS);
    return entries.filter((entry) => entry.filename !== "." && entry.filename !== "..").map((entry) => ({
      name: entry.filename,
      path: path.posix.join(target, entry.filename),
      kind: entry.attrs.isDirectory() ? "directory" : "file",
      size: entry.attrs.size,
      modifiedAt: (entry.attrs.mtime ?? 0) * 1000
    }));
  }
}

function normalizeInput(input: RemoteConnectionInput): RemoteConnectionInput {
  if (!input || typeof input !== "object") throw new Error("Invalid remote connection details.");
  const host = input.host.trim();
  const username = input.username.trim();
  const name = input.name.trim();
  if (!name || name.length > 80 || !host || host.length > 255 || /[\s/\\\0]/.test(host) || !username || username.length > 128 || /[\0\r\n]/.test(username)) throw new Error("Enter a valid connection name, host, and user.");
  if (!Number.isInteger(input.port) || input.port < 1 || input.port > 65535) throw new Error("SSH port must be between 1 and 65535.");
  if (!["password", "private-key", "ssh-agent"].includes(input.authMethod)) throw new Error("Select a supported SSH authentication method.");
  if (input.authMethod === "password" && ((!input.password && !input.id) || (input.password?.length ?? 0) > 4096)) throw new Error("Enter a password up to 4096 characters.");
  if (input.authMethod === "private-key" && ((!input.privateKey && !input.id) || (input.privateKey?.length ?? 0) > 100_000)) throw new Error("Enter a valid private key (maximum 100 KB).");
  if (input.passphrase && input.passphrase.length > 4096) throw new Error("Private key passphrase is too long.");
  return { ...input, id: input.id?.slice(0, 80), name, host, username };
}

function profileOf(input: RemoteConnectionInput, fingerprint: string): RemoteConnectionProfile {
  return { id: input.id || randomUUID(), name: input.name, host: input.host, port: input.port, username: input.username, authMethod: input.authMethod, hostFingerprint: fingerprint, ...(input.identityFile ? { identityFile: input.identityFile } : {}), lastTestedAt: 0, credentialStored: false };
}

function secretOf(input: RemoteConnectionInput): SecretBundle {
  return { ...(input.password ? { password: input.password } : {}), ...(input.privateKey ? { privateKey: input.privateKey } : {}), ...(input.passphrase ? { passphrase: input.passphrase } : {}) };
}

function hasSecret(secret: SecretBundle): boolean { return Object.values(secret).some(Boolean); }

function trustKey(input: RemoteConnectionInput, fingerprint: string, secret: SecretBundle = secretOf(input)): string {
  return [input.host.toLowerCase(), input.port, input.username, input.authMethod, fingerprint, createHash("sha256").update(JSON.stringify(secret)).digest("hex")].join("|");
}

function normalizeRemotePath(value: string): string {
  if (typeof value !== "string" || value.length > 4096 || /\0/.test(value)) throw new Error("Invalid remote path.");
  if (value === "~" || value === "/~") return "/~";
  if (value.startsWith("~/")) return path.posix.join("/~", value.slice(2));
  if (value.startsWith("/~/")) return path.posix.join("/~", value.slice(3));
  if (!value.startsWith("/")) return path.posix.join("/~", value);
  return path.posix.resolve(value);
}

async function resolveRemotePath(sftp: SFTPWrapper, value: string): Promise<string> {
  const requested = normalizeRemotePath(value);
  const home = await sftpCall<string>(sftp, (done) => sftp.realpath(".", done));
  let target = requested;
  if (requested === "/~") target = home;
  else if (requested.startsWith("/~/")) target = path.posix.join(home, requested.slice(3));
  return normalizeRemotePath(await sftpCall<string>(sftp, (done) => sftp.realpath(target, done)));
}

function isWithin(rootValue: string, targetValue: string): boolean {
  const root = normalizeRemotePath(rootValue);
  const target = normalizeRemotePath(targetValue);
  return target === root || target.startsWith(root.endsWith("/") ? root : `${root}/`);
}

function sha256(value: Buffer): string { return createHash("sha256").update(value).digest("hex"); }

function quotePosix(value: string): string { return `'${value.replace(/'/g, `'\\''`)}'`; }

function sshAgentPath(): string {
  if (process.env.SSH_AUTH_SOCK) return process.env.SSH_AUTH_SOCK;
  if (process.platform === "win32") return "\\\\.\\pipe\\openssh-ssh-agent";
  throw new Error("SSH_AUTH_SOCK is not set; start an SSH Agent or choose another authentication method.");
}

function sftpCall<T>(sftp: SFTPWrapper, invoke: (callback: (error: Error | null | undefined, value: T) => void) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => { if (!settled) { settled = true; reject(new Error("Remote SFTP operation timed out.")); } }, SFTP_TIMEOUT_MS);
    try {
      invoke((error, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (error) reject(error); else resolve(value);
      });
    } catch (error) { clearTimeout(timer); reject(error); }
  });
}
