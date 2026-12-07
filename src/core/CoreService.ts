import type { AcpEvent } from "../shared/contracts/events";
import type { CoreEventEnvelope, CoreSnapshot } from "../shared/contracts/core";
import type { ApplicationDataCommand, PersistedAppData } from "../shared/contracts/application";
import type { AgentRuntimePort } from "./application/ports/AgentRuntimePort";
import type { UserQuestionPort } from "./application/ports/UserQuestionPort";
import type { ApplicationDataApplicationService } from "./application/state/ApplicationDataApplicationService";

/** Transport-neutral application facade. Electron, a future mobile transport, or tests can host it. */
export class CoreService implements AgentRuntimePort {
  private sequence = 0;
  private readonly listeners = new Set<(envelope: CoreEventEnvelope) => void>();
  private readonly runtime: AgentRuntimePort;
  private readonly applicationData: ApplicationDataApplicationService;
  private readonly questions: UserQuestionPort;

  constructor(
    runtime: AgentRuntimePort,
    applicationData: ApplicationDataApplicationService,
    questions: UserQuestionPort
  ) {
    this.runtime = runtime;
    this.applicationData = applicationData;
    this.questions = questions;
  }

  publish(event: AcpEvent): void {
    const envelope = { sequence: ++this.sequence, event };
    for (const listener of this.listeners) {
      try { listener(envelope); }
      catch (error) { console.error("Core event subscriber failed:", error); }
    }
  }

  subscribe(listener: (envelope: CoreEventEnvelope) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  loadApplicationData(): PersistedAppData | null {
    return this.applicationData.load();
  }

  updateApplicationData(command: ApplicationDataCommand): PersistedAppData {
    return this.applicationData.execute(command);
  }

  getStatus(): ReturnType<AgentRuntimePort["getStatus"]> { return this.runtime.getStatus(); }
  getPendingPermissions(): ReturnType<AgentRuntimePort["getPendingPermissions"]> { return this.runtime.getPendingPermissions(); }
  getExtensionInventory(): ReturnType<AgentRuntimePort["getExtensionInventory"]> { return this.runtime.getExtensionInventory(); }
  prompt(...args: Parameters<AgentRuntimePort["prompt"]>): ReturnType<AgentRuntimePort["prompt"]> { return this.runtime.prompt(...args); }
  deleteConversation(...args: Parameters<AgentRuntimePort["deleteConversation"]>): ReturnType<AgentRuntimePort["deleteConversation"]> { return this.runtime.deleteConversation(...args); }
  cancel(...args: Parameters<AgentRuntimePort["cancel"]>): ReturnType<AgentRuntimePort["cancel"]> { return this.runtime.cancel(...args); }
  cancelAgent(...args: Parameters<AgentRuntimePort["cancelAgent"]>): ReturnType<AgentRuntimePort["cancelAgent"]> { return this.runtime.cancelAgent(...args); }
  configureAgents(...args: Parameters<AgentRuntimePort["configureAgents"]>): ReturnType<AgentRuntimePort["configureAgents"]> { return this.runtime.configureAgents(...args); }
  configureHarnesses(...args: Parameters<AgentRuntimePort["configureHarnesses"]>): ReturnType<AgentRuntimePort["configureHarnesses"]> { return this.runtime.configureHarnesses(...args); }
  refreshHarnessInstallations(...args: Parameters<AgentRuntimePort["refreshHarnessInstallations"]>): ReturnType<AgentRuntimePort["refreshHarnessInstallations"]> { return this.runtime.refreshHarnessInstallations(...args); }
  testHarnessConfiguration(...args: Parameters<AgentRuntimePort["testHarnessConfiguration"]>): ReturnType<AgentRuntimePort["testHarnessConfiguration"]> { return this.runtime.testHarnessConfiguration(...args); }
  listAgentModels(...args: Parameters<AgentRuntimePort["listAgentModels"]>): ReturnType<AgentRuntimePort["listAgentModels"]> { return this.runtime.listAgentModels(...args); }
  getAgentCapabilities(...args: Parameters<AgentRuntimePort["getAgentCapabilities"]>): ReturnType<AgentRuntimePort["getAgentCapabilities"]> { return this.runtime.getAgentCapabilities(...args); }
  authenticateAgent(...args: Parameters<AgentRuntimePort["authenticateAgent"]>): ReturnType<AgentRuntimePort["authenticateAgent"]> { return this.runtime.authenticateAgent(...args); }
  authenticateHarness(...args: Parameters<AgentRuntimePort["authenticateHarness"]>): ReturnType<AgentRuntimePort["authenticateHarness"]> { return this.runtime.authenticateHarness(...args); }
  startDeepSeekLogin(...args: Parameters<AgentRuntimePort["startDeepSeekLogin"]>): ReturnType<AgentRuntimePort["startDeepSeekLogin"]> { return this.runtime.startDeepSeekLogin(...args); }
  getDeepSeekLoginState(...args: Parameters<AgentRuntimePort["getDeepSeekLoginState"]>): ReturnType<AgentRuntimePort["getDeepSeekLoginState"]> { return this.runtime.getDeepSeekLoginState(...args); }
  cancelDeepSeekLogin(...args: Parameters<AgentRuntimePort["cancelDeepSeekLogin"]>): ReturnType<AgentRuntimePort["cancelDeepSeekLogin"]> { return this.runtime.cancelDeepSeekLogin(...args); }
  startCodexLogin(...args: Parameters<AgentRuntimePort["startCodexLogin"]>): ReturnType<AgentRuntimePort["startCodexLogin"]> { return this.runtime.startCodexLogin(...args); }
  getCodexLoginState(...args: Parameters<AgentRuntimePort["getCodexLoginState"]>): ReturnType<AgentRuntimePort["getCodexLoginState"]> { return this.runtime.getCodexLoginState(...args); }
  cancelCodexLogin(...args: Parameters<AgentRuntimePort["cancelCodexLogin"]>): ReturnType<AgentRuntimePort["cancelCodexLogin"]> { return this.runtime.cancelCodexLogin(...args); }
  getHarnessUsage(...args: Parameters<AgentRuntimePort["getHarnessUsage"]>): ReturnType<AgentRuntimePort["getHarnessUsage"]> { return this.runtime.getHarnessUsage(...args); }
  hasDeepSeekUsageApiKey(): ReturnType<AgentRuntimePort["hasDeepSeekUsageApiKey"]> { return this.runtime.hasDeepSeekUsageApiKey(); }
  saveDeepSeekUsageApiKey(...args: Parameters<AgentRuntimePort["saveDeepSeekUsageApiKey"]>): ReturnType<AgentRuntimePort["saveDeepSeekUsageApiKey"]> { return this.runtime.saveDeepSeekUsageApiKey(...args); }
  startAttachmentUpload(...args: Parameters<AgentRuntimePort["startAttachmentUpload"]>): ReturnType<AgentRuntimePort["startAttachmentUpload"]> { return this.runtime.startAttachmentUpload(...args); }
  writeAttachmentUploadChunk(...args: Parameters<AgentRuntimePort["writeAttachmentUploadChunk"]>): ReturnType<AgentRuntimePort["writeAttachmentUploadChunk"]> { return this.runtime.writeAttachmentUploadChunk(...args); }
  finishAttachmentUpload(...args: Parameters<AgentRuntimePort["finishAttachmentUpload"]>): ReturnType<AgentRuntimePort["finishAttachmentUpload"]> { return this.runtime.finishAttachmentUpload(...args); }
  abortAttachmentUpload(...args: Parameters<AgentRuntimePort["abortAttachmentUpload"]>): ReturnType<AgentRuntimePort["abortAttachmentUpload"]> { return this.runtime.abortAttachmentUpload(...args); }
  startCommunication(): ReturnType<AgentRuntimePort["startCommunication"]> { return this.runtime.startCommunication(); }
  answerPermission(...args: Parameters<AgentRuntimePort["answerPermission"]>): ReturnType<AgentRuntimePort["answerPermission"]> { return this.runtime.answerPermission(...args); }
  answerQuestion(...args: Parameters<AgentRuntimePort["answerQuestion"]>): ReturnType<AgentRuntimePort["answerQuestion"]> { return this.runtime.answerQuestion(...args); }

  getSnapshot(): CoreSnapshot {
    return {
      schemaVersion: 1,
      sequence: this.sequence,
      runtime: this.runtime.getStatus(),
      applicationData: this.applicationData.load(),
      pendingPermissions: this.runtime.getPendingPermissions(),
      pendingQuestions: this.questions.getPendingQuestions()
    };
  }
}
