import type { AgentCapabilitiesReport, AgentConfiguration, AgentId, AgentModelCatalog, AgentUpdate, RuntimeStatus } from "../../../shared/contracts/agent";
import type { AttachmentReference, PromptRequest, StartAttachmentUploadRequest } from "../../../shared/contracts/acp";
import type { CodexLoginStartResult, CodexLoginState, DeepSeekLoginStartResult, DeepSeekLoginState, ExtensionInventory, HarnessConfiguration, HarnessId, HarnessProbeReport, HarnessUsageSnapshot } from "../../../shared/contracts/harness";

/** Runtime capability surface consumed by Electron's Renderer-facing adapter. */
export interface AcpRuntimePort {
  getStatus(): RuntimeStatus;
  getExtensionInventory(): Promise<ExtensionInventory>;
  prompt(request: PromptRequest): Promise<{ accepted: true }>;
  deleteConversation(roomId: string): void;
  cancel(roomId: string): void;
  cancelAgent(roomId: string, agentId: AgentId): void;
  configureAgents(updates: AgentUpdate[]): Promise<AgentConfiguration[]>;
  configureHarnesses(harnesses: HarnessConfiguration[]): Promise<HarnessConfiguration[]>;
  refreshHarnessInstallations(harnesses?: HarnessConfiguration[]): Promise<HarnessConfiguration[]>;
  testHarnessConfiguration(value: HarnessConfiguration): Promise<HarnessProbeReport>;
  listAgentModels(agentId: AgentId, modelOverride?: string): Promise<AgentModelCatalog>;
  getAgentCapabilities(agentId: AgentId): Promise<AgentCapabilitiesReport>;
  authenticateAgent(agentId: AgentId): Promise<void>;
  authenticateHarness(harnessId: HarnessId): Promise<void>;
  startDeepSeekLogin(harnessId: HarnessId): Promise<DeepSeekLoginStartResult>;
  getDeepSeekLoginState(harnessId: HarnessId): DeepSeekLoginState;
  cancelDeepSeekLogin(harnessId: HarnessId): void;
  startCodexLogin(harnessId: HarnessId): Promise<CodexLoginStartResult>;
  getCodexLoginState(harnessId: HarnessId): CodexLoginState;
  cancelCodexLogin(harnessId: HarnessId): void;
  getHarnessUsage(harnessId: HarnessId): Promise<HarnessUsageSnapshot>;
  hasDeepSeekUsageApiKey(): boolean;
  saveDeepSeekUsageApiKey(apiKey: string): Promise<void>;
  chooseWorkspaceFolders(): Promise<string[] | null>;
  startAttachmentUpload(request: StartAttachmentUploadRequest): Promise<string>;
  writeAttachmentUploadChunk(uploadId: string, index: number, chunk: Uint8Array): void;
  finishAttachmentUpload(uploadId: string): Promise<AttachmentReference>;
  abortAttachmentUpload(uploadId: string): void;
  generatedImagePreview(requestedPath: string): Promise<string | null>;
  workspaceImagePreview(requestedPath: string): Promise<string | null>;
  openWorkspacePath(requestedPath: string): Promise<void>;
  copyGeneratedImageToClipboard(requestedPath: string): Promise<void>;
  startCommunication(): Promise<RuntimeStatus["communicationMcp"]>;
  answerPermission(approvalId: string, optionId: string): void;
  answerQuestion(questionId: string, action: "accept" | "cancel", answer?: string): void;
}
