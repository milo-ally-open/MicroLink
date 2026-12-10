import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import type { AttachmentReference, StartAttachmentUploadRequest } from "../../../../../../shared/contracts/acp.ts";
import type { AttachmentTransferPort } from "../../../../../../core/application/ports/AttachmentTransferPort.ts";
import { WorkspaceService } from "../../../../workspace/WorkspaceService.ts";

const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;
const MAX_CHUNK_BYTES = 768 * 1024;
const MAX_CONCURRENT_UPLOADS = 4;
const MAX_RESERVED_BYTES = 40 * 1024 * 1024;
const UPLOAD_TTL_MS = 5 * 60 * 1000;

interface UploadState extends StartAttachmentUploadRequest {
  chunks: Buffer[];
  nextIndex: number;
  receivedBytes: number;
  expiresAt: number;
}

/**
 * Chunked attachment uploads. The renderer sends sizes and chunks up front so the
 * main process can reserve memory before any bytes arrive; the file is only
 * written once every declared byte has been received.
 */
export class AttachmentUploads implements AttachmentTransferPort {
  private readonly uploads = new Map<string, UploadState>();
  private reservedBytes = 0;

  async start(request: StartAttachmentUploadRequest): Promise<string> {
    this.expire();
    if (!request || !Array.isArray(request.workspaceFolders) || request.workspaceFolders.length < 1 || request.workspaceFolders.length > 32 ||
      request.workspaceFolders.some((folder) => typeof folder !== "string" || folder.length > 4096) || typeof request.name !== "string" || request.name.length > 512 ||
      typeof request.mimeType !== "string" || request.mimeType.length > 160 || !Number.isSafeInteger(request.byteSize) || request.byteSize < 0 || request.byteSize > MAX_ATTACHMENT_BYTES) {
      throw new Error("附件格式无效或超过 20 MB 限制。");
    }
    if (this.uploads.size >= MAX_CONCURRENT_UPLOADS || this.reservedBytes + request.byteSize > MAX_RESERVED_BYTES) {
      throw new Error("同时上传的附件过多，请稍后重试。");
    }
    // The folders are validated once here; the upload itself only buffers bytes.
    const workspace = new WorkspaceService(request.workspaceFolders);
    await workspace.setPaths(request.workspaceFolders);
    const uploadId = randomUUID();
    this.uploads.set(uploadId, {
      ...request,
      chunks: [],
      nextIndex: 0,
      receivedBytes: 0,
      expiresAt: Date.now() + UPLOAD_TTL_MS
    });
    this.reservedBytes += request.byteSize;
    return uploadId;
  }

  startAttachmentUpload(request: StartAttachmentUploadRequest): Promise<string> { return this.start(request); }

  writeChunk(uploadId: string, index: number, chunk: Uint8Array): void {
    this.expire();
    const upload = this.uploads.get(uploadId);
    if (!upload || !Number.isSafeInteger(index) || index !== upload.nextIndex || !ArrayBuffer.isView(chunk) || chunk.byteLength < 1 || chunk.byteLength > MAX_CHUNK_BYTES) {
      throw new Error("附件分块上传无效或已过期。");
    }
    if (upload.receivedBytes + chunk.byteLength > upload.byteSize) throw new Error("附件分块大小超过声明的文件大小。");
    upload.chunks.push(Buffer.from(chunk));
    upload.receivedBytes += chunk.byteLength;
    upload.nextIndex += 1;
    upload.expiresAt = Date.now() + UPLOAD_TTL_MS;
  }

  writeAttachmentUploadChunk(uploadId: string, index: number, chunk: Uint8Array): void { this.writeChunk(uploadId, index, chunk); }

  async finish(uploadId: string): Promise<AttachmentReference> {
    const upload = this.uploads.get(uploadId);
    if (!upload) throw new Error("附件上传已过期，请重新添加。");
    this.release(uploadId);
    if (upload.receivedBytes !== upload.byteSize || upload.byteSize > 0 && upload.chunks.length === 0) throw new Error("附件尚未完整上传，请重试。");
    const bytes = Buffer.concat(upload.chunks, upload.byteSize);
    if (bytes.length !== upload.byteSize) throw new Error("附件大小校验失败。");
    const workspace = new WorkspaceService(upload.workspaceFolders);
    await workspace.setPaths(upload.workspaceFolders);
    const originalName = path.basename(upload.name).replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").trim().slice(0, 120) || "attachment";
    const attachmentDirectory = path.join(workspace.path, ".vibestudio", "attachments");
    await mkdir(attachmentDirectory, { recursive: true });
    const savedPath = path.join(attachmentDirectory, `${randomUUID()}-${originalName}`);
    await workspace.writeBinaryFile(savedPath, bytes);
    return {
      name: originalName,
      mimeType: upload.mimeType.trim() || "application/octet-stream",
      path: savedPath,
      kind: upload.mimeType.toLowerCase().startsWith("image/") ? "image" : "file"
    };
  }

  finishAttachmentUpload(uploadId: string): Promise<AttachmentReference> { return this.finish(uploadId); }

  abort(uploadId: string): void {
    this.release(uploadId);
  }

  abortAttachmentUpload(uploadId: string): void { this.abort(uploadId); }

  dispose(): void {
    this.uploads.clear();
    this.reservedBytes = 0;
  }

  private release(uploadId: string): void {
    const upload = this.uploads.get(uploadId);
    if (!upload) return;
    this.uploads.delete(uploadId);
    this.reservedBytes = Math.max(0, this.reservedBytes - upload.byteSize);
  }

  private expire(): void {
    const now = Date.now();
    for (const [uploadId, upload] of this.uploads) {
      if (upload.expiresAt <= now) this.release(uploadId);
    }
  }
}
