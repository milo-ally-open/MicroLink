# ADR 0001: Application boundaries and process placement

- Status: accepted
- Date: 2026-12-03

## Context

MicroLink is an Electron GUI and an ACP client. It starts local Harness processes; each Harness provides an ACP server and connects to MCP tools supplied by MicroLink. The initial implementation concentrated runtime and workspace behavior in `AcpManager`, with persistence and MCP serving coupled to Electron Main. Moving these classes without moving business ownership would preserve the coupling.

## Decisions

1. Workspace, conversation, collaboration, and todo rules belong to the application layer. GUI/IPC, ACP, and MCP adapters translate requests and results; they do not call one another or own those rules.
2. Domain and application code depend on ports. SQLite, filesystem access, Electron, ACP, and MCP SDKs remain behind infrastructure or protocol adapters.
3. SQLite remains the application persistence implementation. The MCP service process entry is implemented under `src/main/services/mcp`; it calls the application through an authenticated, versioned local API and never opens the database itself.
4. The MCP Host is a separate local process. It serves loopback or local IPC by default. Remote deployment is out of scope until TLS, identity, authorization, revocation, and audit requirements are designed.
5. The first migration slice is workspace todos, shared by GUI and MCP. Use a synchronous in-process application event publisher initially; do not add a message broker for this migration.
6. Electron Main owns composition and lifecycle. Existing `AcpManager` remains a compatibility facade while its responsibilities are extracted. The two supported Harnesses, Codex and DeepSeek, remain supported.
7. Application events preserve `workspaceId`, `roomId`, `agentId`, and entity IDs where applicable. Consumers route state changes by scope and tolerate duplicate delivery.

## Current and target mapping

| Responsibility | Current implementation | Target boundary |
| --- | --- | --- |
| UI state and rendering | Renderer components and `App.tsx` | Renderer presentation models driven by IPC and application events |
| Application rules | Conversation, Agent/Harness configuration validation, workspace todo/file entry points, collaboration rules, and relay prompt composition are extracted; ACP session lifecycle is in `AcpSessionRuntime` | Use cases under `src/main/application`, depending on repository and external-capability ports |
| Persistence | `SqliteDatabase` and SQLite adapters in `src/main/infrastructure`; application data and Agent settings enter through application services | Infrastructure repositories over SQLite, closed by Main's composition root |
| GUI boundary | `registerHandlers.ts` and `preload/index.ts` | Typed, validated IPC adapter and narrow preload API |
| ACP | `AcpConnection` launches Harness over stdio and sends `session/new`; `AcpSessionRuntime` owns live scoped sessions; `AcpEventMapper` normalizes session notifications | ACP client adapter translating Harness protocol traffic to application operations/events |
| MCP | Services under `src/main/services/mcp` serve MCP; a Node-compatible process entry calls Main's loopback API, which invokes application use cases | Keep the runtime process boundary, then expand the application API/use cases without exposing storage internals |
| Harness and model APIs | Codex and DeepSeek local Harness processes | Remain Harness responsibilities; model APIs are not MicroLink application infrastructure |

## Migration rules

- Every business capability has one application-layer entry point used by GUI and MCP.
- Adapters validate protocol shape and scope, then map to application commands/queries. They do not pass SDK or database objects across boundaries.
- Keep compatibility facades only during migration; remove them after callers move and tests prove there are no remaining dependencies.
- Extract one vertical slice at a time. Do not combine code movement with unrelated behavior changes.
- Each completed slice must prove scope isolation and immediate UI refresh from GUI and Agent mutations before expanding the same pattern to more capabilities.

## Current progress and remaining extraction

- Workspace todos use an application service, SQLite repository adapter, scoped events, IPC adapter, and MCP API adapter while preserving the database schema and tool contract.
- Todo SQL and transactions are owned by `SqliteWorkspaceTodoRepository`; `SqliteDatabase` owns connection/schema lifecycle and GUI state persistence remains behind `SqliteApplicationStateRepository`.
- GUI state and Harness/Agent settings are routed through dedicated application services; `AcpManager` no longer accesses or closes the persistence repository directly.
- `AgentSettingsApplicationService` validates and normalizes Agent and fixed Harness settings, identifies which runtime sessions are affected, and rejects unsupported Harness sets; `AcpManager` owns only the runtime side effects and persistence handoff.
- MCP operation events carry a presentation target (`conversation` or `todo_panel`); the Renderer maps workspace events to scoped actions before updating conversation or todo state.
- Workspace file IPC operations go through `WorkspaceFileApplicationService`, whose port is implemented by the safe `FileWorkbenchService`; Electron-only opening and image-token capabilities are injected at composition.
- `ConversationApplicationService` owns chat input validation, Agent/workspace membership checks, localized user identity, the shared roster prompt, Agent fan-out, and post-turn collaboration queue flush; it calls the ACP runtime through a narrow session port.
- Agent discovery, room membership checks, message validation, localized relay prompt composition, bounded per-Agent queues, and retry policy use `AgentCollaborationApplicationService`; the ACP session adapter provides member status and delivers prepared messages through a runtime port.
- `AcpSessionRuntime` owns live ACP connection reuse, room/workspace scoping, context changes, cancellation, disposal, and recovery after MCP Host failure; `AcpManager` supplies the Harness-specific connection factory.
- `AcpEventMapper` converts raw ACP notification variants into typed message, tool activity, plan, and configuration events before emitting them to the Renderer.
- `runtimeEventHandler.ts` consumes normalized ACP events and updates Renderer presentation state through injected setters; `App.tsx` retains the IPC subscription and UI-owned state but no longer contains the event dispatch/trace adaptation logic.
- Electron Main composes persistence, application services, ACP client, MCP Host process, and the authenticated API. The Host control protocol and API both use explicit versioning.
- Shared contracts are split by ownership in `src/shared/contracts` (Agent, Harness, ACP, runtime events, workspace, downloads, and Preload/IPC). Main, Preload, Renderer, and shared code import those feature contracts directly; `src/shared/types.ts` remains only as a migration-compatible re-export barrel.
- The Host lifecycle is monitored; unexpected exit invalidates registrations and closes affected ACP sessions so the next turn can reconnect cleanly.
- `useApplicationData` owns Renderer hydration, migration, serialized persistence, and the persisted workspace/conversation/profile state. Todo refresh revisions are keyed by workspace so background changes are applied to the correct panel when that workspace is selected.
- `registerHandlers.ts` depends on the application-owned `AcpRuntimePort`, not `AcpManager`; boundary tests reject a reverse dependency from the ACP adapter into IPC. The IPC adapter validates application-state shape/scope and attachment upload metadata and byte limits.
- The subprocess/API contract test now kills a live Host, verifies its registration credentials are revoked, restarts it through the normal registration path, and confirms a newly issued credential succeeds.
- Application shutdown waits for the MCP Host's bounded shutdown handshake before closing the authenticated API and SQLite repository; a timed-out child is forcibly terminated.
- Authenticated MCP tool calls append a JSONL audit record containing caller, scope, tool, result code, and duration; request content and result bodies are not stored, and the writer flushes at shutdown.
- Remaining extraction: `App.tsx` still composes workspace/conversation actions with dialogs and owns broad presentation-only state. `AcpManager` remains a compatibility facade for Harness launch probing, sign-in, usage, extension inventory, and attachment/image capabilities; specialized adapter services already own the integrations. Further facade extraction can move one capability at a time without changing ACP protocol or UI behavior. `FileWorkbenchService` remains the safe filesystem and watch adapter.
- No remote-access security guarantees are implied by a local loopback API.
