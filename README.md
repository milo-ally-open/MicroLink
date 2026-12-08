# MicroLink

<p align="center"><img src="src/renderer/src/assets/app-icon-rounded.png" alt="MicroLink logo" width="112"></p>
<p align="center"><strong>一个桌面工作台，连接你选择的 ACP Harness 与 Agent。</strong></p>
<p align="center"><a href="README.md">简体中文</a> · <a href="README.ja.md">日本語</a> · <a href="README.en.md">English</a></p>
<p align="center"><a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache--2.0-blue.svg" alt="Apache License 2.0"></a> <img src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-informational" alt="Windows, macOS, Linux"></p>

MicroLink 是一款本机运行的 Electron 桌面应用，用工作空间组织项目和会话，并由用户配置的 Agent 协作处理任务。MicroLink 作为通用 ACP 客户端连接外部 Harness：内置 Codex 与 DeepSeek Harness 两条配置，但对应的 ACP 服务需单独安装。界面提供简体中文、日语和英语。

当前 npm 版本为 `0.3.0`。代码按 Apache License 2.0 发布；项目名称与标识的商标权不随许可证转让，第三方标识仍按其各自条款使用。正式版本发布前，请按[发布准备清单](docs/RELEASE_CHECKLIST.md)核对版本号、依赖与发布产物。

## 开始使用

支持 Windows、macOS、Linux 开发环境，以及 Node.js **24.22.3+、26.13.1+ 或更高主版本**。以 `node` 启动的 Harness 需要兼容的 Node.js；直接以可执行文件启动的 Harness 使用它自带的运行时。桌面应用会补充搜索常见的系统级路径和 Node 版本管理器路径。

```sh
npm ci
npm run dev
```

Windows PowerShell 5.1 如果拦截 `npm.ps1`，请使用 `npm.cmd ci` 和 `npm.cmd run dev`。在 Windows、macOS、Linux 或 WSL 中都要用对应系统安装依赖；不要让多个系统共用同一个 `node_modules`。

Windows 开发启动由 `scripts/win/dev.mjs` 完成：先显示 MicroLink 权限确认，再显示系统 UAC。确认后，它会临时提升项目 `node_modules` 中可执行文件的完整性级别，使 Electron 和随项目提供的 Harness 进程可以继承提升后的权限；开发进程退出时会恢复原有级别。不会修改工作区文件夹权限。外部工具仍可能受各自的 Windows 完整性级别限制。请只对可信的工作区和 Harness 配置使用开发版。

Harness 的启动命令来自应用内配置：`node` 会解析到兼容的 Node 运行时，其他命令按绝对路径或 PATH 查找；Windows 的 `.cmd`/`.bat` 启动器通过 `cmd.exe` 执行。命令找不到时，Agent 状态会给出具体原因。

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

PowerShell 5.1 可把以上命令中的 `npm` 换成 `npm.cmd`。

Windows x64 安装包：

```powershell
npm.cmd run package:win
```

Windows 打包入口为 `scripts/win/package.mjs`，固定下载并校验 Node.js 24.22.3，再构建安装包；产物写入 `release/win/`。macOS 和 Linux 使用原生构建主机：

```sh
npm run package:mac    # macOS DMG → release/mac/
npm run package:linux  # Linux AppImage 与 DEB → release/linux/
```

macOS/Linux 打包会在本机调用 electron-builder；macOS 签名与公证由构建机上的 Apple 证书和环境变量决定。若没有打包随附的 Node 运行时，应用会从系统 PATH 和常见 Node 版本管理器目录查找兼容的 Node.js。平台差异、先决条件和当前验证边界见[平台兼容说明](docs/PLATFORM-COMPATIBILITY.md)。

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
scripts/      开发启动和各平台打包入口
```

更多进程边界、数据流和能力配置规则见[架构说明](docs/ARCHITECTURE.md)。

## 贡献与安全

请不要在 Issue、截图或提交中包含访问令牌、登录资料、真实对话、工作区附件或本机绝对路径。报告安全问题时，请勿公开可利用的凭据或个人数据。

## 许可证

MicroLink 项目代码依照 [Apache License 2.0](LICENSE) 授权。许可范围、专利授权和再分发条件以仓库中的许可证全文为准。MicroLink 名称与项目 Logo 仅用于识别项目；Apache-2.0 不授予商标使用权。第三方 Harness 标识及依赖按各自许可使用，来源信息见 [`provider-brand-sources.md`](src/renderer/src/assets/provider-brand-sources.md) 与依赖包元数据。
