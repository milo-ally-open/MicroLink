import type { WorkspaceMcpOperationEvent } from "../../../shared/contracts/events";

export interface ApplicationEventMap {
  WorkspaceTodoCreated: { workspaceId: string; todoId: string; actorId: string };
  WorkspaceTodoUpdated: { workspaceId: string; todoId: string; actorId: string };
  WorkspaceTodoDeleted: { workspaceId: string; todoId: string; actorId: string };
  WorkspaceMcpOperation: Omit<WorkspaceMcpOperationEvent, "type">;
}

export type ApplicationEvent = {
  [K in keyof ApplicationEventMap]: { type: K } & ApplicationEventMap[K]
}[keyof ApplicationEventMap];

export interface ApplicationEventPublisher {
  publish(event: ApplicationEvent): void;
}

/** Small synchronous in-process bus. Subscribers must not throw into the command that published an event. */
export class ApplicationEventBus implements ApplicationEventPublisher {
  private readonly listeners = new Set<(event: ApplicationEvent) => void>();

  publish(event: ApplicationEvent): void {
    for (const listener of this.listeners) {
      try { listener(event); }
      catch (error) { console.error("Application event subscriber failed:", error); }
    }
  }

  subscribe(listener: (event: ApplicationEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
