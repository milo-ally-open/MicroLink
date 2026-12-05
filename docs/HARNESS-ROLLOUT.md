# Harness 外部化与 MicroLink 安装包

MicroLink 保留 Codex 与 DeepSeek 两个固定连接，不分发 Harness 产品本身，也不要求用户安装系统 Node.js。连接设置默认自动发现用户已经安装的 Codex CLI 与 DeepSeek Harness Desktop；仍可切换为手动命令配置。检测到的路径、版本、来源、账号目录和登录标记只作为实时状态返回，不写入设置数据库。

## 固定连接

| 连接 | 默认命令 | 额外依赖 |
| --- | --- | --- |
| Codex | Electron 内置 Node.js 启动安装包内锁定版本的 `codex-acp` bridge 与完整 JavaScript 依赖 | Windows/macOS/Linux 打包时按专用 lockfile 执行 `npm ci`，校验版本、依赖和入口 SHA-256；不捆绑 Codex CLI，`CODEX_PATH` 指向用户已安装的 Codex CLI |
| DeepSeek Harness | 自动发现桌面应用提供的 `dsh --profile acp` | 登录流程使用同一个已发现的 `dsh` 可执行文件临时启动 `web` profile |

Codex 搜索系统 PATH、常见安装目录和 Windows Store 包；DeepSeek 搜索桌面应用资源目录与 PATH。Windows 上的 npm `.cmd`/`.bat` 启动器通过系统命令解释器启动；macOS 和 Linux 直接执行可执行文件。手动配置可以使用 PATH 名称或绝对路径。MicroLink 不把应用目录的 `node_modules/.bin` 加入 Harness 搜索路径。

安装包不依赖用户电脑上的 Node.js 或网络下载 Codex bridge。打包时使用 `scripts/acp/codex-acp-runtime/package-lock.json` 安装完整 JS 依赖，并排除 Codex CLI 的可选平台二进制：运行时始终通过 `CODEX_PATH` 调用用户已经安装的 Codex CLI。若安装包内的 bridge 缺失或校验失败，界面会提示重装 MicroLink；不会把不完整的单入口 npm 解包误判为可用适配器。DeepSeek 旧版默认 npm 启动项（包括 MicroLink 自动追加 ACP patch 的变体）会在升级启动时备份并迁移到自动发现模式；用户自定义入口或 patch 不迁移。

## ACP 边界

通用 ACP 客户端固定协商 ACP v1，并按初始化结果读取可选能力。Agent 名称、报告的版本、协商出的 ACP 版本和 MicroLink 使用的会话能力会出现在连接测试结果中，并随验证信息保存在本机设置中。服务未声明某项可选能力时，MicroLink 不调用该功能或采用可用的默认行为。

会话、prompt、取消、权限和事件映射属于通用 ACP 路径。Codex 与 DeepSeek 的登录、用量和环境设置属于各自的连接适配器。MicroLink 不按 Harness 产品版本决定是否允许启动。

DeepSeek 的 ACP profile 会使用 MicroLink 的 DSH 配置补丁，以保留 Agent 模型、能力策略和工作区写入根设置。补丁及策略脚本是 MicroLink 的适配资源，不是随包分发的 DSH runtime。若上游 profile 格式变化，MicroLink 会在连接测试或会话启动时给出错误，适配器需要按 ACP 与实际配置接口更新。

## 基础安装包内容

- 包含 MicroLink Electron 应用、应用生产依赖和当前 MCP Host 所需代码。
- MCP SDK 与 Zod 在构建时编入独立 MCP Host bundle，不作为应用生产依赖分发。
- `dist/main/*.mjs` 是 Node runtime 外部启动 MCP Host 所需的入口和共享 chunk，会被解包；其他 Electron 资源保留在 `app.asar`，原生模块按 Electron Builder 的规则处理。
- 使用 Electron 自带的 Node runtime 启动固定的 ACP 桥接与 MCP Host 工作进程，不再下载或捆绑额外 Node.js 树；启用 Electron RunAsNode fuse，并关闭 NODE_OPTIONS 与 Inspector 环境注入。
- Codex ACP 归档及桥接入口均不随安装器分发；用户明确启动安装后才从 registry 下载到内存，校验后提取到 MicroLink 用户数据目录。它不包含 Codex CLI 或按平台发布的 Codex 可执行文件。
- 不包含 Codex CLI、DeepSeek Harness、模型服务或其账号凭据；连接沿用用户已安装的 Harness 和现有账号目录。

## 验证方式

改动完成后运行 `npm run typecheck`、`npm run build` 和 `npm run test:architecture`。覆盖 Codex 桥接下载、大小限制、SHA 校验、损坏归档拒绝、暂存切换与离线导入；使用模拟 ACP v1 服务验证版本协商和能力缺省。再分别用用户安装的 Codex CLI 与 `dsh --profile acp` 测试 ACP 连接及登录、会话、取消、权限、MCP 工具和用量路径。

打包后记录安装器、安装目录、生产依赖清单和解包资源大小，并与外置前基线对比。基线记录为 Windows 安装器约 736 MiB，解包 `node_modules` 约 2,358 MiB；前后数字必须来自同一平台和同一构建方式。

## 当前验证记录

2026-12-03 的 Windows x64 历史构建结果（当时桥接器仍随安装包携带；不能作为当前按需安装方案的体积测量）：

| 指标 | 外置前基线 | 2026-12-03 历史构建 |
| --- | ---: | ---: |
| NSIS 安装器 | 771,600,157 B（约 736 MiB） | 213,296,709 B（约 203.4 MiB） |
| 解包应用目录 | 约 2.77 GiB | 722,831,627 B（约 689.3 MiB） |
| 解包 `app.asar.unpacked/node_modules` | 2,472,591,116 B（约 2,358 MiB） | 58,494,423 B（约 55.8 MiB） |

该历史构建安装器比外置前基线减少约 532.6 MiB（72.4%）。`node_modules` 条目数不能视为 Harness runtime 是否存在的判断标准。

2026-12-04 Windows x64 当前源码构建结果：

| 指标 | 当前构建 |
| --- | ---: |
| NSIS 安装器 | 191,178,623 B（约 182.3 MiB） |
| 解包应用目录 | 646,845,219 B（约 616.7 MiB） |
| `app.asar` | 213,151,058 B（约 203.2 MiB） |
| `app.asar.unpacked` 原生依赖 | 59,416,238 B（约 56.7 MiB） |

对照 2026-12-03 的历史安装器，本次减少约 21.1 MiB（10.4%）。安装包内容检查未发现独立 `node.exe`、`resources/node-runtime`、`codex-acp`、`@agentclientprotocol/codex-acp`、`@deepseek-ai/dsh` 或 `@openai/codex`；`app.asar.unpacked/node_modules` 留有应用本身需要的 Sharp/Canvas 等原生模块。此为生成和内容检查结果，没有运行安装器或验证安装后的桌面沙箱权限。

`npm run test:architecture` 在 2026-12-04 通过，58 项测试全部通过；其中包括模拟外部 ACP 子进程的 v1 握手、能力读取、不支持版本拒绝、缺失命令诊断，以及路径解析和环境合并测试。Codex 桥接器另外有 8 项定向测试，覆盖安全提取、校验拒绝、网络重试、下载流大小上限、离线包大小上限和账号目录复用。另在隔离的临时目录安装并启动了真实服务：

| 实际服务 | 结果 |
| --- | --- |
| DeepSeek Harness `0.2.2-rc.5`，`dsh --profile acp` | ACP v1 初始化和 `session/new` 均成功；返回一个模型选项。使用独立临时 profile，没有读取或修改用户登录资料。 |
| `@agentclientprotocol/codex-acp` `2.13.0`，其依赖的 Codex CLI `0.172.0` | 本机隔离 profile 在 ACP 初始化前退出，错误为无法打开 `state_5.sqlite`（SQLite code 14）；同时 Codex 报告创建 PATH alias 被系统拒绝。该次运行不能用来判断 MicroLink 的 ACP 兼容性。 |
| 同一 Codex ACP 适配器，设置 `CODEX_PATH` 使用本机 Codex 桌面包中的 CLI `0.171.0-alpha.13.2` | ACP v1 初始化成功并进入 `session/new`；会话创建返回 `Authentication required`。这证明 ACP 握手通过，但未验证登录态会话、prompt、工具调用或用量。没有读取或借用用户现有凭证。 |

2026-12-04 在 Windows 的 Codex 桌面沙箱中补做 Electron runtime 验证：桥接器由 Electron 24.22.3 启动，ACP 子进程 PATH 被限制为 Windows 系统目录（不含系统 Node.js），并尝试连接 Windows Store 安装的 Codex。桥接器确实启动了 Codex，但 Codex 在本机 `CODEX_HOME` 状态库初始化阶段遇到 Windows 访问拒绝和 SQLite code 14；使用临时 profile 时又在状态库迁移阶段遇到同类 code 14。因此本次不能把它记为 ACP 初始化成功，也不能据此判断普通安装环境会失败。没有调整用户目录 ACL，也没有复制或读取凭据内容。当前执行环境的 Codex 沙箱对该账户目录仅授予只读权限，真实登录态 `session/new` 仍需在普通安装版 MicroLink 环境验收。

同一台开发机没有检测到 DeepSeek Harness Desktop 的官方 CLI 安装路径，`dsh` 目前解析到开发机的 npm 全局命令；所以它此前在隔离临时 profile 下通过 ACP 的结果只验证 CLI 适配，不代表 Desktop 内置 runtime 的验收。Windows 官方 Desktop 路径发现已加入独立单元测试。

因此，DeepSeek npm CLI 的真实 ACP v1 会话创建已通过；Codex ACP 桥接器在先前隔离配置中完成过 v1 初始化，但真实登录态会话与当前沙箱中的 Electron runtime 连接尚未通过。两种 Harness 的用户级 Desktop 安装环境仍需验收。prompt、权限、MCP 与用量的端到端路径也尚未通过目标安装包验证。基础安装包配置不包含 Codex 或 DeepSeek Harness 产品运行时。

2026-12-04 补充验证：此 Windows 用户安装的是 Store 版 Codex。系统中存在单独的 `OpenAI.CodexPrimaryRuntime` 包，其版本号可能高于 Codex 主应用；发现逻辑现只接受名称严格等于 `OpenAI.Codex` 且包含 `app/resources/codex.exe` 的包。本机解析到的可执行文件存在。旧版 MicroLink 保存的 `node.exe + @agentclientprotocol/codex-acp/dist/index.js` 手动启动项会在首次启动时迁移为自动模式；迁移前完整配置先写入用户数据目录 `harness-migration-backups/`，保留工作目录和环境覆盖，并清除旧验证标记。只匹配这一种已知旧入口，其他手动命令保持不变。完整架构测试现为 63 项，全部通过；新增 Store 包筛选与旧配置迁移回归用例。真实 Codex ACP 会话仍受当前桌面沙箱的账户目录权限限制，不能把本机单元验证写成真实登录态连接通过。
