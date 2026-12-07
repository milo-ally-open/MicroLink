/** Native desktop capabilities kept outside the transport-neutral Core contract. */
export interface DesktopRuntimePort {
  chooseWorkspaceFolders(): Promise<string[] | null>;
  generatedImagePreview(requestedPath: string): Promise<string | null>;
  workspaceImagePreview(requestedPath: string): Promise<string | null>;
  openWorkspacePath(requestedPath: string): Promise<void>;
  copyGeneratedImageToClipboard(requestedPath: string): Promise<void>;
}
