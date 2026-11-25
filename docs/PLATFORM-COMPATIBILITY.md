# 平台兼容说明

MicroLink 的主进程和 renderer 使用 Electron、Node.js 与标准路径 API 实现。操作系统差异集中在外部命令启动、进程树结束、用户 PATH、系统文件选择器和安装包目标，不应扩散到业务服务或界面组件。

## 开发与依赖

| 平台 | 开发启动 | 权限行为 | 打包命令 |
| --- | --- | --- | --- |
| Windows x64 | `npm run dev` | 显示应用确认和系统 UAC；仅 Windows 使用临时完整性级别处理 | `npm run package:win` |
| macOS | `npm run dev` | 以当前用户权限运行，不请求 sudo | `npm run package:mac` |
| Linux | `npm run dev` | 以当前用户权限运行，不请求 sudo | `npm run package:linux` |
| WSL | `npm run dev`（需 WSLg/图形桌面） | 按 Linux 运行；需要 Linux 版依赖 | `npm run package:linux`（需 Linux 构建环境） |

首次安装依赖：

```sh
npm ci
```

Windows PowerShell 5.1 若执行策略阻止 `npm.ps1`，将 `npm` 换为 `npm.cmd`。每个系统都要用本系统的 Node.js 重新执行 `npm ci`；Windows、WSL、macOS、Linux 不能共用 `node_modules`，因为 Electron 依赖可能含平台和架构相关的二进制文件。Node.js 需为 **24.22.3+、26.13.1+ 或更高主版本**。

## Harness 命令与运行时

- Harness 可配置绝对路径或命令名。命令名按当前系统 PATH 查找；macOS/Linux 的界面启动会额外检查 Homebrew、nvm、fnm、Volta、asdf、mise、pnpm 和常用系统目录。
- Windows `.cmd`/`.bat` 通过 `cmd.exe` 启动；macOS/Linux 直接启动可执行文件，并用独立进程组结束 ACP、登录、探测和用量子进程，避免遗留子进程。
- `node` 命令使用满足版本要求的 Node.js。优先使用 `MICROLINK_NODE_RUNTIME`、应用随包的 `node-runtime/bin`，再搜索当前 PATH、常见版本管理器路径；Windows 额外查询 Microsoft Store 安装的 Codex 运行时。
- 如果用户用 shell 初始化脚本安装了自定义 Harness，但 GUI 没有继承其路径，可在 Harness 配置里填写可执行文件完整路径。

## 系统集成

- 下载面板通过 Electron `shell.showItemInFolder` 请求系统文件管理器显示文件，适用于 Windows Explorer、macOS Finder 和 Linux 文件管理器。[Electron shell API](https://www.electronjs.org/docs/latest/api/shell/)
- 工作区、应用数据、临时目录和下载目录通过 Electron `app.getPath` 获取；业务代码不拼接其他系统的用户目录。
- 系统凭据存储依赖各平台的安全存储提供程序。Linux 桌面没有可用密钥环时，界面会显示凭据存储不可用状态。

## 安装包

- `scripts/win/package.mjs` 构建 Windows x64 NSIS 安装包，并下载、校验和随包准备固定 Node.js 运行时；输出到 `release/win/`。
- `scripts/mac/package.mjs` 在 macOS 主机构建 DMG；`scripts/linux/package.mjs` 在 Linux 主机构建 AppImage 和 DEB。两者复用锁定的 `package-lock.json` 与 electron-builder，输出到 `release/mac/` 和 `release/linux/`。平台目标格式由 [electron-builder 官方目标配置](https://www.electron.build/docs/targets/)提供。
- macOS/Linux 安装包不会默认捆绑 Node.js。运行以 `node` 启动的 Harness（以及 Codex 相关 Node 服务）需要安装兼容的系统 Node；也可在打包前准备与目标系统和架构匹配、且有可执行权限的 `build/app-runtime/bin/node`，构建配置会将它带入应用资源。
- macOS 安装包是否签名、公证取决于构建机配置的 Apple 证书和公证凭据。Linux 包需要在目标发行版或兼容环境中完成安装验收。Windows 构建无法替代 macOS/Linux 原生构建。

## 当前验收边界

仓库代码已覆盖三种桌面系统的启动路径、命令查找、文件管理器调用和安装包目标配置；平台构建入口已经具备。当前执行环境是 Windows，因此 macOS DMG、Linux AppImage/DEB、对应系统的安全凭据服务和文件管理器行为仍须在原生机器实际安装验收，不能仅凭 Windows 上的静态检查宣称已验证。
