# GitHub 与 1.0 发布准备清单

本清单记录把 MicroLink 推送到 GitHub、建立 1.0 发布版之前要完成的工作。它不是发布授权；创建远程仓库、发布源代码或上传安装包需要由项目维护者执行。

## 推送前

- [ ] 选择仓库可见性、组织/个人归属和默认分支名称。
- [ ] 决定并添加项目许可证。当前代码库没有 `LICENSE`；在许可证确定前不要把仓库标注为允许复用。
- [ ] 检查提交文件中没有 API key、OAuth token、真实会话、用户数据库、附件、绝对路径或测试浏览器配置。
- [ ] 确认 `.gitignore` 生效；本地应用数据、构建输出、临时文件和本机工具配置不应出现在待提交列表。
- [ ] 检查 README、运行手册和架构说明与实际界面、命令和数据路径一致。
- [ ] 确认应用图标、Logo 和字体/图片等资源具备再分发许可，并在需要处保留来源说明。
- [ ] 审查 npm 依赖的许可证、供应链和已知漏洞；记录批准发布的依赖锁定版本。

## 1.0 候选验收

- [ ] 选定正式语义化版本号；当前 `package.json` / `package-lock.json` 仍是 `0.3.0`，更新时保持两者一致。
- [ ] 在目标环境执行 `npm ci`、`npm run typecheck`、`npm run build`。
- [ ] 按[从零启动与验收](RUNBOOK.md)完成 OAuth、Codex、DeepSeek Harness、会话持久化、附件、Agent 定向协作与三语界面手动验收。
- [ ] 重点验收 Codex 图片生成预览、原图复制、20 MB 分块附件上传，以及 Agent 停止后的工具终态；确认大图片不会导致 renderer 白屏。
- [ ] 验收 /harness 与 Harness 设置中的用量刷新、ChatGPT 5 小时/7 天窗口和独立 DeepSeek API 余额密钥；确认凭据未进入 renderer 存储或日志。
- [ ] 在 Windows x64 干净用户环境安装最终安装包，确认启动、升级覆盖安装、卸载和保留用户数据行为符合预期。
- [ ] 分别在原生 macOS 和 Linux 主机运行对应打包脚本；验证 macOS DMG、Linux AppImage/DEB、系统文件选择器、外部 Harness 命令发现及安全凭据存储。
- [ ] 记录安装包 SHA-256、版本号、构建 Node/Electron 版本，并保存发布说明。
- [ ] 检查首次安装、数据库迁移和旧数据复制路径；验证失败时不会覆盖已有用户数据库。

## GitHub 发布

- [ ] 在本地创建提交并复核提交内容，再由维护者配置 GitHub remote 和推送。
- [ ] 发布源代码 tag 与版本号一致；公开发行说明和已知限制。
- [ ] Windows 单文件打包脚本 `scripts/win/package.mjs` 固定 Node.js 24.22.3、官方分发包 SHA-256、锁文件和 electron-builder 版本；安装产物写入 `release/win/`。如果更新其中任意一项，同步更新校验值和发布说明。
- [ ] macOS/Linux 打包脚本需要在目标系统原生构建；Mac 签名/公证和 Linux 目标依赖按发布渠道配置，不以 Windows 交叉打包结果代替目标机验收。
- [ ] 当前没有配置 GitHub Actions 工作流；若需要持续构建，单独增加 CI 并固定 Node、Electron Builder 和依赖版本。
