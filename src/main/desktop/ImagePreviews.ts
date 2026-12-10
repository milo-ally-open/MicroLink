import { randomUUID } from "node:crypto";
import { realpath, stat } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { isInside, resolveWorkspaceFile } from "../infrastructure/path-security/workspaceFiles";

/** The formats VibeStudio is willing to decode for a preview or thumbnail. */
const MIME_BY_EXTENSION: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".avif": "image/avif",
  ".bmp": "image/bmp",
  ".tif": "image/tiff",
  ".tiff": "image/tiff",
  ".svg": "image/svg+xml"
};

const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
/** Preview URLs live long enough for a long chat to keep working, no longer. */
const PREVIEW_TOKEN_TTL_MS = 60 * 60 * 1000;
const MAX_PREVIEW_TOKENS = 512;
const PREVIEW_URL_PREFIX = "vibestudio-image://preview/";

/** A validated image behind a preview token, as the protocol handler needs it. */
export interface ImagePreviewTarget {
  path: string;
  mimeType: string;
  size: number;
  mtimeMs: number;
}

export interface ImageClipboardPort {
  writePng(data: Buffer): Promise<void>;
}

export function imageMimeType(filePath: string): string {
  return MIME_BY_EXTENSION[path.extname(filePath).toLowerCase()] ?? "";
}

/** A validated file the protocol handler may decode. */
interface PreviewToken {
  path: string;
  mimeType: string;
  expiresAt: number;
}

/**
 * Issues the opaque tokens behind `vibestudio-image://`. A path is checked before
 * a token exists, so the protocol handler never has to trust renderer input; the
 * token only carries a realpath captured after that validation.
 */
export class ImagePreviews {
  private readonly generatedTokens = new Map<string, PreviewToken>();
  private readonly workspaceTokens = new Map<string, PreviewToken>();

  constructor(private readonly options: {
    /** Codex's own generated-image folder. */
    generatedImagesRoot: string;
    /** Every folder of every saved workspace, not just the active one. */
    workspaceRoots: () => string[];
  }) {}

  /** A token for an image Codex generated, which must live in its own folder. */
  async generatedToken(requestedPath: string): Promise<string | null> {
    const file = await this.generatedImageFile(requestedPath);
    if (!file) return null;
    const mimeType = imageMimeType(file);
    if (!mimeType || !(await this.isPreviewable(file))) return null;
    return this.issue(this.generatedTokens, file, mimeType);
  }

  /** A token for an image a chat message references inside a workspace. */
  async workspaceToken(requestedPath: string): Promise<string | null> {
    const file = await resolveWorkspaceFile(this.options.workspaceRoots(), requestedPath);
    if (!file) return null;
    const mimeType = imageMimeType(file);
    if (!mimeType || !(await this.isPreviewable(file))) return null;
    this.prune(this.generatedTokens);
    return this.issue(this.workspaceTokens, file, mimeType);
  }

  /** Re-validates a token; a replaced symlink or expired token resolves to null. */
  async resolve(token: string): Promise<ImagePreviewTarget | null> {
    if (!/^[a-f0-9-]{36}$/i.test(token)) return null;

    const workspaceEntry = this.workspaceTokens.get(token);
    if (workspaceEntry) {
      if (workspaceEntry.expiresAt <= Date.now()) {
        this.workspaceTokens.delete(token);
        return null;
      }
      return this.resolveWorkspaceEntry(workspaceEntry);
    }

    const generatedEntry = this.generatedTokens.get(token);
    if (!generatedEntry) return null;
    if (generatedEntry.expiresAt <= Date.now()) {
      this.generatedTokens.delete(token);
      return null;
    }
    return this.resolveGeneratedEntry(generatedEntry);
  }

  /** Puts a generated image on the clipboard as PNG, whatever its source format. */
  async copyGeneratedToClipboard(requestedPath: string, clipboard: ImageClipboardPort): Promise<void> {
    let root: string;
    let file: string;
    try {
      [root, file] = await Promise.all([realpath(this.options.generatedImagesRoot), realpath(requestedPath)]);
    } catch {
      throw new Error("The generated image is no longer available.");
    }
    if (!isInside(root, file)) throw new Error("The image path is outside the generated image folder.");
    if (!imageMimeType(file)) throw new Error("Unsupported image format.");
    if (!(await this.isPreviewable(file))) throw new Error("The generated image is too large or invalid.");
    const png = await sharp(file, { limitInputPixels: 80_000_000, failOn: "error" }).rotate().png().toBuffer();
    await clipboard.writePng(png);
  }

  dispose(): void {
    this.generatedTokens.clear();
    this.workspaceTokens.clear();
  }

  private issue(tokens: Map<string, PreviewToken>, file: string, mimeType: string): string {
    this.prune(tokens);
    const token = randomUUID();
    tokens.set(token, { path: file, mimeType, expiresAt: Date.now() + PREVIEW_TOKEN_TTL_MS });
    return `${PREVIEW_URL_PREFIX}${token}`;
  }

  private prune(tokens: Map<string, PreviewToken>): void {
    const now = Date.now();
    for (const [token, entry] of tokens) {
      if (entry.expiresAt <= now) tokens.delete(token);
    }
    while (tokens.size >= MAX_PREVIEW_TOKENS) {
      const oldest = tokens.keys().next().value;
      if (!oldest) break;
      tokens.delete(oldest);
    }
  }

  private async isPreviewable(file: string): Promise<boolean> {
    try {
      const fileStat = await stat(file);
      return fileStat.isFile() && fileStat.size >= 1 && fileStat.size <= MAX_IMAGE_BYTES;
    } catch {
      return false;
    }
  }

  private async generatedImageFile(requestedPath: string): Promise<string | null> {
    try {
      const [root, file] = await Promise.all([realpath(this.options.generatedImagesRoot), realpath(requestedPath)]);
      return isInside(root, file) ? file : null;
    } catch {
      return null;
    }
  }

  private async resolveWorkspaceEntry(entry: PreviewToken): Promise<ImagePreviewTarget | null> {
    try {
      const file = await realpath(entry.path);
      // The file must still be the one validated when the token was issued; a
      // replaced symlink would resolve somewhere else.
      if (file !== entry.path || imageMimeType(file) !== entry.mimeType) return null;
      return await this.target(file, entry.mimeType);
    } catch {
      return null;
    }
  }

  private async resolveGeneratedEntry(entry: PreviewToken): Promise<ImagePreviewTarget | null> {
    try {
      const root = await realpath(this.options.generatedImagesRoot);
      const file = await realpath(entry.path);
      if (!isInside(root, file) || imageMimeType(file) !== entry.mimeType) return null;
      return await this.target(file, entry.mimeType);
    } catch {
      return null;
    }
  }

  private async target(file: string, mimeType: string): Promise<ImagePreviewTarget | null> {
    const fileStat = await stat(file);
    if (!fileStat.isFile() || fileStat.size < 1 || fileStat.size > MAX_IMAGE_BYTES) return null;
    return { path: file, mimeType, size: fileStat.size, mtimeMs: fileStat.mtimeMs };
  }
}
