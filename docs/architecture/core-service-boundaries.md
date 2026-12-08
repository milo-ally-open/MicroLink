# MicroLink Core Service Boundaries

## Runtime shape

```text
Renderer
  ├─ window.core: transport-neutral application client
  └─ window.microlink: Electron-only capabilities (dialogs, terminal, window state, downloads)
           │ preload + validated IPC
           ▼
Electron Main composition root
  ├─ CoreService: application facade, events, runtime snapshot
  ├─ ACP adapters: session runtime, Harness administration, launch/authentication
  ├─ MCP adapters: authenticated loopback API and child-process host
  └─ infrastructure adapters: SQLite, filesystem, SSH/SFTP, process and secrets
```

Core is instantiated in Electron Main for this phase. It has no Electron import and does not open a network listener. The preload exposes a `CoreClient` separately from the desktop bridge. Renderer business calls use `window.core`; the remaining `window.microlink` methods are operating-system or window capabilities.

## Ownership and dependency direction

| Area | Owns | Must not own |
| --- | --- | --- |
| Renderer | Rendering, selection/expanded state, unsent drafts, local event projection | ACP sessions, persistence rules, authorization decisions, MCP execution |
| Core application | Use cases, persisted application state writes, permission/question lifecycle, MCP policy and scoped workspace operations | Electron, IPC channels, React, concrete filesystem/SSH/ACP implementations |
| Main adapters | Process lifecycle, composition, IPC validation, ACP/MCP protocol translation, native dialogs and OS integration | Renderer business rules or alternate persistence writers |
| Infrastructure | SQLite and external resource access behind ports | UI state or authorization policy |
| Harness ACP adapter | ACP connection/session operations and Harness-specific discovery/auth/configuration | UI or MCP ingress behavior |
| MCP ingress adapter | MCP protocol parsing, registered-host authentication, subprocess lifecycle | Direct database writes, ACP internals, trusted identity from tool arguments |

Persisted workspaces, conversations, profile, language and application settings are loaded and updated through Core's `ApplicationDataApplicationService`. The Renderer may hold a display projection but submits bounded per-entity mutations; it cannot replace the authoritative full snapshot. SQLite and existing legacy import remain infrastructure details.

## Core contracts

- `CorePort` is the host-side application boundary implemented by `CoreService` and consumed by Main adapters.
- `CoreClient` is an independently declared, transport-neutral Renderer-facing contract exposed through preload. It contains business operations and Core event subscriptions only; Electron-only capabilities stay on the desktop bridge.
- `ApplicationDataCommand` and shared feature contracts define mutation payloads. IPC validates untrusted payloads before calling Core.
- `CoreSnapshot` contains current runtime state and pending permission/question work. `connectCore` subscribes before reading the snapshot; sequenced events after its sequence are delivered to the client. No replay log is retained; reconnect by requesting a fresh snapshot.

### Command and query inventory

| Use case | CoreClient operations | Authoritative owner |
| --- | --- | --- |
| Runtime and chat | `getStatus`, `getExtensionInventory`, `prompt`, `cancel`, `cancelAgent`, `deleteConversation` | Core session/application services; ACP adapter owns protocol sessions |
| Harness and Agent administration | `configureAgents`, `configureHarnesses`, `refreshHarnessInstallations`, `testHarnessConfiguration`, model/capability queries, login and usage operations | Core facade over Harness administration adapter |
| Persisted application data | `loadAppData`, `updateAppData` with bounded `ApplicationDataCommand` mutations | Core use case and SQLite/configuration repositories |
| Workspace | file listing, create/read/write, preview, image import, watch, todos, remote connection and directory operations | Core workspace use cases; filesystem/SSH adapters perform I/O |
| Decisions and communication | `respondPermission`, `answerQuestion`, `startCommunication` | Core permission, question, and collaboration services |
| MCP ingress | authenticated application API carries a trusted registration and normalized tool request into `invokeMcpTool` | Core verifies Agent, workspace, permission profile, and path scope |
| Desktop-only capabilities | native folder/executable pickers, window/theme/zoom, OS path open, downloads, terminal, clipboard and file preview helpers | Electron desktop adapter; excluded from `CoreClient` |

Core events are `CoreEventEnvelope { sequence, event }`. Runtime events include normalized ACP session updates, Agent status/error, and turn completion; application events include persisted-data changes, workspace todo/operation updates, user-question requests/results, permission requests/results, and file-write notifications. Each event is typed in `src/shared/contracts/events.ts`; event sequence is monotonically increasing for this Core process and is not persisted.

### Identity, errors, and reconnect behavior

- Renderer connections are scoped to the sending `webContents.id`; preload generates an unguessable connection id for event filtering. A reconnect replaces that sender's prior subscription. Destroyed renderers lose their subscription automatically.
- MCP Host identity is bound to a server-issued registration and authenticated loopback token. Tool arguments cannot choose their Agent or workspace identity. Core rechecks workspace membership and capability policy for every invocation.
- Workspace file operations receive a workspace id and folder index. Remote operations additionally bind the registered connection id and canonical linked-path subtree. Agent permission requests carry a source, target, and requested grant scope; only explicit Core decisions resolve them.
- IPC adapters validate bounded payload fields and reject invalid commands before dispatch. Application use cases validate business invariants and return rejected promises/errors; ACP protocol failures are normalized as `agent_error`/status events. There is no durable error/event replay store in this phase.
- `connectCore` registers the event listener before asking Main for the snapshot. Main subscribes synchronously and reads a snapshot with its current sequence in the same event-loop turn. Preload buffers events until it receives that sequence and then forwards only newer envelopes. On reconnect, the renderer discards old runtime projections and reconstructs them from the new snapshot plus live events.
- Initial Core connection waits until persisted application data has been hydrated from Core or the one-time legacy import has committed. The first snapshot therefore cannot race application-data initialization.

## Migration map

| Previous responsibility | Current boundary | Compatibility / migration handling |
| --- | --- | --- |
| Renderer full snapshot persistence in `useApplicationData` | Core `ApplicationDataCommand` and `ApplicationDataApplicationService` | Legacy browser state is imported once only if Core storage has no initialized data; later writes are per-section/entity mutations against current stored state |
| `AcpManager` mixed runtime/admin/launch/auth responsibilities | `AcpConversationSessionService`, `AcpHarnessAdministrationService`, `HarnessLaunchService`, `HarnessAuthenticationService`, `HarnessConfigurationProbeService`, `AcpConfigurationRegistry` | `AcpManager` remains the composition/facade for Main callers; ports keep Core independent of implementation classes |
| Main-owned permissions and questions | `PermissionApplicationService` and `UserQuestionApplicationService` behind Core ports | Snapshot restores pending cards; each response, timeout, Agent cancellation, or application shutdown removes the pending request and emits one terminal event |
| MCP Host and application API duplicated schemas / direct service access | Shared MCP schemas, authenticated transport adapter, `McpToolApplicationService` | Host retains its child-process boundary; trusted registration is passed to Core, which revalidates policy and resource scope |
| Renderer access to a combined Electron bridge | `window.core` and `window.microlink` | Shared CoreClient has business operations; native OS/window APIs stay behind DesktopCapabilities |

The migration is intentionally in-process: no separate npm package, standalone daemon, public port, or additional runtime is produced. The verified rollback point is the `stable/core-service-baseline-2026-12-08` tag. Changes after that tag are an in-progress working-tree refactor until separately reviewed and committed.

## Protocol directions

- Core is an ACP client. Harness adapters connect outward to Codex, DeepSeek Harness, or another ACP-compatible Harness. Harness-specific differences stay behind adapters and capability reports.
- MCP is inbound. Harness agents call the MCP Host; the Host authenticates to the loopback application API, which delegates to Core use cases. Workspace identity comes from the trusted registration, and Core enforces workspace/path scope and permission rules.
- Remote MCP and workspace/collaboration MCP share Core policies. MCP schema definitions are shared between the Host and Main adapter.
- Mobile/network transport, device identity, push notifications, independent Core processes and public listeners are not part of this phase.

## Lifecycle

Core shares the desktop application's process lifecycle. Shutdown disposes ACP sessions and cancels pending approval/question requests. No tray-resident background service is introduced. Renderer reload or reconnect obtains a new snapshot and then consumes live events.

## Boundary checks

`npm run test:architecture` runs the production build, type check, Core/application boundary checks, IPC validation tests, runtime/MCP/permission tests, and packaged-artifact validation tests. `npm run package:win` adds NSIS artifact integrity checks, embedded ACP runtime checks, and a packaged application startup smoke test.

Current automated evidence includes 114 architecture cases covering Core dependency direction, split ports, persisted-state mutation merging, pending permission/question snapshots and terminal decisions including timeout, remote-workspace scopes and approvals, shared MCP schemas, preload snapshot/event buffering, renderer CoreClient isolation, ACP conversation-to-session paths for both Codex and DeepSeek Harness profiles, framework-neutral Core event naming, and renderer-scoped workspace watch events flowing through the Core event stream. The latest Windows package was built and its extracted application reached Main, Agent-services, and Renderer readiness. These automated/fake-protocol checks do not replace a live user-authenticated Codex/DeepSeek Harness chat, which must be verified in the installed product with the user's configured Harness accounts.
