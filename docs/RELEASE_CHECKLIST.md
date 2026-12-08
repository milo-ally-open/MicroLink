# GitHub 与 1.0 发布准备清单

本清单记录 MicroLink 的仓库发布和正式版本验收事项。它不是版本发布授权；发布安装包或创建正式版本标签仍应由项目维护者决定。

## 推送前

- [ ] 选择仓库可见性、组织/个人归属和默认分支名称。
- [x] 项目源代码采用 Apache License 2.0；根目录 `LICENSE`、`package.json` 与 README 许可声明保持一致。
- [ ] 检查提交文件中没有 API key、OAuth token、真实会话、用户数据库、附件、绝对路径或测试浏览器配置。
- [ ] 确认 `.gitignore` 生效；本地应用数据、构建输出、临时文件和本机工具配置不应出现在待提交列表。
- [x] README 提供简体中文、日语和英语入口，并展示项目 Logo、平台与 Apache-2.0 标记；运行手册与架构说明持续按实现更新。
- [ ] 确认所有应用图标、Logo 和字体/图片等资源具备再分发许可，并在需要处保留来源说明。
- [ ] 审查 npm 依赖的许可证、供应链和已知漏洞；记录批准发布的依赖锁定版本。

## 1.0 候选验收

- [ ] 选定正式语义化版本号；当前 `package.json` / `package-lock.json` 仍是 `0.3.0`，更新时保持两者一致。
- [ ] 在目标环境执行 `npm ci`、`npm run typecheck`、`npm run build`。
- [ ] 按[从零启动与验收](RUNBOOK.md)完成 OAuth、Codex、DeepSeek Harness、会话持久化、附件、Agent 定向协作与三语界面手动验收。
- [ ] 重点验收 Codex 图片生成预览、原图复制、20 MB 分块附件上传，以及 Agent 停止后的工具终态；确认大图片不会导致 renderer 白屏。
- [ ] 验收 /harness 与 Harness 设置中的用量刷新、ChatGPT 5 小时/7 天窗口和独立 DeepSeek API 余额密钥；确认凭据未进入 renderer 存储或日志。
- [ ] 在 Windows x64 干净用户环境安装最终安装包，确认启动、升级覆盖安装、卸载和保留用户数据行为符合预期。
- [ ] 检查 Windows 安装目录包含锁定版本的 `codex-acp-runtime/node_modules`，不依赖系统 Node.js；安装后分别验证 Codex 与 DeepSeek ACP 握手。
- [ ] 分别在原生 macOS 和 Linux 主机运行对应打包脚本；验证 macOS DMG、Linux AppImage/DEB、系统文件选择器、外部 Harness 命令发现及安全凭据存储。
- [ ] 记录安装包 SHA-256、版本号、构建 Node/Electron 版本，并保存发布说明。
- [ ] 检查首次安装、数据库迁移和旧数据复制路径；验证失败时不会覆盖已有用户数据库。

## GitHub 发布

- [ ] 在本地创建提交并复核提交内容，再推送到已配置的 GitHub remote。
- [ ] 发布源代码 tag 与版本号一致；公开发行说明和已知限制。
- [ ] Windows 单文件打包脚本 `scripts/win/package.mjs` 固定开发 Node.js 版本、官方分发包 SHA-256、锁文件和 electron-builder 版本；MicroLink 的 ACP 工作进程运行在 Electron 内置 Node 上。安装产物写入 `release/win/`。如果更新其中任意一项，同步更新校验值和发布说明。
- [ ] macOS/Linux 打包脚本需要在目标系统原生构建；Mac 签名/公证和 Linux 目标依赖按发布渠道配置，不以 Windows 交叉打包结果代替目标机验收。
- [ ] `.github/workflows/package.yml` 在原生 Windows、macOS Intel/Apple Silicon、Linux x64/ARM64 runner 上执行完整构建与安装/启动 smoke；确认所有矩阵 job 通过并保存验证后的安装器、SHA-256 与日志。
- [ ] 检查 CI 的 macOS 签名/公证状态；没有配置 Apple 证书时仅作为未签名测试包分发，并在发布说明中如实注明。
