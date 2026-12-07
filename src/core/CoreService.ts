import type { AcpEvent } from "../shared/contracts/events";
import type { CoreEventEnvelope, CoreSnapshot } from "../shared/contracts/core";
import type { AgentRuntimePort } from "./application/ports/AgentRuntimePort";
import type { UserQuestionPort } from "./application/ports/UserQuestionPort";
import type { ApplicationDataApplicationService } from "./application/state/ApplicationDataApplicationService";

/** Transport-neutral application facade. Electron, a future mobile transport, or tests can host it. */
export class CoreService {
  private sequence = 0;
  private readonly listeners = new Set<(envelope: CoreEventEnvelope) => void>();

  constructor(
    private readonly runtime: AgentRuntimePort,
    private readonly applicationData: ApplicationDataApplicationService,
    private readonly questions: UserQuestionPort
  ) {}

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
