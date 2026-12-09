import type { RuntimeStatus } from "./agent";
import type { PersistedAppData } from "./application";
import type { CoreEvent, PermissionRequestEvent } from "./events";
import type { PluginCatalogSnapshot } from "./plugins";

export interface CoreSnapshot {
  schemaVersion: 1;
  sequence: number;
  runtime: RuntimeStatus;
  applicationData: PersistedAppData | null;
  pendingPermissions: PermissionRequestEvent[];
  pendingQuestions: Array<Extract<CoreEvent, { type: "question_request" }>>;
  pluginCatalog?: PluginCatalogSnapshot;
}

export interface CoreEventEnvelope {
  sequence: number;
  event: CoreEvent;
}
