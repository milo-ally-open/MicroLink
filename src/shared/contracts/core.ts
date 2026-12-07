import type { RuntimeStatus } from "./agent";
import type { PersistedAppData } from "./application";
import type { AcpEvent, PermissionRequestEvent } from "./events";

export interface CoreSnapshot {
  schemaVersion: 1;
  sequence: number;
  runtime: RuntimeStatus;
  applicationData: PersistedAppData | null;
  pendingPermissions: PermissionRequestEvent[];
  pendingQuestions: Array<Extract<AcpEvent, { type: "question_request" }>>;
}

export interface CoreEventEnvelope {
  sequence: number;
  event: AcpEvent;
}
