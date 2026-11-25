# MicroLink

MicroLink 是一款本机运行的 Electron 桌面应用，用工作空间组织项目和会话，并由用户配置的 Agent 协作处理任务。MicroLink 作为通用 ACP 客户端连接外部 Harness：内置 Codex 与 DeepSeek Harness 两条配置，但对应的 ACP 服务需单独安装。界面提供简体中文、日语和英语。

当前代码库的 npm 版本仍为 `0.3.0`。产品功能已进入 1.0 收口阶段；正式发布前应按 [发布准备清单](docs/RELEASE_CHECKLIST.md) 决定版本号、许可证和发布产物。

## 开始使用

要求 Windows、macOS 或 Linux 开发环境，以及 Node.js **24.22.3+、26.13.1+ 或更高主版本**。以 `node` 启动的 Harness 需要兼容的 Node.js；直接以可执行文件启动的 Harness 使用它自带的运行时。Windows 开发启动器会优先从用户 PATH 选择兼容版本。

```sh
npm ci
npm run dev
```

Harness 的启动命令来自应用内配置：`node` 会解析到兼容的 Node 运行时，其他命令按绝对路径或 PATH 查找；Windows 的 `.cmd`/`.bat` 启动器通过 `cmd.exe` 执行。命令找不到时，Agent 状态会给出具体原因。配置模型、设置迁移和启动解析可用 `npm run check:harness` 验证。

更多首次配置、数据目录和故障排查说明见[从零启动与验收](docs/RUNBOOK.md)。

## 主要功能

- 用工作空间关联本地文件夹；每个工作空间可管理多条会话。
- 在每个 Harness 下创建多个 Agent，为 Agent 配置模型、推理档位、提示词、头像以及 Tools、MCP、Skills、Plugins。
- 选择工作空间成员参与会话，并在聊天中通过 `@` 指定 Agent。
- 通过本机通信服务让参与者定向互发协作消息。
- 将图片和文件作为工作区附件保存；聊天中显示预览或文件名，并向 Agent 提供本地路径。
- 查看可读取的 Harness 扩展清单；Harness 不支持逐项控制的功能会明确标为只读或不可隔离。
- 在 /harness 和 Harness 设置中查看实时账户用量；Codex 显示 5 小时与 7 天窗口，DeepSeek 显示 API 余额。
- SQLite 持久化工作空间、会话、消息、用户资料、界面语言和 Agent 配置。

## 常用命令

```sh
npm run dev        # 启动开发版
npm run typecheck  # TypeScript 静态检查
npm run build      # 类型检查并构建应用资源
npm start          # 预览已构建资源
```

Windows x64 安装包：

```powershell
npm run package:win
```

脚本会从已安装的 Codex Primary Runtime 中查找兼容 Node.js，用它生成随安装包分发的运行时；未安装该 Runtime 的构建机暂时不能直接使用此打包脚本。产物写入 `release/`。macOS 和 Linux 尚无对应打包脚本。

## 数据与隐私边界

- 开发数据默认放在项目根目录 `.dev-microlink-data/`；可用 `MICROLINK_DEV_USER_DATA` 指定其他目录。
- 打包版应用数据放在系统用户数据目录下的 `MicroLink/`。主要应用状态保存在 `microlink.sqlite3`。
- Codex 的隔离 Home、登录资料和运行时缓存保存在应用数据目录；DeepSeek Harness 的运行数据也隔离在同级 `dsh-home/`，账户凭据首次启动从 `~/.dsh` 复制一次，之后由 dsh 自己维护。
- 用量不会存入数据库或保留历史。Codex 用量读取 Codex App Server 的账户限额；DeepSeek 余额使用用户单独提供的 DeepSeek API Key 查询官方余额接口，并通过系统安全存储加密。它不复用 DeepSeek Harness 浏览器登录。
- 消息附件放在关联工作区的 `.microlink/attachments/`，不随应用数据库备份或重置自动删除。
- 旧开发目录和旧版数据库会按运行手册中的迁移流程复制保留。迁移确认无误前不要手动删除旧数据。

本地数据、认证状态、缓存、构建产物和用户附件都不应提交到代码仓库。根目录 `.gitignore` 已排除这些路径。

## 项目结构

```text
src/
  main/       Electron 主进程、SQLite、Harness 与 Agent 生命周期
  preload/    暴露给界面的窄权限 API
  renderer/   React 界面、组件、国际化和样式
  shared/     主进程与界面共用的数据类型及能力定义
docs/         使用、架构和发布准备文档
scripts/      开发启动和 Windows 打包脚本
```

更多进程边界、数据流和能力配置规则见[架构说明](docs/ARCHITECTURE.md)。

## 贡献与安全

请不要在 Issue、截图或提交中包含访问令牌、登录资料、真实对话、工作区附件或本机绝对路径。报告安全问题时，请勿公开可利用的凭据或个人数据。公共仓库发布前还需选择并添加项目许可证；目前仓库未声明许可证。
