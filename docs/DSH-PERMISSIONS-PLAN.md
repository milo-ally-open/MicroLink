# DSH 工作区权限与作用域（设计与实施计划）

本文只覆盖 DeepSeek Harness（`capabilityProfile: "deepseek"`）这条线。Codex 侧后续再对齐，机制保持可复用。

## 状态

| 阶段 | 状态 | 说明 |
| --- | --- | --- |
| P1 能力捕获与作用域诚实化 | 已完成 | `initialize` 能力已保存并经 `getAgentCapabilities` 暴露；`session/new` 按能力门控 `additionalDirectories`；提示词只描述真实声明的范围；工作区对话框增加作用域说明 |
| P2 审批语义与审计 | 已完成 | `source` / `scope` 已加；客户端文件写入支持「本会话允许」（内存授权）；审批结果作为活动记录写入会话，可区分来源与拒绝方；审批入口是成员栏头像上的红色数字气泡，点开进入审批收件箱，Esc 不再自动拒绝 |
| P3 工作区权限策略 | 已完成 | 权限挂在 Agent 上：三档 `mode` 对应 dsh 原生预设，逐目录 `readOnlyFolders` 编译成 `sandbox-policy.additionalWritableRoots` |

实现说明（与初版计划的差异）：

- 策略存储在 `AgentConfiguration.permission`，而不是工作区表。这样「智能体配置里的权限管理」与 `/permission` 命令天然同步，也避免一次 DB 迁移。
- 三档模式直接映射 dsh 的 `DSH_PERMISSION_MODE`（`read-only` / `workspace-write` / `danger-full-access`），由 dsh 的 sandbox 和 approval 执行；approval 策略由 dsh 的 profile 按 mode 推导。
- 逐目录写权限编译进 `sandbox-policy.additionalWritableRoots`：可写目录 = 会话工作区目录 − `readOnlyFolders` − 主目录（主目录本身是 `workspace-write` 的边界）。patch 按 room 生成，避免多会话互相覆盖。
- 作用域声明仍只受 ACP 能力约束：dsh 未公布 `additionalDirectories`，因此仍只声明主目录；只读目录在 dsh 侧由 writable roots 控制，在 MicroLink 侧由策略拒绝。
- 客户端写入的拒绝会先走策略判断，再走用户审批；策略拒绝会记一条 `deny` 审计记录，不弹窗。

已知边界（dsh 自身语义）：

- `dsh-sandbox-policy` 的类型注释明确：Windows 上进程级 confinement 会忽略 `additionalWritableRoots`，只有 harness 的文件工具遵守。因此逐目录粒度对 dsh 的 fs 工具有效，对 shell 命令主要靠三档 mode 约束。
- `danger-full-access` 下 dsh 不再询问审批；MicroLink 的客户端桥仍保持工作区边界。

## 1. 背景

MicroLink 作为 ACP 客户端，工作区可能包含多个本地文件夹。当前实现把第一个文件夹作为会话 `cwd`，其余文件夹只写进提示词文本。这带来两个问题：

1. **作用域没有真正声明**：Harness 只知道 `cwd`。对 dsh 来说，第二个文件夹是否可访问完全取决于它自己的策略；界面却容易让用户以为已经授权。
2. **能力不可见**：`initialize` 返回的能力没有保存，界面无法按 Harness 实际公布的能力显示入口。

这不是「客户端沙箱」问题。客户端无法、也不应该代替 Harness 执行路径级强制。

## 2. 职责边界（继承 Harness）

| 能力 | 归属 | MicroLink 的做法 |
| --- | --- | --- |
| 会话作用域（哪些目录） | 客户端声明 | `cwd` + `additionalDirectories`（后者仅在 Harness 公布能力时） |
| Harness 内工具的路径/命令/网络限制 | Harness | 只转发审批，不绕过、不伪造 |
| 客户端代理的文件读写（`fs/*`） | 客户端 | 已有 `WorkspaceService` 根目录校验 + 写前审批 |
| 审批与审计的呈现 | 客户端 | 标注来源、记录决定，区分谁拒绝了请求 |
| 能力开关的展示 | 客户端 | 只展示 Harness 公布的能力 |

原则：**客户端声明作用域、聚合审批、执行自己那一层的白名单，其余交给 Harness。**

## 3. 现状与证据

已实现：

- `WorkspaceService` 用 `realpath` 校验读写路径，阻止 `..` 与符号链接逃逸。
- `fs/write_text_file` 写前弹审批；`session/request_permission` 原样透传 Harness 的选项。
- 多文件夹会写进提示词文本。

缺口：

1. `session/new` 只发送 `cwd` 与 `mcpServers`，没有发送 `additionalDirectories`。
2. `initialize` 只保存 `authMethods`，丢弃 `agentCapabilities`。
3. 没有工作区级策略（只读目录、是否允许命令、网络），也没有「客户端能执行」与「仅声明给 Harness」的区分。
4. 客户端写入审批只有一次性授权，没有会话级授权；没有记录拒绝来源。

协议事实：

- ACP v1 的 `NewSessionRequest.additionalDirectories?: string[]` 用于扩展会话文件系统范围，不改变 `cwd`。
- Agent 通过 `sessionCapabilities.additionalDirectories` 公布支持；未公布即不支持。
- 实测 dsh 0.2.3-alpha 的 `initialize` 返回 `sessionCapabilities: { close, list, resume }`，**没有** `additionalDirectories`，也没有 `systemPrompt`；`authMethods` 为空。

结论：dsh 这条线短期内只能做「诚实声明」，不能依赖 `additionalDirectories`。

## 4. 目标与非目标

目标：

- 让用户清楚知道「哪些文件夹被真正声明给了 Harness」，而不是笼统显示全部已授权。
- 界面只显示 Harness 实际公布的能力。
- 审批可追溯：谁发起的、谁拒绝的、作用域多大。
- 客户端侧的文件读写继续保持严格边界。

非目标：

- 不在客户端实现路径级沙箱，也不声称能强制 dsh 内工具。
- 不修改 dsh 的 profile 组合语义。
- 不改变 dsh 的账户与登录方式（已由 `DSH_HOME` 隔离解决）。

## 5. 分阶段计划

### P1 能力捕获与作用域诚实化（小改动，先做）

1. `AcpConnection` 保存 `initialize` 返回的 `agentCapabilities`，新增查询接口（复用 `listAgentModels` 的探针路径），供设置界面读取。
2. `session/new`：
   - 当 `sessionCapabilities.additionalDirectories` 被公布时，发送 `additionalDirectories = workspace.paths.slice(1)`。
   - 未公布时只发 `cwd`，并在数据层标记「该 Harness 不支持额外目录」。
3. 提示词与界面文案：
   - 只把真正声明给 Harness 的目录描述为工作区范围；
   - 其余目录标为「可通过绝对路径尝试访问，是否允许由 Harness 决定」。
4. 验收：
   - dsh 多文件夹工作区下，界面明确显示「仅主目录已声明」；
   - 支持 `additionalDirectories` 的 Harness（后续 Codex）自动带上其余目录；
   - 单测覆盖「公布/未公布」两条分支与能力解析。

### P2 审批语义与审计（中等）

1. `PermissionRequestEvent` 增加 `source: "client-fs" | "harness-tool"` 与 `scope`（一次 / 本会话）。
2. 客户端文件写入支持「本会话允许」，授权保存在内存（按 room + agent），不落库。
3. 审批结果作为可持久化的活动记录写入会话（只记录路径、工具名、决定与时间，不记录内容），界面可回看。
4. 验收：
   - 同一次会话内重复写入同一白名单目录不再反复弹窗；
   - 会话记录能区分「MicroLink 拒绝」与「Harness 拒绝」。

### P3 权限模式与逐目录读写（已完成）

1. Agent 增加 `permission: { mode: "read-only" | "workspace-write" | "danger-full-access"; readOnlyFolders: string[] }`。
2. `mode` 通过进程环境 `DSH_PERMISSION_MODE` 交给 dsh，对应它自己的 `permission` 预设；approval 策略由 dsh profile 按 mode 推导。
3. `readOnlyFolders` 在会话启动时编译为 `sandbox-policy.additionalWritableRoots`（可写目录 = 工作区目录 − 只读目录 − 主目录），按 room 生成 patch 文件。
4. `/permission` 与 Agent 配置对话框都提供三档选择与逐目录只读勾选，读写同一份 `AgentConfiguration.permission`。
5. 存储复用 `acp_agent_settings` 的 `agents` 数组，无需 schema 迁移；旧的 `scope` 字段在读取时归一到 `workspace-write`。

## 6. 数据结构变更

- `AcpConnection`：缓存 `agentCapabilities`，随连接生命周期存在，不持久化。
- `DesktopApi`：新增 `getAgentCapabilities(agentId)`（探针式，和 `listAgentModels` 一致）。
- `AcpEvent`：`permission_request` 增加 `source`、`scope`。
- `ProjectWorkspace`：新增可选 `permissionProfile`（P3 才启用）。

## 7. 风险与回退

- **误以为客户端能限制 dsh 工具**：所有界面对 Harness 侧限制都必须标注「由 Harness 执行」。
- **能力未公布却发送参数**：`additionalDirectories` 必须按能力门控，否则旧版本 Harness 可能报错。
- **审计记录膨胀**：只记录元数据，设置每条会话的上限。
- 回退策略：P1、P2 都有独立开关；P3 的字段可选，旧数据不受影响。

## 8. 测试与验收

自动检查：

- `check:harness`：能力解析、`additionalDirectories` 门控、策略默认值。
- `check:acp`：审批来源标注、会话级授权的状态机。

手工验收（dsh）：

1. 单目录工作区：声明 `cwd`，提示词与界面一致。
2. 多目录工作区：明确显示「仅主目录已声明」，其余目录为「由 Harness 决定」。
3. 触发一次客户端写入审批并允许；再次写入同一目录，会话级授权生效。
4. 触发一次 Harness 工具审批并拒绝；会话记录显示来源与决定。
5. 查看 Harness 设置：只出现 dsh 实际公布的能力，没有 `additionalDirectories` 入口。
