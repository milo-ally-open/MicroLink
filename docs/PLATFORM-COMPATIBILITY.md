# 平台兼容说明

MicroLink 的主进程和 renderer 使用 Electron、Node.js 与标准路径 API 实现。操作系统差异集中在外部命令启动、进程树结束、用户 PATH、系统文件选择器和安装包目标，不应扩散到业务服务或界面组件。

## 开发与依赖

| 平台 | 开发启动 | 权限行为 | 打包命令 |
| --- | --- | --- | --- |
| Windows x64 | `npm run dev` | 显示应用确认和系统 UAC；仅 Windows 使用临时完整性级别处理 | `npm run package:win` |
| macOS | `npm run dev` | 以当前用户权限运行，不请求 sudo | `npm run package:mac` |
| Linux | `npm run dev` | 以当前用户权限运行，不请求 sudo | `npm run package:linux` |
| WSL | `npm run dev`（需 WSLg/图形桌面） | 按 Linux 运行；需要 Linux 版依赖 | `npm run package:linux`（需 Linux 构建环境） |

开发机首次安装依赖：

```sh
npm ci
```

Windows PowerShell 5.1 若执行策略阻止 `npm.ps1`，将 `npm` 换为 `npm.cmd`。每个开发系统都要用本系统的 Node.js 重新执行 `npm ci`；Windows、WSL、macOS、Linux 不能共用 `node_modules`，因为 Electron 依赖可能含平台和架构相关的二进制文件。开发 Node.js 需为 **24.22.3+、26.13.1+ 或更高主版本**。安装后的 MicroLink 使用其 Electron 内置 Node.js，不要求终端用户另装 Node.js。

## Harness 命令与运行时

- Codex 与 DeepSeek Harness 默认自动发现本机安装；设置会显示检测到的版本、可执行文件、来源和账号目录，并提供重新扫描。用户也可保留手动命令覆盖。命令名按当前系统 PATH 查找；macOS/Linux 的界面启动会额外检查 Homebrew、nvm、fnm、Volta、asdf、mise、pnpm 和常用系统目录。
- Windows `.cmd`/`.bat` 通过 `cmd.exe` 启动；macOS/Linux 直接启动可执行文件，并用独立进程组结束 ACP、登录、探测和用量子进程，避免遗留子进程。
- MicroLink 的固定工作进程优先使用 Electron 自带的 Node.js。只有兼容性回退时才检查 `MICROLINK_NODE_RUNTIME` 与 PATH；终端用户安装 Harness 后无需再装系统 Node.js。
- 如果用户用 shell 初始化脚本安装了自定义 Harness，但 GUI 没有继承其路径，可在 Harness 配置里填写可执行文件完整路径。

## 系统集成

- 下载面板通过 Electron `shell.showItemInFolder` 请求系统文件管理器显示文件，适用于 Windows Explorer、macOS Finder 和 Linux 文件管理器。[Electron shell API](https://www.electronjs.org/docs/latest/api/shell/)
- 工作区、应用数据、临时目录和下载目录通过 Electron `app.getPath` 获取；业务代码不拼接其他系统的用户目录。
- 系统凭据存储依赖各平台的安全存储提供程序。Linux 桌面没有可用密钥环时，界面会显示凭据存储不可用状态。

## 安装包

- 三个平台入口 `scripts/{win,mac,linux}/package.mjs` 都调用共享流水线 `scripts/package/packager.mjs`：执行架构回归套件、构建 renderer/main、准备并校验锁定的 Codex ACP 运行时、调用原生 electron-builder，并要求输出当前这次构建的新产物。
- 每个产物都检查 ASAR、未打包 MCP Host、Codex ACP bridge 与依赖版本/SHA、DeepSeek 资源；运行 Electron 内置 Node 导入检查，并隔离启动应用直至 renderer 加载完成。Windows 干净机器还会静默安装实际 NSIS 安装包、执行同样的启动检查并卸载；如果本机已有 MicroLink 注册项，为保护已有卸载项和快捷方式，本机使用 electron-builder 锁定的 7-Zip 从刚生成的 NSIS 安装器提取 payload，再对该安装器内的实际应用文件执行完整启动检查，不触碰现有安装。
- Windows 输出 `release/win/` NSIS x64，并显式使用 LZMA 5 级压缩（electron-builder 的 NSIS 默认即使设为 `normal` 也会走 9 级）；macOS 原生主机构建当前架构 DMG 到 `release/mac/`；Linux 原生主机构建当前架构 AppImage 与 DEB 到 `release/linux/`。每个通过安装/启动 smoke 的安装包都附带 SHA-256 与构建信息清单，详细日志位于 `release/logs/`。
- electron-builder 被配置为遇到缺失的生产依赖时直接失败，不再警告后继续生成缺包安装器。平台目标格式由 [electron-builder 官方目标配置](https://www.electron.build/docs/targets/)提供。
- macOS/Linux 安装包同样使用对应 Electron 包内的 Node.js 启动 MicroLink 自有工作进程，不要求用户安装系统 Node.js。Harness 可执行文件必须由用户自行安装，且架构需要与当前操作系统匹配。
- macOS 安装包是否签名、公证取决于构建机配置的 Apple 证书和公证凭据。Linux 包需要在目标发行版或兼容环境中完成安装验收。Windows 构建无法替代 macOS/Linux 原生构建。

## 持续集成验收

`.github/workflows/package.yml` 在 Windows x64、macOS Intel/Apple Silicon、Linux x64/ARM64 原生 runner 上分别执行 `npm ci` 和平台打包命令；安装器/包档案会在 runner 上解包或安装，并进行依赖导入与 renderer 启动检查。CI 通过后保存带 SHA-256 和详细构建日志的安装包作为 14 天构建产物。签名和公证仍需要项目维护者提供对应凭据；没有签名的构建不会伪装成已签名发布版。

本地执行某个平台的 `npm run package:<platform>` 时，需要对应的原生系统和架构。当前环境在 Windows 上，因此本机可以完整验证 Windows；macOS 与 Linux 的构建和启动由上述原生 CI runner 验收，不能声称已在 Windows 本机执行。
