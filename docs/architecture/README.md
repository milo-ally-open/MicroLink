# MicroLink architecture

The diagram in [microlink-target-architecture.svg](./microlink-target-architecture.svg) describes the intended process and protocol boundaries.

## Process placement

- MicroLink's Electron main process hosts the ACP client and starts a local Harness process. The current ACP transport is stdio.
- The Harness process hosts the ACP server and its MCP client. MicroLink passes the MCP endpoint to the Harness when creating an ACP session.
- The MicroLink MCP Host now runs as a separate local Node process. It exposes the workspace MCP server and calls a versioned, authenticated loopback API in Electron Main; it never opens SQLite.
- Main performs a bounded Host shutdown handshake on application exit, waits for the child to exit, force-terminates it on timeout, then closes the loopback API and SQLite repository.
- Authenticated MCP invocations write a local JSONL audit trail with Agent, room/workspace scope, tool, outcome/error code, and elapsed time; request parameters and results are excluded, and pending writes flush on shutdown.
- Workspace todo and Agent collaboration rules are implemented in application services and reused by IPC and the MCP application API. `SqliteWorkspaceTodoRepository` owns todo SQL and transactions. Todo application events refresh only the affected workspace.
- Workspace file IPC now calls `WorkspaceFileApplicationService`; it depends on a safe filesystem port implemented by `FileWorkbenchService`. Electron window opening and image preview token generation remain composition-root ports.
- `ConversationApplicationService` validates turn scope, configured workspace membership, localized user identity, and the shared workspace roster before ACP dispatch.
- `AgentSettingsApplicationService` owns Agent/Harness configuration validation and normalization; `AcpManager` consumes the prepared settings, invalidates affected live sessions, applies Harness-specific patches, and persists them.
- Electron Main is the composition root for SQLite adapters, application services, ACP, and MCP process lifecycle. `AcpManager` remains a compatibility facade around Harness configuration and launch/authentication operations; turn fan-out and shared roster policy are in the conversation application service, while `AcpSessionRuntime` owns live ACP connections and their room/workspace scope.
- GUI state and Harness/Agent configuration persistence enter through `ApplicationDataApplicationService` and `AgentSettingsApplicationService`; the ACP facade no longer owns or closes the SQLite repository.
- Normalized ACP events are adapted by `runtimeEventHandler.ts` into Renderer state updates. Workspace todo events retain their originating `workspaceId`; `useWorkspaceTodoRevisions` keeps independent refresh generations so an inactive workspace catches up when selected. MCP operations carry an explicit presentation target so the UI does not infer todo-panel behavior from raw tool names.
- ACP and MCP connect through the application-owned `AgentToolServerPort`; database access is behind SQLite repository adapters.
- `AcpSessionRuntime` owns ACP session reuse, workspace-scope invalidation, cancellation, disposal, and MCP Host crash recovery. `AcpManager` supplies the Harness-specific connection factory and retains configuration, probing, authentication, and login operations.
- ACP notifications are normalized to typed message, tool activity, plan, and configuration events before they leave the ACP adapter; the Renderer no longer receives raw `session/update` objects.
- Shared cross-process contracts are grouped by boundary under `src/shared/contracts`: Agent configuration, Harness protocol/configuration, ACP requests, normalized runtime events, workspace DTOs, downloads, and the explicit Preload API. Internal code imports the owning module directly; `src/shared/types.ts` is only a compatibility barrel.
- Renderer persistence hydration, serialized writes, workspace/conversation/profile state, and migration from legacy local storage are owned by `useApplicationData`; `App.tsx` retains view/dialog state and composes user actions.
- `registerHandlers.ts` consumes the application-owned `AcpRuntimePort`, not the concrete `AcpManager`. IPC validates persisted state identifiers and limits plus attachment metadata, UUIDs, binary chunk size, and filesystem NUL bytes before forwarding requests.
- Collaboration message prompts, including localized workspace roster context, are assembled by the communication application service. The ACP runtime only delivers the prepared prompt.
- The safe filesystem implementation and watcher remain in `FileWorkbenchService`; file discovery, preview, edit, watch, image, and open requests enter through the workspace application service.
- Model APIs and model infrastructure are Harness responsibilities; they are shown separately from ACP and MCP.

The independent MCP Host currently binds to loopback. Remote deployment is a later option and requires transport security, identity, authorization, network policy, credential revocation, and audit controls.

## Current implementation note

`AcpConnection` starts the local Harness and uses stdio for ACP. It registers the independent MCP Host endpoint with the Harness. Main owns a random-token authenticated API on `127.0.0.1`; the Host receives only this API credential and registered session context. The API checks each registration's enabled tool set, validates payloads, and scopes todo calls to the registered workspace.

Run `npm run test:architecture` to build the app and verify feature-contract and IPC boundaries, validated IPC payloads, conversation, todo, workspace file and collaboration application use cases, typed ACP event mapping, ACP session scope/lifecycle, content-free MCP audit persistence, and the real Host subprocess/API contract. The tests check loopback authentication, enabled-tool enforcement, event delivery, room/workspace scope, cross-workspace isolation, stale credential revocation after a Host crash, and re-registration after restart.

See [ADR 0001](./decisions/0001-application-boundaries.md) for the accepted layer boundaries, current-to-target mapping, and migration rules. Conversation dispatch, persisted Renderer data synchronization, Agent/Harness configuration rules, todo, workspace file, collaboration, typed ACP events, ACP session scope/lifecycle, and the independent local MCP Host are implemented. `App.tsx` still composes workspace/conversation actions with dialogs and retains broad view state; `AcpManager` remains the compatibility facade for Harness launch probing, sign-in, usage, extension inventory, and attachment/image capabilities while specialized adapters own those integrations.
