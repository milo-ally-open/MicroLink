# MicroLink 架构说明

## 运行结构

MicroLink 由 Electron 主进程、preload bridge 和 React renderer 组成。主进程拥有文件系统、进程启动、SQLite 和 Harness 连接权限；renderer 通过 `contextBridge` 暴露的窄 API 请求操作。BrowserWindow 开启 `contextIsolation` 与 sandbox，并关闭 `nodeIntegration`。

```text
React renderer
  └─ window.microlink (preload API)
       └─ validated IPC handlers
            ├─ AppDatabase (SQLite)
            ├─ WorkspaceService (workspace file boundaries)
            └─ AcpManager
                 ├─ HarnessRegistry (Harness 配置、迁移、默认 Agent 模板)
                 ├─ launchCommand (跨平台命令解析、Windows 启动器、系统 PATH 补充)
                 ├─ 外部 ACP 服务进程（stdio JSON-RPC）
                 ├─ AgentCommunicationServer (local MCP)
                 └─ HarnessUsageService (可选厂商用量适配器)
       └─ microlink-image protocol → Sharp thumbnail pipeline
```

## 数据归属

| 数据                                                            | 持久化位置                           | 说明                                                                                 |
| ------------------------------------------------------------- | ------------------------------- | ---------------------------------------------------------------------------------- |
| 工作空间、会话、消息、个人资料、界面语言                                          | `microlink.sqlite3`             | SQLite 数据库位于应用 user data 目录                                                        |
| Harness 配置、Agent、模型、推理档位、提示词和能力选择                             | SQLite 的 `acp_agent_settings`   | 存储版本化 JSON（`version: 2` 的 `harnesses` + `agents`）；首次启动可从旧 `settings.json` 或旧数组格式迁移 |
| Codex 登录与隔离配置                                                 | 应用数据目录下的 `codex-home/`          | 与用户全局 Codex Home 分离                                                                |
| DeepSeek Harness 运行数据（profiles、sessions、storages、attachments） | 应用数据目录下的 `dsh-home/`            | 通过 `DSH_HOME` 与桌面版隔离，避免两边写同一个 profile                                              |
| DeepSeek 账户凭据                                                 | `dsh-home/.credentials.yaml`    | 首次启动从用户自己的 `~/.dsh` 复制一次；之后由 dsh 自己维护，不进入 SQLite、日志或 renderer                      |
| 聊天附件                                                          | 工作区 `.microlink/attachments/`   | 消息中保存文件路径和元数据；离开应用数据库生命周期                                                          |
| 生成图像预览                                                        | Codex 运行数据与应用可访问的图像文件           | 主进程验证隔离 Home 下的文件，为预览签发短期随机令牌；自定义安全协议按需流式读取文件，不跨 IPC 传输 Base64 图片                  |
| DeepSeek 用量 API Key                                           | 加密文件 deepseek-usage-api-key.enc | Electron safeStorage 加密，不进入 SQLite、日志或 renderer 持久存储                               |
| 运行时、缓存、临时文件                                                   | 应用 user data 目录                 | 可重建数据，不应放入版本控制                                                                     |

开发版默认使用 `.dev-microlink-data/`，打包版使用系统用户数据目录中的 `MicroLink/`。旧版应用数据只在目标数据库尚不存在时迁移复制；旧文件会保留。工作区附件不会随应用数据库迁移、重置或卸载自动清理。

## Harness、Agent 与会话

* Harness 是用户配置的**外部** ACP 服务：id、名称、说明、启动命令、参数、工作目录、环境变量和能力 profile。应用只带两条种子配置（Codex、DeepSeek Harness），不安装它们的 CLI，也不把启动路径固定到自身的依赖目录。
* 能力 profile 决定可选能力与厂商启动注入：`codex`、`deepseek` 保留既有集成；未知或 `generic` 的 Harness 只提供 ACP 标准能力和 MicroLink 自己的通信 MCP，不显示不会生效的开关。
* Agent 是 Harness 下可配置的具体实例。实例保存名称、角色、简介、提示词、头像、模型、推理档位和能力选项，启动方式完全来自所属 Harness。
* 启动解析顺序：配置的命令为 `node` 时使用兼容的 Node 运行时并校验入口脚本；其余命令按绝对路径或 PATH 查找；Windows 上的 `.cmd`/`.bat` 通过 `cmd.exe` 启动。找不到命令、工作目录或入口脚本时，Agent 状态会给出可操作的具体错误，而不是笼统的“未配置”。
* 子进程环境由 Harness 配置的环境变量、应用自带目录、用户 PATH 和常见安装目录合并而成，避免从图形界面启动时 PATH 不完整。
* Codex 使用应用数据目录下的 `codex-home/`；DeepSeek Harness 使用同级的 `dsh-home/`（通过 `DSH_HOME` 告知）。两者都不写用户的全局目录，因此多个客户端可以并存。`DSH_HOME` 可在 Harness 配置的 `env` 中覆盖。
* dsh 每次启动都会重写 `profiles/<profile>/cordis.yml`。把它固定在应用数据目录后，进程权限（例如以较低完整性级别启动时）不再影响 `~/.dsh`，也避免与 DeepSeek Harness 桌面版争用同一个 profile。
* dsh 当前版本没有交互式登录，账户凭据只在 `$DSH_HOME/.credentials.yaml`。应用首次启动时从用户的 `~/.dsh` 复制一次到 `dsh-home/`；凭据文件由 dsh 原子重写，所以不做链接复用。如果账户刷新会轮换令牌，桌面版与 MicroLink 可能需要各自重新登录。
* 设置以版本化 JSON 保存在 SQLite。旧版数组或 `{ workspace, agents }` 设置会自动迁移：原来的每 Agent 启动命令提升为对应的 Harness 配置，因此升级后仍启动同一个适配器。
* 每个 Harness 可保存一次显式连通测试的结果：`verification` 记录通过与否、时间、服务名与版本或失败原因。它只是下次打开界面时的提示，不代表 Harness 当前可用；真实会话启动失败不会改写它。
* 连通测试由 `HarnessProbe` 执行，不依赖 Electron：用与正式会话相同的命令解析和环境构造启动进程，完成 `initialize` 与 `session/new`，然后关闭。测试只读——不发 prompt、不读写工作区，服务端发起的权限或文件请求一律拒绝。失败分为缺命令、不可执行、进程退出、协议不匹配、握手失败、建会话失败和超时，各自附带下一步。测试结果按“启动签名”（命令、参数、工作目录、环境变量、能力 profile）缓存，因此保存刚测过的同一份配置会保留这次验证；改动启动方式则自动失效。
* 工作空间维护该空间的成员；会话参与者来自用户在工作空间中选择的 Agent 成员。对话消息发给参与者，`@` 可指定具体 Agent。
* 删除工作空间只会移除 MicroLink 中的工作空间记录和视图，不会删除关联文件夹或其中的用户文件。
* 删除会话会从 SQLite 中删除会话及其消息记录；这不会删除工作区附件目录中的文件。
* Agent 会话按需启动。Harness 的认证、审批、隔离和沙箱规则仍由 Harness 控制。工作区作用域与审批的设计见 [DSH 工作区权限与作用域](DSH-PERMISSIONS-PLAN.md)。
* Codex 登录使用设备码：Harness 级入口每次通过 Codex CLI 的 `login --device-auth` 新建一次流程，右侧检查器的「浏览器」标签页加载 `auth.openai.com` 并在标签栏显示一次性代码。即使已经登录也会重新走一遍，避免 ACP `authenticate` 在已登录时静默返回、看起来像按钮失效。登录状态写在 Harness 自己的 `CODEX_HOME` 中，同一 Harness 下的 Agent 共用。
* DeepSeek Harness 的 ACP profile 没有登录方式：`authenticate` 立即成功，`authMethods` 为空。dsh 的 DeepSeek 登录是 Host Web UI 里的浏览器 OAuth，凭据落在 `$DSH_HOME/.credentials.yaml`。因此 Harness 级「登录 DeepSeek」会临时用同一份 Harness 配置启动 dsh 的 `web` profile（只绑定 `127.0.0.1`、随机端口、`--no-open`），在右侧「浏览器」标签页打开它打印出的本机地址；登录完成后凭据由 dsh 自己写入该 Harness 的 DSH_HOME，ACP 会话下一次请求即可使用。关闭标签页、Harness 配置变化或 10 分钟超时后关闭临时服务。MicroLink 不解析或转发 DeepSeek 令牌，只观察账号记录是否存在及是否变化。
* 右侧检查器的「浏览器」标签页是普通网页容器：`webview` 只允许 http/https，不注入 preload、不开 Node。它触发的下载由主进程的 `DownloadManager` 接管——Chromium 自带的下载写入在受限令牌下会立刻中断，而且 Electron 没有下载栏；因此主进程用该 webview 的 session 重新发起请求（带上登录 Cookie），流式写入磁盘，并把进度广播给界面。工具栏上的下载按钮会显示活动数量和下载列表（进度、速度、打开所在文件夹、取消、清除记录），新下载会自动展开气泡。文件优先写入系统「下载」文件夹；当当前账户对该目录没有写权限时，退回「文档/MicroLink Downloads」并在面板中说明原因。下载项的「打开所在文件夹」不启动新的资源管理器进程，而是请系统已在运行的资源管理器显示目录并选中文件，因此不会触发低完整性进程启动更高完整性程序时的权限错误。

## Tools、MCP、Skills、Plugins

能力配置属于单个 Agent，分类名称固定为 **Tools、MCP、Skills、Plugins**。预设模式启用 Harness 预设能力；自定义模式仅开放当前集成能逐项控制的能力。

* Codex 原生工具由 Codex 自己管理。MicroLink 不伪造 ACP 没有提供的逐工具开关。
* Codex 的 MCP、Skills 和 Plugins 清单从隔离 Codex Home 的配置或目录读取；若未配置或无法读取，界面展示来源状态和空清单。
* DeepSeek Harness 的 ACP 能力受其 profile 和运行时策略约束。应用能读取 profile 暴露的 MCP/插件信息；某些 Skills 或插件无法逐 Agent 隔离时按只读信息展示，不提供误导性的开关。
* MicroLink 自己的 MCP 服务作为 MCP server 注册，不计入 Harness 原生 Tools。其工具为 `list_agents`、`send_message` 和 `ask_user_question`。`ask_user_question` 会等待用户回答后才返回，答案以问答卡片的形式内联显示在聊天记录中；Codex 和 DeepSeek Harness 都通过同一套 MCP 工具提问。
* 能力变更对新建的 Harness 会话生效。Harness 的安全审批和沙箱始终优先。

## 账户用量

用量只在 /harness 面板或 Harness 设置打开期间读取，每 30 秒轮询一次，窗口重新获得焦点时立即刷新；不写入 SQLite，也不保存历史。

* Codex ACP bridge 及其锁定的 JavaScript 运行依赖随 MicroLink 安装包交付，由 Electron 内置 Node.js 启动；Codex CLI 本身仍需用户安装，`CODEX_PATH` 指向该 CLI。用量面板只显示 Codex App Server 返回的 300 分钟和 10080 分钟窗口。ChatGPT 账户限额依赖 ChatGPT 登录；API Key 登录不提供 ChatGPT 订阅窗口。
* DeepSeek 通过官方 GET <https://api.deepseek.com/user/balance> 查询 API 账户余额。用户需单独提供 API Key；这不是 DeepSeek Harness ACP 或其浏览器 OAuth 账户额度，且 MicroLink 不读取或解密 Harness 凭据。
* 两个请求均由主进程发起，不将认证令牌发送到 renderer。DeepSeek API Key 使用 Electron safeStorage 加密，并可在设置中删除。

## 消息、附件与协作

主进程根据 IPC 请求验证工作区、Agent、附件数量和文件路径。工作区关联文件夹中第一个目录作为 Harness 会话工作目录，其余目录也属于该会话的授权访问范围。写入操作通过应用权限流程处理。

附件在工作区内生成副本；消息保留附件路径，因此后续 Agent 可以通过自己的文件工具读取同一文件。图片预览与路径信息分开呈现：路径对人类界面可隐藏，但仍随提示传给 Agent。单条消息的附件数量、单文件和总大小上限由服务端验证。

附件不经单个大型 Base64 IPC 请求上传。renderer 分段读取文件并按顺序发送有大小上限的二进制块；主进程校验总长度、顺序和工作区边界后再写入附件文件。Codex 生成图像则沿用 generated_images 文件路径：主进程在 IPC 前裁剪工具事件中的内嵌图片数据，生成短期令牌，通过自定义协议流送 Sharp 转换的 1600 px WebP 缩略图。缩略图只进入有字节数与条目数上限的内存缓存；复制按钮让主进程从原文件写入 PNG 剪贴板，因此复制不损失原图像素。

MCP 服务使用本机回环地址。每个 Agent 会话按配置注册工具；`send_message` 的正文直接交给目标 Agent，不额外复制成一条聊天消息，避免重复消耗上下文。目标 Agent 可按需启动，协作消息回复写入共享会话。转发跳数有上限以避免循环。

## 国际化与界面

renderer 的文案集中在 `src/renderer/src/i18n.tsx`，支持简体中文、日语和英语。添加界面文案时应同时补齐三种语言，避免页面混用语言。用户选择的语言保存在 SQLite。

深色模式是把整套浅色设计整体 `filter: invert(1)`，因此新增界面元素时按浅色配色书写即可，不要再单独写深色分支，也不要用深色面板做“反色块”。布局区域上唯一的例外是内嵌网页：`.browser-page` 会再反转一次，把浏览器内容还原成网页自己的颜色，否则整个页面会被反成负片。主题切换时 renderer 通过 `IPC.setTheme` 通知主进程，由 `nativeTheme.themeSource` 驱动 Windows 标题栏和系统对话框，避免原生窗口条与界面出现色差；`color-scheme: light` 则保证表单控件仍按被反转的浅色设计渲染。

## 主要代码入口

* `src/main/index.ts`：Electron 启动、user data 路径、主窗口生命周期、`microlink-image://` 协议。
* `src/main/ipc/`：renderer 可调用的 IPC handler（`registerHandlers.ts`）、载荷校验（`validate.ts`）、事件脱敏（`sanitizeEvent.ts`）、内嵌浏览器下载管理器（`downloads.ts`）。
* `src/main/services/AppDatabase.ts`：SQLite schema 与持久化。
* `src/main/services/WorkspaceService.ts`：工作区关联路径和文件访问边界。
* `src/main/services/acp/AcpManager.ts`：Harness 与 Agent 的**编排**——配置校验与持久化、会话建立、prompt 与协作消息路由。具体能力都委托给下面的模块，本类不直接扫描系统目录或解析安装包。
* `src/main/application/harness/` 与 `src/main/infrastructure/LocalHarnessInstallationProvider.ts`：固定 Harness 的发现用例与平台适配。自动模式将 Codex 桥接器映射到用户安装的 Codex CLI，将 DeepSeek 连接到桌面应用提供的 `dsh`；手动模式仍走通用命令解析。安装路径和登录状态仅为实时结果，不持久化。
* `src/main/services/acp/common/`：通用 ACP 实现，不依赖具体厂商——`AcpConnection.ts`（单 Agent ACP 会话）、`HarnessRegistry.ts`（配置校验与默认模板）、`HarnessProbe.ts`（连通测试）、`harnessEnvironment.ts`（子进程环境装配）、`extensionInventory.ts`（扩展清单）、`AgentCommunicationServer.ts`（本机 `list_agents`、`send_message`）、`AgentAuthenticationManager.ts`、`agentPrompts.ts`，以及三类可复用服务：`imagePreviews.ts`（`microlink-image://` 令牌与工作区路径校验）、`attachmentUploads.ts`（分块上传）、`loginProcess.ts`（登录子进程的启动与结束）。
* `src/main/services/acp/codex/`、`src/main/services/acp/dsh/`：厂商相关逻辑。Codex 的设备码解析与登录流程在 `codex/codexLogin.ts`、`CodexLoginService.ts`，其环境与清单在 `codexEnvironment.ts`、`codexInventory.ts`；dsh 的 `DSH_HOME`、网页登录、补丁与环境在 `dsh/` 下同名职责的文件中。
* `src/main/services/usage/HarnessUsageService.ts`：按 Harness 分派的用量门面；具体适配器在 `usage/codex/CodexUsageAdapter.ts` 与 `usage/dsh/DeepSeekUsageAdapter.ts`。
* `src/main/utils/launchCommand.ts`：跨平台外部命令解析、Windows `.cmd`/`.bat` 启动器、系统 PATH 补充与环境变量合并。
* `src/main/utils/terminateProcessTree.ts`：Windows 通过 `taskkill` 结束服务进程树；macOS/Linux 通过独立 POSIX 进程组结束进程树。
* `src/shared/agentCapabilities.ts`：能力默认项、规范化和可用能力定义。
* `src/renderer/src/hooks/useHarnessLogin.ts`：Codex / DeepSeek 两种登录流程共用的状态轮询 hook，差异只体现在各自的 adapter 上。
* `src/renderer/src/i18n.tsx`：界面翻译字典。
* `electron-builder.config.mjs` 与 `scripts/{win,mac,linux}/package.mjs`：分别构建 Windows NSIS、macOS DMG、Linux AppImage/DEB；产物按系统写入 `release/{win,mac,linux}/`。各平台都使用 Electron 内置 Node.js，不再单独捆绑 Node runtime；Codex ACP 桥接器按需从官方 registry 下载、校验并安装到用户数据目录，不计入安装包。
