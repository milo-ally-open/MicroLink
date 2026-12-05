# 从零启动与验收

本手册用于在 Windows 上启动 MicroLink 开发版、配置 Codex 与 DeepSeek Harness，并从新建会话完成基础手动验收。

## 运行条件

- Node.js **24.22.3+、26.13.1+ 或更高主版本**。DeepSeek Harness 需要兼容版本。
- 项目使用 `package-lock.json` 锁定依赖。第一次安装或重新创建 `node_modules` 时运行 `npm.cmd ci`（Windows PowerShell 5.1 请使用 `npm.cmd`，避免执行策略拦截 `npm.ps1`）。
- Windows 开发启动器会从用户 PATH 和当前进程 PATH 里选择兼容 Node；以启动日志的 `Using compatible Node.js ...` 为准。

## 启动开发版

```powershell
Set-Location E:\workspace\MicroLink
npm.cmd ci
npm.cmd run dev
```

依赖已安装时可略过 `npm.cmd ci`。Windows 开发启动集中在 `scripts/win/dev.mjs`：先显示权限确认，再请求 Windows UAC；确认后以管理员权限运行开发版。为避免 Electron 与打包在依赖中的 Harness 可执行文件被 Windows 降回 Low Integrity，脚本会临时提高项目 `node_modules` 中低/中完整性级别的 `.exe`，并在退出时恢复原级别。工作区文件夹权限不会被改动。由这些程序启动的 Agent 可以写入该账户原本有权限修改的文件；外部工具仍可能受自身的 Windows 完整性级别限制。开发态由 electron-vite 加载源码，不需要先构建。启动日志应依次出现兼容 Node 版本（如果找到）、`MicroLink Electron main ready.`、`MicroLink Agent services ready.` 和 `MicroLink window created.`。

若希望把开发数据放在其他目录，可在启动前设置 `MICROLINK_DEV_USER_DATA` 环境变量。请确保该路径只供开发使用，并避免将其中数据提交到版本控制。

### 开发版权限

`npm.cmd run dev` 每次都会先显示 MicroLink 权限确认框，点击「是」后再显示 Windows UAC。拒绝任一确认都不会启动开发版。开发应用以管理员身份运行，可能修改此账户可访问的文件，并非仅限当前工作区；只在你信任当前打开的工作区和 Harness 配置时继续。正常退出开发服务器或关闭提升后的控制台时会恢复可执行文件标签，脚本内的隐藏恢复器负责处理控制台意外关闭。如果系统在开发进程运行期间重启，下次启动开发版时会先恢复上次保存的标签状态。开发时请在提升后的控制台按 `Ctrl+C` 停止服务。

## 首次配置

1. 左下角个人资料中设置名字和头像；名字会进入发给 Agent 的提示词。可在个人资料里切换简体中文、日语或英语。
2. 创建工作空间并关联一个或多个本地文件夹。第一个文件夹是 Agent 会话工作目录，其余文件夹也会加入允许访问范围。
3. 在 Agent 配置中管理 Harness 下的成员实例：模型、推理档位、提示词、头像和 Tools、MCP、Skills、Plugins。Harness 默认自动发现本机安装；Codex 首次连接前，在「连接配置」中安装 ACP 桥接器并完成连通测试。需要时可切换为手动启动命令。
4. Codex 首次使用时，在 Harness 的「连接配置」里点「登录 Codex」：右侧检查器会切到「浏览器」标签页，标签栏显示一次性代码并加载 `auth.openai.com`，在页面里输入代码完成授权；回到应用刷新模型列表即可。每次点击都会重新发起登录，已登录时也不会静默跳过。登录状态属于该 Harness 的 Codex 主目录，名下所有 Agent 共用，不需要为每个 Agent 分别登录。开发版 Codex Home 位于 `.dev-microlink-data/codex-home/`。
5. DeepSeek Harness 使用其 `acp` profile。DeepSeek 登录由 dsh 自己的网页完成：在 Harness 的「连接配置」点「登录 DeepSeek」，登录状态写入该 Harness 的 `dsh-home/`，与桌面版的 `~/.dsh` 相互独立。
6. 在工作空间成员列表里选择该会话要参与的 Agent。Agent 在首次收到消息时按需启动。

## Harness 连接配置与连通测试

MicroLink 不自带 Harness，只负责启动用户已经安装好的 Harness。默认自动发现 Codex 与 DeepSeek Desktop；Codex ACP 桥接器由 MicroLink 按需从官方 registry 下载、校验并放入用户数据目录，不需要全局 Node.js 或 npm。用户也可以通过手动配置覆盖自动发现。

- 连接设置会自动检查 Harness 安装和账号目录。Codex 显示「ACP 桥接器未安装」时，点「安装 ACP 桥接器」从官方 registry 下载固定版本；无网络时可从官方 npm registry 下载对应 `.tgz` 后选择离线安装。DeepSeek 使用桌面应用自带的 `dsh --profile acp`。可在高级手动模式覆盖启动命令、参数、工作目录与环境变量。
- 测试会真实启动一次服务并完成 ACP 握手（`initialize` + `session/new`），但不会发送消息、不会写入文件，也不消耗模型额度。成功时显示服务名与版本、协议、实际使用的可执行文件、模型与推理档位、能力清单和耗时；失败时显示原因、下一步和服务自己的错误输出。
- 失败类型：PATH 中找不到命令、没有执行权限、进程启动后退出、协议版本不是 ACP v1、握手报错、能连接但无法创建会话、20 秒内未完成。按提示修改命令、路径或用该服务自己的方式登录后重测。
- 结果会随 Harness 保存为「已验证 / 验证失败 + 时间」。它只是上次测试的快照，服务被卸载或账户失效后不会自动变化。修改命令、参数、工作目录、环境变量或能力类型后，旧结果自动作废，需要重新测试。
- Codex 的登录同样在「连接配置」中：点「登录 Codex」每次都会新建一次设备码登录，右侧检查器会切到「浏览器」标签页，标签栏显示一次性代码并加载 `auth.openai.com`；在页面里输入代码完成授权。不会因为已经登录而静默跳过。登录状态保存在该 Harness 的 Codex 主目录，名下所有 Agent 共用。
- DeepSeek 登录也在这里：点「登录 DeepSeek」后，MicroLink 会临时用同一个 Harness 启动 dsh 的 `web` profile（只监听 `127.0.0.1`），右侧检查器切到「浏览器」标签页并加载该 Harness 自己的登录页。登录完成后凭据写入该 Harness 的 `dsh-home/.credentials.yaml`，名下所有 Agent 共用；关闭该标签页会停止临时服务，10 分钟后也会自动关闭。ACP profile 本身没有登录方式（`authenticate` 直接返回成功），所以登录必须经过 dsh 的网页，而不是 ACP。
- 平时可在「智能体配置」里点某个 Harness 的齿轮，或点「添加 Harness」打开全局的 Harness 设置：测试连接、编辑、删除（仍有 Agent 使用时会被拒绝）和新增自定义 ACP 服务。新增 Harness 保存后再为它添加 Agent。
- 「测试连接」使用与正式会话相同的环境，包括 `CODEX_HOME`、`DSH_HOME` 和 `DSH_PERMISSION_MODE`；草稿配置按新 Agent 的默认值构造。因此测试通过与正式启动的可信度一致。

## 快捷命令

在输入框输入 `/` 可查看命令；建议点击列表项或命令信息面板中的操作：

- `/harness`：列出当前 Harness。
- `/agents`：按 Harness 查看 Agent，并进入实例配置。
- `/mcp`：查看本机 MCP 工具（`list_agents`、`send_message`、`ask_user_question`）与服务状态，必要时手动启动。

输入 `@` 后可通过头像和名字选择 Agent；发送后仅向本条会话的参与者调度。

## 手动验收清单

1. 新建工作空间并关联文件夹，创建会话；关闭再启动后确认工作空间和会话仍在。
2. 打开 Agent 配置，修改模型或推理档位并保存；确认对应 Harness 的模型列表和档位状态加载正常。
3. 用 Codex 登录，确认右侧「浏览器」标签页打开 `auth.openai.com`、显示一次性代码，并能完成授权。
4. 给单个 Agent 发普通文本，检查回复和 Harness 品牌标识。
5. 在工作空间里更改参与者，再发消息；确认未选中的成员不参与新会话。
6. 输入 `/harness`、`/agents`、`/mcp`，确认信息面板和可用操作都能响应。
7. 向参与者发送图片和普通文件；确认聊天区能预览或显示文件名，后续 Agent 能通过提供的本地路径读取。请求 Codex 生成图片并复制原图，确认主进程生成的缩略图可见、粘贴正常；大图 Base64 不进入 renderer，附件以有序小块经 IPC 上传，renderer 异常退出时应用会尝试自动恢复。
8. 让一个 Agent 使用 `list_agents` 和 `send_message` 联系另一个参与者；确认协作消息出现在共享会话中，消息正文不会被重复插入。
9. 展开工具记录，确认显示具体工具名和输入/输出；确认超长文本与 Base64 输出有截断。
10. 使用 `Ctrl` + `+`、`Ctrl` + `-` 缩放，并用 `Ctrl` + `0` 恢复默认缩放。
11. 打开 `/harness` 和各 Harness 设置，确认用量面板可手动刷新、每 30 秒自动更新，并在窗口重新获得焦点时刷新。Codex ChatGPT 登录显示 5 小时/7 天窗口；DeepSeek 查询需要单独输入 API Key。
12. 发起一次工具调用，等待 Agent 完成或停止；确认工具记录从运行状态变为完成或失败，不会继续空转。
13. 在 Harness 设置里把启动命令改成不存在的名字并测试连接，确认显示「在 PATH 中未找到」和下一步；改回正确命令再测试，确认显示服务名、版本、模型、能力和「已验证」。重启应用后验证时间仍在；只改名称不会作废旧结果，改动启动命令、参数或环境变量后会回到「未验证」。

## 持久化位置与重置

开发版默认数据位于项目根目录 `.dev-microlink-data/`，打包版位于系统用户数据目录下 `MicroLink/`。应用主状态（工作空间、会话、消息、用户资料、语言、Harness/Agent 设置）保存在 `microlink.sqlite3`。`codex-home/`、`dsh-home/`、认证资料、运行时缓存等不适合放入关系表的数据继续保存在同一 user data 目录内。工作区附件存放在工作区 `.microlink/attachments/`。

`dsh-home/` 是 MicroLink 自己的 DeepSeek Harness 数据目录，通过 `DSH_HOME` 与桌面版的 `%USERPROFILE%\.dsh` 分开，因此两边的 profile、会话和缓存互不影响。首次启动时，`~/.dsh/.credentials.yaml` 会被复制一次到 `dsh-home/`；之后由 MicroLink 的 dsh 自己维护。如果 DeepSeek 账户刷新会轮换令牌，桌面版与 MicroLink 可能需要各自重新登录——重新登录请使用其中一个客户端完成，再把新的 `.credentials.yaml` 复制到 `dsh-home/`。

要将开发版恢复为首次启动状态：

1. 关闭 MicroLink，并等待 `npm.cmd run dev` 退出。
2. 备份后删除 `.dev-microlink-data/`。
3. 再次运行 `npm.cmd run dev`。工作区、会话和应用配置会重新初始化，隔离的 Codex Home 需要重新登录；`dsh-home/` 会被重建，DeepSeek Harness 凭据会从 `~/.dsh` 重新复制一次。

不要删除 `%USERPROFILE%\.codex`、DeepSeek Harness 用户配置、工作区文件夹或源代码来重置开发版。附件不会因清理 MicroLink 数据目录而自动删除。

应用会从旧开发目录 `.dev-user-data/` 复制数据到 `.dev-microlink-data/`。打包版从旧用户数据目录复制到新的 `MicroLink/`；旧 `tongpin.sqlite3` 会在目标库尚不存在时复制为 `microlink.sqlite3`。迁移是复制而非覆盖，先确认新版本数据完整，再决定是否清理旧目录。

## 常见问题

- **DeepSeek 提示 Node 不兼容**：确认兼容 Node 在用户 PATH 中，重新打开终端，检查启动日志中的实际版本。
- **窗口没有出现或开发启动失败**：从 PowerShell 运行 `npm.cmd run dev` 并检查首个错误。Renderer 加载错误、服务启动错误会写到终端。
- **Codex 登录页空白或停留在安全验证页**：确认右侧「浏览器」标签页已打开且网络可达 `auth.openai.com`；该标签页使用独立的登录会话，可在页面里刷新。若页面被安全策略拦截，请稍后再试。
- **模型列表为空**：确认相应 Harness 可启动、账户状态有效，然后在该 Harness 的模型设置中刷新列表。手动填写模型 ID 仅适用于服务端接受该 ID 的情况。
- **Agent 能力清单为空或只读**：清单来自 Harness 当前运行配置和可读取目录；不支持逐项隔离的能力会保持只读，MicroLink 不会为服务端不存在的控制接口伪造开关。
- **用量不可用**：Codex 5 小时/7 天窗口需要 ChatGPT 账户登录，API Key 登录没有这类 ChatGPT 订阅窗口。DeepSeek 用量面板查询的是 DeepSeek API 账户余额，需要单独保存 API Key；它不读取 Harness 的浏览器登录凭据。
- **图片预览不显示**：预览通过临时令牌和本地流式读取提供，不会把完整图片 Base64 放入 IPC。确认 Codex 生成图片位于隔离 Home 的 `generated_images/` 中，且图片小于 20 MB。
- **内嵌浏览器下载失败，或总是存到「文档/MicroLink Downloads」**：下载由主进程用 webview 的会话重新请求后写盘，优先写系统「下载」文件夹。若系统拒绝写入，界面会退回可写目录并在下载气泡里说明原因；请确认当前账户对目标目录有写入权限。
- **聊天记录或工作区似乎恢复**：检查当前运行实例的数据目录。开发和打包版数据相互独立；若从旧目录迁移，新旧目录都保留，清理旧目录前先确认当前数据库。

## 构建

```powershell
npm.cmd run typecheck
npm.cmd run build
npm.cmd start
```

`npm.cmd run build` 会先执行 TypeScript 静态检查，再生成 `dist/`。`npm.cmd start` 预览已构建的应用资源。Windows x64 安装包从干净依赖开始时执行 `npm.cmd ci`、`npm.cmd run package:win`。共享打包流水线会运行类型检查与架构回归测试、验证 Codex ACP 运行依赖、使用锁定的 electron-builder 构建、检查当前产物中的所有关键资源，并在隔离用户数据目录下启动应用直到 renderer 就绪。无已安装 MicroLink 的机器还会静默安装并卸载刚生成的 NSIS 包；已有安装的本机不会更改自己的卸载注册项。产物、SHA-256、构建信息放在 `release/win/`，完整执行日志在 `release/logs/`。打包失败时命令返回非零状态，日志保留供定位。macOS/Linux 需在原生系统分别执行 `npm run package:mac`、`npm run package:linux`，原生 CI 同样会解包、启动和验收。细节见[发布准备清单](RELEASE_CHECKLIST.md)与[平台兼容说明](PLATFORM-COMPATIBILITY.md)。

移除随包 Harness CLI、进一步缩小安装包的步骤和前置条件见[Harness 外部化与安装包瘦身](HARNESS-ROLLOUT.md)。
