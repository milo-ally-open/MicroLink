# Harness 外部化与安装包瘦身（阶段 C）

本文件记录「MicroLink 不内置 Harness」的最后一步：移除随包分发的 Harness CLI 和随包运行时，并重新测量安装包。阶段 A（连通测试内核）与阶段 B（显式配置界面）已完成；Codex 登录也已移到 Harness 连接配置。阶段 C **尚未执行**，因为它会改变用户现有安装的可用性，需要先满足下面的前置条件。

## 当前体积

在开发机上实测（`node_modules`，2026-11）：

| 内容 | 体积 | 说明 |
| --- | --- | --- |
| `@agentclientprotocol/codex-acp` | 517.6 MB | 其中 515.4 MB 是它自带的嵌套 `@openai/codex` 平台二进制 |
| `build/app-runtime` | 89.7 MB | 随包 Node 运行时，供 `node` 配置和 `.cmd` 启动器使用 |
| `@deepseek-ai/dsh` | 6.4 MB | JS 入口，另有若干原生依赖 |
| 顶层 `@openai/codex` | 8.9 KB | 仅 `bin/codex.js` 启动器 |

安装包的主要体积来自 Codex 适配器自带的平台二进制，而不是 DeepSeek Harness。

## 先要解决的三个依赖

### 1. Codex 用量面板

`src/main/services/usage/codex/CodexUsageAdapter.ts` 把 `adapterRoot/node_modules/@openai/codex/bin/codex.js` 写死为用量查询入口。移除 `@openai/codex` 之前，需要改成按 `CODEX_PATH`、`PATH`、WindowsApps 顺序解析用户自己的 `codex`，找不到时让用量面板显示「未找到 Codex」而不是启动失败。

### 2. DeepSeek 的模型与能力补丁

`src/main/services/acp/dsh/dsh-acp.patch.yml` 与 `src/main/services/acp/dsh/dsh-agent-capability-policy.mjs` 不是 dsh 本体，而是 MicroLink 对 dsh profile 的启动注入：

- `--patch` 用于按 Agent 设置 `model`、推理档位，以及用 `sandbox-policy.additionalWritableRoots` 表达逐目录可写；
- `MICROLINK_AGENT_CAPABILITY_POLICY` 用于按 Agent 裁剪工具与 MCP。

`AcpManager.effectiveArgs()` 只在补丁文件存在时才追加 `--patch`。因此删除这两个文件不会报错，但会**静默失去**按 Agent 选择模型/推理档位和逐目录可写的能力。可选方案：

1. 保留这两个文件，把它们当作 MicroLink 的集成配置（当前行为），接受它们与 dsh 版本耦合；
2. 为外部 dsh 生成同样的补丁，但需要按 dsh 版本校验 schema，版本不匹配时明确报错；
3. 放弃按 Agent 的 dsh 模型/推理/能力控制，改为只使用 dsh 自己的 profile 配置。

方案 1 最稳，方案 3 最彻底但会移除现有功能。需要产品决策。

### 3. 随包 Node 运行时

`build/app-runtime` 会加入 PATH，使 npm 安装的 `.cmd` 启动器和 `node <script>` 配置在没有系统 Node 时也能工作。移除它意味着：

- 用户必须自己安装兼容版本 Node（npm 安装 Harness 本来也需要）；
- 旧版迁移下来的 `node + 绝对路径` 配置需要用户改成 `.cmd` 或系统 Node；
- 需要更新 `scripts/win/package.mjs` 与 `electron-builder.config.mjs` 的 `extraResources`。

## 前置条件

1. 在一台干净 Windows 用户环境（或本机新用户）里，先按官方方式安装外部 Harness：
   - `npm i -g @agentclientprotocol/codex-acp@2.10.0`（Codex 侧由项目维护者负责）；
   - `npm i -g @deepseek-ai/dsh@0.2.3-alpha.2`（或更新版本）。
2. 确认外部安装的 dsh 仍包含 `web` profile：Harness 级「登录 DeepSeek」会临时启动它完成浏览器登录；没有该 profile 时登录入口会报错，但 ACP 会话不受影响。
3. 用当前构建完成一次「无 Harness → 引导页 → 填写命令 → 测试通过 → 发消息成功」的验收，确认外部安装路径可用。
4. 确认 dsh 补丁在上面的外部安装上仍能合并；不能合并时先决定第 2 节的处理方案。

## 执行清单

- [ ] 用量面板改为解析外部 Codex（第 1 节）。
- [ ] 决定 dsh 补丁去留（第 2 节），并同步 `electron-builder.config.mjs` 的 `extraResources` 与 `AcpManager` 的路径。
- [ ] 决定是否移除随包 Node（第 3 节），同步 `scripts/win/package.mjs`、`asarUnpack`/`extraResources` 与错误文案。
- [ ] 从 `package.json` 删除 `@agentclientprotocol/codex-acp`、`@deepseek-ai/dsh`、`@openai/codex`，重新生成锁文件。
- [ ] `npm ci` 后运行 `npm run typecheck`、`npm run build`，并完成干净 Windows 用户环境的安装验收。
- [ ] `npm run package:win`，记录安装包体积与 SHA-256，与当前版本对比。
- [ ] 在干净用户环境完成安装、首次启动、配置、测试连接、发消息、卸载验收。
- [ ] 更新 `RUNBOOK.md`（外部依赖、Node 要求）与 `RELEASE_CHECKLIST.md`。

## 回滚

阶段 C 只改依赖清单、打包配置和用量解析，不涉及用户数据。回滚时恢复 `package.json`、锁文件与 `electron-builder.config.mjs`，重新 `npm ci` 并打包即可；已保存的 Harness 配置即使指向旧的内置路径，也只会显示「入口脚本不存在」，不会被删除。
