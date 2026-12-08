import type { AttachmentReference, StartAttachmentUploadRequest } from "../../../shared/contracts/acp";

/** Streams attachment bytes into an Agent conversation without exposing ACP internals. */
export interface AttachmentTransferPort {
  startAttachmentUpload(request: StartAttachmentUploadRequest): Promise<string>;
  writeAttachmentUploadChunk(uploadId: string, index: number, chunk: Uint8Array): void;
  finishAttachmentUpload(uploadId: string): Promise<AttachmentReference>;
  abortAttachmentUpload(uploadId: string): void;
}
