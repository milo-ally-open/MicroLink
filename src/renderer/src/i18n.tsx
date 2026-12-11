import { createContext, useCallback, useContext, type ReactNode } from "react";
import type { AppLanguage } from "@shared/contracts/application";

const messages = {
  "zh-CN": {
    confirmActionTitle: "请确认此操作",
    newChat: "新建对话", workspaces: "工作空间", createWorkspace: "新建工作空间", searchConversations: "搜索会话", closeWorkspace: "折叠工作空间", openWorkspace: "展开工作空间", editWorkspace: "编辑工作空间信息", addFolder: "添加本地文件夹", newWorkspaceChat: "在此工作空间新建会话", addFolderStart: "添加本地文件夹以开始使用", noConversations: "还没有会话", noWorkspaces: "创建工作空间来整理本地项目和会话", noSearchResults: "没有找到匹配的会话", configuredAgents: "{count} 个 Agent 已配置", profile: "个人资料", profileHeading: "个人信息", profileSubheading: "这个称呼会放进每次发送给 Agent 的提示词中。", personalAvatar: "个人头像", avatarDescription: "用于聊天记录和个人资料入口展示，最大 1 MB。", removeAvatar: "移除头像", conversation: "对话", unnamedConversation: "新的协作", renameConversation: "重命名对话", saveName: "保存名称", cancel: "取消", toggleLight: "切换亮色主题", toggleDark: "切换暗色主题", hideDetails: "隐藏详情栏", showDetails: "显示详情栏", hideSidebar: "隐藏侧栏", showSidebar: "显示侧栏", language: "界面语言", chinese: "简体中文", japanese: "日本語", english: "English", languageHint: "更改后立即生效。", settings: "设置", close: "关闭", save: "保存", saving: "保存中…", agentSettings: "Agent 服务设置", manageConnections: "管理服务端连接、模型和 Agent 提示词", model: "模型", instructions: "Agent 提示词", refresh: "刷新列表", loading: "读取中…", saveSettings: "保存设置", noAgents: "当前没有可配置的 Agent 服务。", userName: "你的名字", namePrompt: "Agent 应该怎么称呼你", saveProfile: "保存信息", workspaceName: "工作空间名称", description: "简介", send: "发送", stop: "停止", attachment: "附件", dropFilesToAttach: "拖放文件到此处添加附件", mentionAgent: "提及 Agent", selectAgent: "选择 Agent", sendHint: "Enter 发送 · Shift + Enter 换行", composerPlaceholder: "今天想一起做点什么？输入 / 查看命令，输入 @ 提及 Agent…", noMatchingAgent: "没有匹配的 Agent", noMatchingCommand: "没有匹配的命令", quickCommands: "快捷命令", start: "启动", communication: "MCP 工具", harnesses: "Harness 与 Agent", mcpTools: "MCP 工具", startMcp: "手动启动 MCP 服务", refreshStatus: "刷新服务状态", running: "运行中", pending: "待启动", listening: "服务端正在监听", notStarted: "服务端尚未启动", localCommunication: "Agent 通信、定向消息与向用户提问", endpoint: "监听端点", registeredSessions: "已注册会话", currentAgents: "当前对话 Agent", currentChat: "当前对话", closePanel: "关闭信息面板", openSystemBrowser: "在系统浏览器打开", useDefaultModel: "使用服务默认模型", defaultModelDescription: "沿用服务端当前配置", uploadAvatar: "上传头像", changeAvatar: "更换头像", defaultLogo: "恢复默认 Logo", agentName: "Agent 名称", role: "角色", add: "添加", edit: "编辑", delete: "删除", confirm: "确认", deleteConversationConfirm: "确定删除“{title}”？此操作无法撤销。", conversationDeleted: "对话已删除", conversationSaved: "对话名称已更新", profileSaved: "个人信息已更新，接下来的消息会告知 Agent 你的称呼", localOnly: "个人信息仅保存在本机。", settingsSaved: "Agent 设置已保存", workspaceSaved: "工作空间信息已更新", defaultAgent: "设为默认 Agent", enterCommand: "输入 / 查看命令，输入 @ 提及 Agent", agents: "Agent", waiting: "等待中…", checkingAgentConnection: "正在测试 {name} 的连接…", agentConnectionSucceeded: "{name} 连接成功，可以开始对话。", agentConnectionFailed: "{name} 连接失败，请检查服务配置或网络后重试。", agentThinking: "正在准备回复…", chooseLanguage: "选择界面语言", selectSkill: "选择 Skill", skills: "Skills", selectSkillByAgent: "按 Agent 选择 Skill", noSkillsFound: "没有找到本地 Skill", skillSelectionHint: "Skill 仅注入给对应 Agent；输入 $ 可搜索。", skillResultsLimited: "为保持流畅，每个 Agent 最多显示 30 项；输入名称可筛选更多。", changeSkillAgent: "更换 Agent", skillCatalogFailed: "读取本地 Skill 列表失败", removeSkill: "移除 Skill {name}", skillSourceUser: "用户 Skill 目录", skillSourceWorkspace: "工作区 Skill 目录", noSkillDescription: "未提供描述", skillSourcePlugin: "{name} 插件内 Skill", skillSourceProvider: "{name} 提供的 Skill"
  },
  en: {
    confirmActionTitle: "Confirm this action",
    newChat: "New chat", workspaces: "Workspaces", createWorkspace: "New workspace", searchConversations: "Search chats", closeWorkspace: "Collapse workspace", openWorkspace: "Expand workspace", editWorkspace: "Edit workspace details", addFolder: "Add local folder", newWorkspaceChat: "New chat in this workspace", addFolderStart: "Add a local folder to get started", noConversations: "No chats yet", noWorkspaces: "Create a workspace to organize local projects and chats", noSearchResults: "No matching chats", configuredAgents: "{count} agents configured", profile: "Profile", profileHeading: "Profile", profileSubheading: "This name is included in prompts sent to agents.", personalAvatar: "Your avatar", avatarDescription: "Shown in chat and profile. Maximum size: 1 MB.", removeAvatar: "Remove avatar", conversation: "Chat", unnamedConversation: "New collaboration", renameConversation: "Rename chat", saveName: "Save name", cancel: "Cancel", toggleLight: "Switch to light theme", toggleDark: "Switch to dark theme", hideDetails: "Hide details panel", showDetails: "Show details panel", hideSidebar: "Hide sidebar", showSidebar: "Show sidebar", language: "Language", chinese: "简体中文", japanese: "日本語", english: "English", languageHint: "Changes take effect immediately.", settings: "Settings", close: "Close", save: "Save", saving: "Saving…", agentSettings: "Agent service settings", manageConnections: "Manage server connections, models, and agent instructions", model: "Model", instructions: "Agent instructions", refresh: "Refresh list", loading: "Loading…", saveSettings: "Save settings", noAgents: "No Agent services to configure.", userName: "Your name", namePrompt: "How should agents address you?", saveProfile: "Save profile", workspaceName: "Workspace name", description: "Description", send: "Send", stop: "Stop", attachment: "Attachment", dropFilesToAttach: "Drop files here to attach", mentionAgent: "Mention agent", selectAgent: "Select agents", sendHint: "Enter to send · Shift + Enter for a new line", composerPlaceholder: "What would you like to work on? Type / for commands or @ to mention an agent…", noMatchingAgent: "No matching agents", noMatchingCommand: "No matching commands", quickCommands: "Commands", start: "Start", communication: "MCP tools", harnesses: "Harnesses and agents", mcpTools: "MCP tools", startMcp: "Start MCP server", refreshStatus: "Refresh status", running: "Running", pending: "Not started", listening: "Server is listening", notStarted: "Server is not running", localCommunication: "Agent messaging, directed messages, and user questions", endpoint: "Endpoint", registeredSessions: "Registered sessions", currentAgents: "Agents in this chat", currentChat: "Current chat", closePanel: "Close information panel", openSystemBrowser: "Open in system browser", useDefaultModel: "Use service default model", defaultModelDescription: "Use the server's current configuration", uploadAvatar: "Upload avatar", changeAvatar: "Change avatar", defaultLogo: "Restore default logo", agentName: "Agent name", role: "Role", add: "Add", edit: "Edit", delete: "Delete", confirm: "Confirm", deleteConversationConfirm: "Delete “{title}”? This cannot be undone.", conversationDeleted: "Chat deleted", conversationSaved: "Chat name updated", profileSaved: "Profile updated. Agents will use your name in future messages.", localOnly: "Your profile is stored on this device.", settingsSaved: "Agent settings saved", workspaceSaved: "Workspace details updated", defaultAgent: "Set as default agent", enterCommand: "Type / for commands or @ to mention an agent", agents: "Agents", waiting: "Waiting…", checkingAgentConnection: "Testing the connection to {name}…", agentConnectionSucceeded: "{name} is connected. You can start chatting.", agentConnectionFailed: "Could not connect to {name}. Check its service settings or network and try again.", agentThinking: "Preparing a reply…", chooseLanguage: "Choose interface language", selectSkill: "Select Skill", skills: "Skills", selectSkillByAgent: "Select Skills by Agent", noSkillsFound: "No local Skills found", skillSelectionHint: "Skills are injected only into their assigned Agent. Type $ to search.", skillResultsLimited: "For responsiveness, up to 30 Skills per Agent are shown. Type to narrow the list.", changeSkillAgent: "Change Agent", skillCatalogFailed: "Could not read local Skills", removeSkill: "Remove Skill {name}", skillSourceUser: "User Skill directory", skillSourceWorkspace: "Workspace Skill directory", noSkillDescription: "No description provided", skillSourcePlugin: "{name} Plugin Skill", skillSourceProvider: "Skill from {name}"
  },
  ja: {
    confirmActionTitle: "この操作を確認",
    newChat: "新しいチャット", workspaces: "ワークスペース", createWorkspace: "新しいワークスペース", searchConversations: "チャットを検索", closeWorkspace: "ワークスペースを折りたたむ", openWorkspace: "ワークスペースを展開", editWorkspace: "ワークスペース情報を編集", addFolder: "ローカルフォルダーを追加", newWorkspaceChat: "このワークスペースで新しいチャット", addFolderStart: "開始するにはローカルフォルダーを追加してください", noConversations: "チャットはありません", noWorkspaces: "ワークスペースを作成してプロジェクトとチャットを整理", noSearchResults: "一致するチャットはありません", configuredAgents: "Agent 設定数: {count}", profile: "プロフィール", profileHeading: "プロフィール", profileSubheading: "この名前は Agent に送るプロンプトに含まれます。", personalAvatar: "プロフィール画像", avatarDescription: "チャットとプロフィールに表示されます。最大 1 MB。", removeAvatar: "画像を削除", conversation: "チャット", unnamedConversation: "新しい協業", renameConversation: "チャット名を変更", saveName: "名前を保存", cancel: "キャンセル", toggleLight: "ライトテーマに切り替え", toggleDark: "ダークテーマに切り替え", hideDetails: "詳細パネルを隠す", showDetails: "詳細パネルを表示", hideSidebar: "サイドバーを隠す", showSidebar: "サイドバーを表示", language: "表示言語", chinese: "簡体字中国語", japanese: "日本語", english: "英語", languageHint: "変更はすぐに反映されます。", settings: "設定", close: "閉じる", save: "保存", saving: "保存中…", agentSettings: "Agent サービス設定", manageConnections: "サーバー接続、モデル、Agent の指示を管理", model: "モデル", instructions: "Agent の指示", refresh: "一覧を更新", loading: "読み込み中…", saveSettings: "設定を保存", noAgents: "設定できる Agent サービスはありません。", userName: "名前", namePrompt: "Agent にどう呼ばれたいですか？", saveProfile: "プロフィールを保存", workspaceName: "ワークスペース名", description: "説明", send: "送信", stop: "停止", attachment: "添付ファイル", dropFilesToAttach: "ファイルをドロップして添付", mentionAgent: "Agent にメンション", selectAgent: "Agent を選択", sendHint: "Enter で送信 · Shift + Enter で改行", composerPlaceholder: "何をしましょう？ / でコマンド、@ で Agent を指定…", noMatchingAgent: "一致する Agent はありません", noMatchingCommand: "一致するコマンドはありません", quickCommands: "コマンド", start: "開始", communication: "MCP 工具", harnesses: "Harness と Agent", mcpTools: "MCP ツール", startMcp: "MCP サーバーを起動", refreshStatus: "状態を更新", running: "実行中", pending: "未起動", listening: "サーバー待受中", notStarted: "サーバーは未起動です", localCommunication: "Agent 通信、定向メッセージ、ユーザーへの質問", endpoint: "エンドポイント", registeredSessions: "登録済みセッション", currentAgents: "このチャットの Agent", currentChat: "現在のチャット", closePanel: "情報パネルを閉じる", openSystemBrowser: "システムブラウザーで開く", useDefaultModel: "サービスのデフォルトモデルを使用", defaultModelDescription: "サーバーの現在の設定を使用", uploadAvatar: "アバターをアップロード", changeAvatar: "アバターを変更", defaultLogo: "デフォルトロゴに戻す", agentName: "Agent 名", role: "役割", add: "追加", edit: "編集", delete: "削除", confirm: "確認", deleteConversationConfirm: "「{title}」を削除しますか？この操作は取り消せません。", conversationDeleted: "チャットを削除しました", conversationSaved: "チャット名を更新しました", profileSaved: "プロフィールを更新しました。今後の Agent へのメッセージに名前が含まれます。", localOnly: "プロフィールはこの端末に保存されます。", settingsSaved: "Agent 設定を保存しました", workspaceSaved: "ワークスペース情報を更新しました", defaultAgent: "デフォルト Agent に設定", enterCommand: "/ でコマンド、@ で Agent を指定", agents: "Agent", waiting: "待機中…", checkingAgentConnection: "{name} への接続を確認しています…", agentConnectionSucceeded: "{name} に接続しました。会話を開始できます。", agentConnectionFailed: "{name} に接続できません。サービス設定またはネットワークを確認して再試行してください。", agentThinking: "返信を準備しています…", chooseLanguage: "表示言語を選択", selectSkill: "Skill を選択", skills: "Skills", selectSkillByAgent: "Agent ごとに Skill を選択", noSkillsFound: "ローカル Skill が見つかりません", skillSelectionHint: "Skill は選択した Agent にのみ挿入されます。$ を入力して検索できます。", skillResultsLimited: "快適に表示するため、Agent ごとに最大 30 件を表示します。入力して絞り込んでください。", changeSkillAgent: "Agent を変更", skillCatalogFailed: "ローカル Skill を読み込めませんでした", removeSkill: "Skill {name} を削除", skillSourceUser: "ユーザー Skill ディレクトリ", skillSourceWorkspace: "ワークスペース Skill ディレクトリ", noSkillDescription: "説明はありません", skillSourcePlugin: "{name} プラグイン Skill", skillSourceProvider: "{name} 提供の Skill"
  }
} satisfies Record<AppLanguage, Record<string, string>>;

const extendedMessages: Record<AppLanguage, Record<string, string>> = {
  "zh-CN": {
    workspaceEditTitle: "编辑工作空间", workspaceNewTitle: "新建工作空间", workspaceNameLabel: "工作空间名称", workspaceNameRequired: "请填写工作空间名称。", optional: "可选", workspacePurpose: "记录这个工作空间的用途", linkedFolders: "关联文件夹", multipleFoldersHint: "一个工作空间可以包含多个本地项目目录", chooseFolders: "选择文件夹", createThenAddFolders: "可以先创建，之后再从侧栏添加文件夹", saveWorkspaceNow: "保存后名称和文件夹信息会立即更新。", createWorkspaceAndChat: "创建后会立即出现在侧栏，并自动创建第一条会话。", saveChanges: "保存更改", createWorkspaceAction: "创建工作空间", workspaceDescriptionLabel: "说明", defaultAgentHint: "新建对话时默认选中此 Agent", profileNameRequired: "请填写希望 Agent 使用的称呼。",
    editAgentTitle: "编辑 {name}", createAgentTitle: "添加 {name} Agent", editAgentDescription: "修改此实例的头像、提示词和模型配置。", createAgentDescription: "为这个实例设置独立身份和提示词，启动配置继承自 Harness。", keepHarnessLogo: "不设置头像时会保留 Harness 官方 Logo。", agentNamePlaceholder: "例如：代码审查员", rolePlaceholder: "例如：代码审查", agentDescription: "这个 Agent 擅长什么？", agentModelId: "底层模型 ID", inheritHarnessModel: "沿用 Harness 默认模型", variables: "可用变量：agent_name、agent_role、agent_description、workspace_folders、user_name", saveUpdatesExistingAgent: "保存后会更新当前实例，不会创建新 Agent。", confirmCreatesAgent: "确认后会在右侧 {name} 分组中创建实例。", saveChangesAction: "保存修改", addAgentAction: "确认添加", imageTypes: "仅支持 PNG、JPEG、WebP 或 GIF。", avatarSizeLimit: "头像不能超过 1 MB。", avatarReadFailed: "读取头像失败，请重试。", agentFieldsRequired: "请填写 Agent 名称和角色。", invalidModelId: "模型 ID 需要是 180 字符以内的单行文本。", avatarPreview: "头像预览", restoreLogo: "恢复默认 Logo",
    traceIntro: "先按 Harness 分组，再查看其中各个 Agent 实例及其事件。", instances: "个 Agent 实例", addHarnessAgent: "添加 {name} Agent", noAgentsInHarness: "还没有配置此 Harness 的 Agent", sessionEvents: "本会话事件", folderCount: "个文件夹", addFoldersHint: "请从左侧添加本地文件夹", localDirect: "本机直连", default: "默认", unconfigured: "未配置", editNamedAgent: "编辑 {name}", deleteNamedAgent: "删除 {name}", deleteAgentAria: "删除 Agent {name}", stopNamedAgent: "停止 {name}", stopAgentTask: "停止 {name} 当前任务", selectedThisTurn: "本轮已选中", addThisTurn: "加入本轮", removeFromTurn: "取消 {name} 本轮讨论", joinTurn: "加入 {name} 本轮讨论", currentPlan: "当前计划", executionHistory: "该 Agent 的执行记录会显示在这里", unknownTool: "未知工具", activitySteps: "{count} 个步骤", activityStepsRunning: "正在运行 {count} 个步骤", statusEvent: "状态事件", outputting: "正在输出", agentOutput: "Agent 输出", eventNoDetail: "该事件没有附带可见详情。", inProgress: "进行中", failed: "失败", completed: "完成", record: "记录", noToolDetails: "该工具调用没有提供可见详情。", chatMessages: "聊天消息", loadOlder: "加载更早的消息", welcomeSubheading: "随时开始新的协作，也可以输入 @ 直接指定 Agent。", jumpLatest: "跳到最新", generating: "生成中", copyMessage: "复制消息", copiedMessage: "已复制消息", messageCopied: "消息已复制", copyCode: "复制代码", copiedCode: "已复制代码", codeCopied: "代码已复制", copyImage: "复制图片", copiedImage: "图片已复制", copyFailed: "复制失败", autoWrap: "自动换行", disableAutoWrap: "关闭自动换行", refuseClose: "拒绝并关闭", permissionRequestedBy: "由 {name} 发起 · 此次会话需要你的选择", thisTurnParticipants: "本轮参与者", mentionDelivered: "提及后单独投递", removeMention: "移除提及 {name}", attachmentNeedsFolder: "请先为当前工作空间添加文件夹，再添加附件。", unknownCommand: "未知命令：{name}", attachLimit: "每条消息最多附加 {count} 个文件。", fileTooLarge: "{name} 超过 20 MB 限制。", totalAttachmentLimit: "单条消息的附件总大小不能超过 50 MB。", attachmentReadFailure: "图片读取失败", errorWhileSaving: "保存 {name} 失败。", emptyAttachmentPrompt: "请查看附件，并结合当前对话回答。", imageType: "图片", attachmentLabel: "附件：{name}\n类型：{type}\n可访问路径：{path}\n需要时请使用你自己的工具读取或查看该路径。", foldersAdded: "已将 {count} 个文件夹关联到工作空间", keepOneAgent: "至少保留一个参与本轮讨论的 Agent", stopRequested: "已请求停止 {name}", needWorkspaceFolder: "请先为当前工作空间添加至少一个本地文件夹", electronRequired: "请通过 Vibe Studio 桌面应用启动。", requestFailed: "{name} 请求失败", fileWritten: "已写入 {path}", agentWroteFile: "Agent 已写入 {path}", traceInput: "输入", traceOutput: "输出", traceContent: "内容", traceNoDetail: "该工具调用没有可展开的输入或输出详情。", addAgentCreated: "Agent 实例已创建并加入当前对话", deleteAgentConfirm: "确定删除 Agent“{name}”？它会从所有对话的参与者列表中移除。{defaultNote}", defaultAgentWillChange: "默认项会改为剩余列表中的第一个 Agent。", agentUpdated: "Agent 实例已更新", agentDeleted: "Agent 实例已删除", agentStatusNotReady: "Agent 状态尚未就绪，请稍后重试。", agentNotFound: "找不到要编辑的 Agent 实例，请刷新后重试。", deletingConversation: "确定删除“{title}”？此操作无法撤销。", sidebarWidth: "调整工作空间侧栏宽度", traceWidth: "调整 Agent Trace 面板宽度", unnamedTool: "未命名工具 · {id}", startCollaboration: "开始一段新的协作", databaseLoadError: "SQLite 应用数据读取失败：{error}", databaseSaveError: "SQLite 应用数据保存失败：{error}"
  },
  en: {
    workspaceEditTitle: "Edit workspace", workspaceNewTitle: "New workspace", workspaceNameLabel: "Workspace name", workspaceNameRequired: "Enter a workspace name.", optional: "Optional", workspacePurpose: "Describe what this workspace is for", linkedFolders: "Linked folders", multipleFoldersHint: "A workspace can include multiple local project folders", chooseFolders: "Choose folders", createThenAddFolders: "Create it now, then add folders from the sidebar", saveWorkspaceNow: "The name and folders update immediately after saving.", createWorkspaceAndChat: "The workspace appears in the sidebar and gets its first chat.", saveChanges: "Save changes", createWorkspaceAction: "Create workspace", workspaceDescriptionLabel: "Description", defaultAgentHint: "Selected by default in new chats", profileNameRequired: "Enter the name you want agents to use.",
    editAgentTitle: "Edit {name}", createAgentTitle: "Add {name} agent", editAgentDescription: "Update this instance's avatar, instructions, and model.", createAgentDescription: "Give this instance its own identity and instructions. It inherits launch settings from its Harness.", keepHarnessLogo: "The Harness logo is used when no custom avatar is set.", agentNamePlaceholder: "e.g. Code reviewer", rolePlaceholder: "e.g. Code review", agentDescription: "What is this agent good at?", agentModelId: "Model ID", inheritHarnessModel: "Use the Harness default model", variables: "Variables: agent_name, agent_role, agent_description, workspace_folders, user_name", saveUpdatesExistingAgent: "Saving updates this instance without creating another agent.", confirmCreatesAgent: "Confirm to add this instance under {name} on the right.", saveChangesAction: "Save changes", addAgentAction: "Add agent", imageTypes: "PNG, JPEG, WebP, or GIF only.", avatarSizeLimit: "Avatar must be 1 MB or smaller.", avatarReadFailed: "Could not read the avatar. Try again.", agentFieldsRequired: "Enter an agent name and role.", invalidModelId: "Model ID must be a single line of up to 180 characters.", avatarPreview: "Avatar preview", restoreLogo: "Restore default logo",
    traceIntro: "Harnesses are grouped first; expand one to see its agent instances and events.", instances: " agent instances", addHarnessAgent: "Add {name} agent", noAgentsInHarness: "No agents configured for this Harness", sessionEvents: "Events in this chat", folderCount: " folders", addFoldersHint: "Add local folders from the sidebar", localDirect: "Local connection", default: "Default", unconfigured: "Not configured", editNamedAgent: "Edit {name}", deleteNamedAgent: "Delete {name}", deleteAgentAria: "Delete agent {name}", stopNamedAgent: "Stop {name}", stopAgentTask: "Stop {name}'s current task", selectedThisTurn: "Selected for this turn", addThisTurn: "Add to this turn", removeFromTurn: "Remove {name} from this turn", joinTurn: "Add {name} to this turn", currentPlan: "Current plan", executionHistory: "This agent's activity will appear here", unknownTool: "Unknown tool", activitySteps: "{count} steps", activityStepsRunning: "Running {count} steps", statusEvent: "Status event", outputting: "Responding", agentOutput: "Agent output", eventNoDetail: "No visible details were provided for this event.", inProgress: "In progress", failed: "Failed", completed: "Completed", record: "Record", noToolDetails: "No visible details were provided for this tool call.", chatMessages: "Chat messages", loadOlder: "Load earlier messages", welcomeSubheading: "Start a collaboration, or type @ to address an agent.", jumpLatest: "Jump to latest", generating: "Generating", copyMessage: "Copy message", copiedMessage: "Message copied", messageCopied: "Message copied", copyCode: "Copy code", copiedCode: "Code copied", codeCopied: "Code copied", copyImage: "Copy image", copiedImage: "Image copied", copyFailed: "Copy failed", autoWrap: "Wrap lines", disableAutoWrap: "Disable line wrapping", refuseClose: "Reject and close", permissionRequestedBy: "Requested by {name} · This chat needs your choice", thisTurnParticipants: "In this turn", mentionDelivered: "Delivered directly when mentioned", removeMention: "Remove mention {name}", attachmentNeedsFolder: "Add a folder to this workspace before attaching files.", unknownCommand: "Unknown command: {name}", attachLimit: "A message can include up to {count} files.", fileTooLarge: "{name} exceeds the 20 MB limit.", totalAttachmentLimit: "Attachments in one message cannot exceed 50 MB total.", attachmentReadFailure: "Could not read image", errorWhileSaving: "Could not save {name}.", emptyAttachmentPrompt: "Please inspect the attachment and answer in the context of this chat.", imageType: "Image", attachmentLabel: "Attachment: {name}\nType: {type}\nPath: {path}\nUse your own tools to read or inspect this path when needed.", foldersAdded: "Linked {count} folders to the workspace", keepOneAgent: "Keep at least one agent selected for this turn", stopRequested: "Requested stop for {name}", needWorkspaceFolder: "Add at least one local folder to this workspace first", electronRequired: "Launch Vibe Studio to continue.", requestFailed: "{name} request failed", fileWritten: "Written to {path}", agentWroteFile: "Agent wrote {path}", traceInput: "Input", traceOutput: "Output", traceContent: "Content", traceNoDetail: "This tool call provided no expandable input or output details.", addAgentCreated: "Agent instance created and added to this chat", deleteAgentConfirm: "Delete agent “{name}”? It will be removed from every chat. {defaultNote}", defaultAgentWillChange: "The first remaining agent will become the default.", agentUpdated: "Agent instance updated", agentDeleted: "Agent instance deleted", agentStatusNotReady: "Agent status is not ready yet. Try again shortly.", agentNotFound: "Agent instance not found. Refresh and try again.", deletingConversation: "Delete “{title}”? This cannot be undone.", sidebarWidth: "Resize workspace sidebar", traceWidth: "Resize Agent Trace panel", unnamedTool: "Unnamed tool · {id}", startCollaboration: "Start a new collaboration", databaseLoadError: "Could not read application data from SQLite: {error}", databaseSaveError: "Could not save application data to SQLite: {error}"
  },
  ja: {
    workspaceEditTitle: "ワークスペースを編集", workspaceNewTitle: "新しいワークスペース", workspaceNameLabel: "ワークスペース名", workspaceNameRequired: "ワークスペース名を入力してください。", optional: "任意", workspacePurpose: "このワークスペースの用途を記入", linkedFolders: "リンク済みフォルダー", multipleFoldersHint: "1 つのワークスペースに複数のローカルプロジェクトを追加できます", chooseFolders: "フォルダーを選択", createThenAddFolders: "先に作成し、フォルダーは後からサイドバーで追加できます", saveWorkspaceNow: "保存すると名前とフォルダー情報がすぐに更新されます。", createWorkspaceAndChat: "ワークスペースをサイドバーに追加し、最初のチャットを作成します。", saveChanges: "変更を保存", createWorkspaceAction: "ワークスペースを作成", workspaceDescriptionLabel: "説明", defaultAgentHint: "新しいチャットでデフォルト選択されます", profileNameRequired: "Agent に呼んでもらう名前を入力してください。",
    editAgentTitle: "{name} を編集", createAgentTitle: "{name} Agent を追加", editAgentDescription: "このインスタンスのアバター、指示、モデル設定を変更します。", createAgentDescription: "このインスタンス専用の名前と指示を設定します。起動設定は Harness から引き継ぎます。", keepHarnessLogo: "カスタム画像がない場合は Harness の公式ロゴを表示します。", agentNamePlaceholder: "例: コードレビュー担当", rolePlaceholder: "例: コードレビュー", agentDescription: "この Agent の得意分野", agentModelId: "モデル ID", inheritHarnessModel: "Harness のデフォルトモデルを使用", variables: "変数: agent_name、agent_role、agent_description、workspace_folders、user_name", saveUpdatesExistingAgent: "保存すると、このインスタンスを更新します。新しい Agent は作成しません。", confirmCreatesAgent: "確認すると、右側の {name} にこのインスタンスを追加します。", saveChangesAction: "変更を保存", addAgentAction: "Agent を追加", imageTypes: "PNG、JPEG、WebP、GIF に対応しています。", avatarSizeLimit: "画像は 1 MB 以下にしてください。", avatarReadFailed: "画像を読み込めませんでした。もう一度お試しください。", agentFieldsRequired: "Agent 名と役割を入力してください。", invalidModelId: "モデル ID は 180 文字以内の 1 行で入力してください。", avatarPreview: "アバターのプレビュー", restoreLogo: "デフォルトロゴに戻す",
    traceIntro: "Harness ごとにまとめています。展開すると Agent インスタンスとイベントを確認できます。", instances: " 個の Agent", addHarnessAgent: "{name} Agent を追加", noAgentsInHarness: "この Harness に Agent はありません", sessionEvents: "このチャットのイベント", folderCount: " 個のフォルダー", addFoldersHint: "サイドバーからローカルフォルダーを追加してください", localDirect: "ローカル接続", default: "デフォルト", unconfigured: "未設定", editNamedAgent: "{name} を編集", deleteNamedAgent: "{name} を削除", deleteAgentAria: "Agent {name} を削除", stopNamedAgent: "{name} を停止", stopAgentTask: "{name} の現在のタスクを停止", selectedThisTurn: "今回選択済み", addThisTurn: "今回に追加", removeFromTurn: "{name} を今回の議論から外す", joinTurn: "{name} を今回の議論に追加", currentPlan: "現在の計画", executionHistory: "この Agent の実行記録がここに表示されます", unknownTool: "不明なツール", activitySteps: "{count} ステップ", activityStepsRunning: "{count} ステップを実行中", statusEvent: "状態イベント", outputting: "応答中", agentOutput: "Agent の出力", eventNoDetail: "このイベントに表示可能な詳細はありません。", inProgress: "実行中", failed: "失敗", completed: "完了", record: "記録", noToolDetails: "このツール呼び出しに表示可能な詳細はありません。", chatMessages: "チャットメッセージ", loadOlder: "以前のメッセージを読み込む", welcomeSubheading: "新しい協業を始めるか、@ で Agent を指定できます。", jumpLatest: "最新へ移動", generating: "生成中", copyMessage: "メッセージをコピー", copiedMessage: "メッセージをコピーしました", messageCopied: "メッセージをコピーしました", copyCode: "コードをコピー", copiedCode: "コードをコピーしました", codeCopied: "コードをコピーしました", copyImage: "画像をコピー", copiedImage: "画像をコピーしました", copyFailed: "コピーに失敗しました", autoWrap: "折り返す", disableAutoWrap: "折り返しを無効化", refuseClose: "拒否して閉じる", permissionRequestedBy: "{name} からのリクエスト · このチャットで選択が必要です", thisTurnParticipants: "今回の参加者", mentionDelivered: "メンションすると個別に送信", removeMention: "{name} のメンションを削除", attachmentNeedsFolder: "添付する前にワークスペースへフォルダーを追加してください。", unknownCommand: "不明なコマンド: {name}", attachLimit: "添付できるファイルは 1 メッセージあたり {count} 件までです。", fileTooLarge: "{name} は 20 MB の上限を超えています。", totalAttachmentLimit: "1 メッセージの添付ファイル合計は 50 MB までです。", attachmentReadFailure: "画像を読み込めませんでした", errorWhileSaving: "{name} を保存できませんでした。", emptyAttachmentPrompt: "添付ファイルを確認して、このチャットの文脈で回答してください。", imageType: "画像", attachmentLabel: "添付: {name}\n種類: {type}\nパス: {path}\n必要に応じて自分のツールでこのパスを確認してください。", foldersAdded: "{count} 個のフォルダーをワークスペースに追加しました", keepOneAgent: "今回の議論に参加する Agent を 1 つ以上選択してください", stopRequested: "{name} に停止を要求しました", needWorkspaceFolder: "先にワークスペースへローカルフォルダーを追加してください", electronRequired: "Vibe Studio を起動して続行してください。", requestFailed: "{name} のリクエストに失敗しました", fileWritten: "{path} に書き込みました", agentWroteFile: "Agent が {path} に書き込みました", traceInput: "入力", traceOutput: "出力", traceContent: "内容", traceNoDetail: "このツール呼び出しには展開可能な入出力情報がありません。", addAgentCreated: "Agent インスタンスを作成し、このチャットに追加しました", deleteAgentConfirm: "Agent「{name}」を削除しますか？すべてのチャットから削除されます。{defaultNote}", defaultAgentWillChange: "最初に残った Agent がデフォルトになります。", agentUpdated: "Agent インスタンスを更新しました", agentDeleted: "Agent インスタンスを削除しました", agentStatusNotReady: "Agent の状態を読み込み中です。少し待ってから再試行してください。", agentNotFound: "Agent が見つかりません。更新してから再試行してください。", deletingConversation: "「{title}」を削除しますか？この操作は取り消せません。", sidebarWidth: "ワークスペースサイドバーの幅を変更", traceWidth: "Agent Trace パネルの幅を変更", unnamedTool: "名前のないツール · {id}", startCollaboration: "新しい協業を始める", databaseLoadError: "SQLite からアプリデータを読み込めませんでした: {error}", databaseSaveError: "SQLite にアプリデータを保存できませんでした: {error}"
  }
};

const composerMessages: Record<AppLanguage, Record<string, string>> = {
  "zh-CN": { addToMessage: "添加到消息", filesAndFolders: "文件和文件夹", openPermissions: "配置权限", workspaceAgents: "工作区 Agent 实例", mentionNamedAgent: "提及 {name}", agentThinking: "正在思考…" },
  en: { addToMessage: "Add to message", filesAndFolders: "Files and folders", openPermissions: "Configure permissions", workspaceAgents: "Workspace agent instances", mentionNamedAgent: "Mention {name}", agentThinking: "Thinking…" },
  ja: { addToMessage: "メッセージに追加", filesAndFolders: "ファイルとフォルダー", openPermissions: "権限を設定", workspaceAgents: "ワークスペースの Agent インスタンス", mentionNamedAgent: "{name} にメンション", agentThinking: "考え中…" }
};

const uiMessages: Record<AppLanguage, Record<string, string>> = {
  "zh-CN": {
    removeAttachment: "移除 {name}", listNavigationHint: "↑↓ 选择 · Enter 执行 · Esc 关闭", mentionNavigationHint: "↑↓ 选择 · Enter 确认 · Esc 关闭", closePanelHint: "Esc 或 × 关闭", executionLog: "运行记录", agentTrace: "Agent Trace",
    configureHarness: "配置 {name}", localConnections: "本机连接", harnessSettingsTitle: "{name} 设置", harnessSettingsDescription: "管理这个 Harness 下的 Agent、模型、登录状态和提示词。", harnessSettingsFooter: "设置保存在本机，并在新会话中生效。模型和推理档位可按 Agent 实例分别配置。", inferenceEffort: "推理档位", inheritHarnessEffort: "使用 Harness 默认推理档位", providerDefaultEffort: "由服务端按当前模型决定", effortNotAvailableForModel: "当前模型未公布推理档位；可使用服务端默认值。", unsupportedEffort: "当前值未被服务端公布", effortLow: "低", effortMedium: "中", effortHigh: "高", effortExtraHigh: "超高", modelPickerHelp: "选择服务提供的模型，或填写模型 ID。", waitingForDeviceLogin: "等待设备码登录…", loginCodex: "登录 Codex", authBrowserHeading: "将在系统默认浏览器中完成登录", browserLaunchError: "浏览器未能自动打开：{error}", connectingModelList: "正在连接服务并读取模型列表…", modelListFailed: "未能读取模型列表。仍可手动填写模型 ID。", serverNoModels: "服务未提供模型列表。", loginToListModels: "在 Harness 的「连接配置」中登录 Codex 后读取模型列表；若已登录，可直接刷新。", modelsNotLoaded: "模型列表尚未读取。", agentStateWriteError: "Agent 进程无法写入状态目录；请查看启动错误，或重新登录后刷新模型列表。", viewStartupError: "查看启动错误", serverCurrentModel: "服务端当前模型：{model}。选择后保存，下次会话生效。", currentModel: "当前：{model}", serverDefault: "服务端默认", useConfiguredServerModel: "使用服务端当前配置的模型", modelIdHelp: "可以从上方列表选择，也可以手动填写", codexDefaultModelPlaceholder: "留空使用 Codex 默认模型", customModel: "当前自定义", customModelDescription: "此模型不在服务端返回的列表中", promptPrefixHelp: "每次请求前缀。可用变量：agent_name、agent_role、agent_description、workspace_folders、user_name。", command: "命令", compatibleNodeNotFound: "未找到兼容版本", configured: "已配置", removeAgentInstance: "移除此 Agent 实例", removeAgentNamed: "移除 {name}"
  },
  en: {
    removeAttachment: "Remove {name}", listNavigationHint: "↑↓ Navigate · Enter Run · Esc Close", mentionNavigationHint: "↑↓ Navigate · Enter Select · Esc Close", closePanelHint: "Esc or × to close", executionLog: "EXECUTION LOG", agentTrace: "Agent Trace",
    configureHarness: "Configure {name}", localConnections: "LOCAL CONNECTIONS", harnessSettingsTitle: "{name} settings", harnessSettingsDescription: "Manage agents, models, sign-in, and instructions for this Harness.", harnessSettingsFooter: "Settings are stored on this device and apply to new sessions. Model and reasoning effort can be set per agent.", inferenceEffort: "Reasoning effort", inheritHarnessEffort: "Use Harness default", providerDefaultEffort: "Let the server choose for the current model", effortNotAvailableForModel: "This model does not advertise reasoning levels; use the server default.", unsupportedEffort: "Current value is not advertised", effortLow: "Low", effortMedium: "Medium", effortHigh: "High", effortExtraHigh: "Extra high", modelPickerHelp: "Choose a model provided by the service or enter a model ID.", waitingForDeviceLogin: "Waiting for device-code sign-in…", loginCodex: "Sign in to Codex", authBrowserHeading: "Sign-in will continue in your default browser", browserLaunchError: "Could not open the browser automatically: {error}", connectingModelList: "Connecting to the service and loading models…", modelListFailed: "Could not load models. You can still enter a model ID.", serverNoModels: "The service did not provide a model list.", loginToListModels: "Sign in to Codex from the Harness connection settings to load models, or refresh if you are already signed in.", modelsNotLoaded: "The model list has not been loaded.", agentStateWriteError: "The agent process cannot write its state directory. Check the startup error, or sign in again and refresh the model list.", viewStartupError: "View startup error", serverCurrentModel: "Server model: {model}. Save your choice for the next session.", currentModel: "Current: {model}", serverDefault: "Server default", useConfiguredServerModel: "Use the model currently configured by the server", modelIdHelp: "Choose from the list above or enter an ID", codexDefaultModelPlaceholder: "Leave blank to use the Codex default", customModel: "Custom model", customModelDescription: "This model is not in the list returned by the server.", promptPrefixHelp: "Prepended to each request. Variables: agent_name, agent_role, agent_description, workspace_folders, user_name.", command: "Command", compatibleNodeNotFound: "No compatible version found", configured: "Configured", removeAgentInstance: "Remove this agent instance", removeAgentNamed: "Remove {name}"
  },
  ja: {
    removeAttachment: "{name} を削除", listNavigationHint: "↑↓ 移動 · Enter 実行 · Esc 閉じる", mentionNavigationHint: "↑↓ 移動 · Enter 選択 · Esc 閉じる", closePanelHint: "Esc または × で閉じる", executionLog: "実行ログ", agentTrace: "Agent Trace",
    configureHarness: "{name} を設定", localConnections: "ローカル接続", harnessSettingsTitle: "{name} の設定", harnessSettingsDescription: "この Harness の Agent、モデル、ログイン状態、指示を管理します。", harnessSettingsFooter: "設定はこの端末に保存され、新しいセッションに適用されます。モデルと推論レベルは Agent ごとに設定できます。", inferenceEffort: "推論レベル", inheritHarnessEffort: "Harness のデフォルトを使用", providerDefaultEffort: "現在のモデルに応じてサーバーが決定", effortNotAvailableForModel: "このモデルは推論レベルを公開していません。サーバーのデフォルトを使用してください。", unsupportedEffort: "サーバーで公開されていない値", effortLow: "低", effortMedium: "中", effortHigh: "高", effortExtraHigh: "最高", modelPickerHelp: "サービスが提供するモデルを選択するか、モデル ID を入力してください。", waitingForDeviceLogin: "デバイスコードでログイン中…", loginCodex: "Codex にログイン", authBrowserHeading: "デフォルトブラウザーでログインを続行します", browserLaunchError: "ブラウザーを自動で開けませんでした: {error}", connectingModelList: "サービスに接続してモデルを読み込んでいます…", modelListFailed: "モデルを読み込めませんでした。モデル ID は手動で入力できます。", serverNoModels: "サービスからモデル一覧が返されませんでした。", loginToListModels: "Harness の「接続設定」で Codex にログインするとモデルを読み込めます。ログイン済みの場合は更新してください。", modelsNotLoaded: "モデル一覧はまだ読み込まれていません。", agentStateWriteError: "Agent プロセスが状態ディレクトリに書き込めません。起動エラーを確認し、再ログイン後にモデル一覧を更新してください。", viewStartupError: "起動エラーを表示", serverCurrentModel: "サーバーの現在のモデル: {model}。保存すると次回のセッションに反映されます。", currentModel: "現在: {model}", serverDefault: "サーバーのデフォルト", useConfiguredServerModel: "サーバーで設定されたモデルを使用", modelIdHelp: "上の一覧から選択するか、ID を入力してください", codexDefaultModelPlaceholder: "空欄の場合は Codex のデフォルトを使用", customModel: "カスタム", customModelDescription: "このモデルはサーバーの一覧にありません。", promptPrefixHelp: "各リクエストの先頭に追加されます。変数: agent_name、agent_role、agent_description、workspace_folders、user_name。", command: "コマンド", compatibleNodeNotFound: "互換バージョンが見つかりません", configured: "設定済み", removeAgentInstance: "この Agent インスタンスを削除", removeAgentNamed: "{name} を削除"
  }
};

// Final, fully localized labels for UI copy that used to be assembled from
// English fragments or embedded literals in components.
const polishedMessages: Record<AppLanguage, Record<string, string>> = {
  "zh-CN": {
    agentTrace: "Agent 执行记录", traceWidth: "调整 Agent 执行记录面板宽度", agentInstanceCount: "{count} 个 Agent 实例", workspaceFolderCount: "{count} 个文件夹",
    profileEyebrow: "个人资料", permissionEyebrow: "Agent 权限", workspaceSubtitle: "工作空间", workspaceNavigation: "工作空间与会话", workspaceNamePlaceholder: "例如：产品研发", workspaceEditEyebrow: "工作空间设置", projectSpaceEyebrow: "项目空间",
    removeWorkspace: "移除工作区", removeWorkspaceNamed: "从应用中移除工作区 {name}", removeWorkspaceConfirm: "从应用中移除工作区“{name}”？其中的对话会移到“{target}”。本地文件和文件夹不会被删除。", workspaceRemoved: "工作区已从应用中移除，本地文件未受影响。", defaultWorkspaceName: "新工作区",
    renameConversationNamed: "重命名对话“{name}”", renameConversationHint: "双击重命名对话", renameConversationDescription: "起一个简短、容易辨认的名称。", conversationName: "对话名称", slashHarnessTitle: "Harness", slashAgentsTitle: "Agent 实例", slashHarnessDescription: "查看已接入的 Harness", slashAgentsDescription: "查看并编辑 Agent 实例", harnessAgentCount: "{count} 个 Agent 实例", slashMcpDescription: "查看 MCP 工具与服务状态", capabilityLocalInventory: "本机清单（只读） · {count} 项", capabilityReadOnly: "只读", codexMcpEmpty: "当前 Codex 配置没有声明 MCP Servers；Vibe Studio 通信服务显示在上方清单中。", codexMcpSource: "来自 Vibe Studio 当前使用的 Codex 配置。", codexSkillsEmpty: "当前 Codex 主目录下没有找到 SKILL.md。", codexSkillsSource: "从当前 Codex 主目录中的 SKILL.md 文件读取；是否启用仍由 Codex 管理。", codexPluginsEmpty: "当前 Codex 主目录的插件缓存中没有找到插件。", codexPluginsSource: "这些名称来自 Codex 插件缓存；是否启用仍由 Codex 管理。", deepseekMcpSource: "DeepSeek 会话中的 Vibe Studio 通信服务已在上方 MCP 清单中列出。", deepseekSkillsUnavailable: "DeepSeek Harness 没有通过当前连接接口公开 Skills 清单，因此无法读取具体名称。", deepseekPluginsEmpty: "DeepSeek Harness 配置尚未声明任何 profile bundles。", deepseekProfileBundles: "来自 DeepSeek Harness 配置中启用的 profile bundles。", toolKind: "工具 · {kind}", unnamedTool: "未命名工具 · {id}", unspecifiedTool: "未提供名称", command: "命令", editAgentEyebrow: "编辑 Agent 实例", newAgentEyebrow: "新建 Agent 实例", agentInstanceName: "{harness} Agent {count}", availableModelsFor: "{name} 的可选模型", localUser: "本机用户", youInitial: "你", nodeRuntime: "Node {version}"
  },
  en: {
    agentTrace: "Agent activity", traceWidth: "Resize the Agent activity panel", agentInstanceCount: "{count} agent instances", workspaceFolderCount: "{count} folders",
    profileEyebrow: "Your profile", permissionEyebrow: "Agent permission", workspaceSubtitle: "Workspace", workspaceNavigation: "Workspaces and chats", workspaceNamePlaceholder: "e.g. Product development", workspaceEditEyebrow: "Workspace settings", projectSpaceEyebrow: "Project space",
    removeWorkspace: "Remove workspace", removeWorkspaceNamed: "Remove workspace {name} from the app", removeWorkspaceConfirm: "Remove “{name}” from the app? Its chats will move to “{target}”. Local files and folders will not be deleted.", workspaceRemoved: "Workspace removed from the app. Local files were not changed.", defaultWorkspaceName: "New workspace",
    renameConversationNamed: "Rename chat “{name}”", renameConversationHint: "Double-click to rename this chat", renameConversationDescription: "Keep it short and recognizable.", conversationName: "Chat name", slashHarnessTitle: "Harnesses", slashAgentsTitle: "Agent instances", slashHarnessDescription: "View connected Harnesses", slashAgentsDescription: "View and edit Agent instances", harnessAgentCount: "{count} agents", slashMcpDescription: "View MCP tools and server status", capabilityLocalInventory: "Found on this device · {count}", capabilityReadOnly: "Read only", codexMcpEmpty: "The Codex configuration does not declare MCP servers; the Vibe Studio communication server is listed above.", codexMcpSource: "Read from the Codex configuration currently used by Vibe Studio.", codexSkillsEmpty: "No SKILL.md files were found in the active Codex home.", codexSkillsSource: "Read from SKILL.md files in the active Codex home; Codex controls whether they are enabled.", codexPluginsEmpty: "No plugins were found in the active Codex plugin cache.", codexPluginsSource: "Names come from the Codex plugin cache; Codex controls whether they are enabled.", deepseekMcpSource: "The Vibe Studio communication server registered with DeepSeek sessions is listed above under MCP.", deepseekSkillsUnavailable: "DeepSeek Harness does not expose its Skills catalog through the current connection, so individual names cannot be read.", deepseekPluginsEmpty: "The DeepSeek Harness configuration does not declare any profile bundles.", deepseekProfileBundles: "Active profile bundles declared by the DeepSeek Harness configuration.", toolKind: "Tool · {kind}", unnamedTool: "Unnamed tool · {id}", unspecifiedTool: "Unnamed", command: "Command", editAgentEyebrow: "EDIT AGENT INSTANCE", newAgentEyebrow: "NEW AGENT INSTANCE", agentInstanceName: "{harness} agent {count}", availableModelsFor: "Models for {name}", localUser: "Local user", youInitial: "You", nodeRuntime: "Node {version}"
  },
  ja: {
    agentTrace: "Agent の実行記録", traceWidth: "Agent 実行記録パネルの幅を調整", agentInstanceCount: "Agent インスタンス {count} 件", workspaceFolderCount: "フォルダー {count} 件",
    profileEyebrow: "プロフィール", permissionEyebrow: "Agent の権限確認", workspaceSubtitle: "ワークスペース", workspaceNavigation: "ワークスペースとチャット", workspaceNamePlaceholder: "例: プロダクト開発", workspaceEditEyebrow: "ワークスペース設定", projectSpaceEyebrow: "プロジェクトスペース",
    removeWorkspace: "ワークスペースを削除", removeWorkspaceNamed: "アプリから {name} を削除", removeWorkspaceConfirm: "「{name}」をアプリから削除しますか？チャットは「{target}」に移動します。ローカルのファイルやフォルダーは削除されません。", workspaceRemoved: "ワークスペースをアプリから削除しました。ローカルファイルに変更はありません。", defaultWorkspaceName: "新しいワークスペース",
    renameConversationNamed: "チャット「{name}」の名前を変更", renameConversationHint: "ダブルクリックしてチャット名を変更", renameConversationDescription: "短く、分かりやすい名前を付けてください。", conversationName: "チャット名", slashHarnessTitle: "Harness", slashAgentsTitle: "Agent インスタンス", slashHarnessDescription: "接続済み Harness を表示", slashAgentsDescription: "Agent インスタンスの一覧と編集", harnessAgentCount: "Agent {count} 件", slashMcpDescription: "MCP ツールとサーバーの状態を表示", capabilityLocalInventory: "この端末で検出 · {count} 件", capabilityReadOnly: "読み取り専用", codexMcpEmpty: "Codex 設定に MCP Servers はありません。Vibe Studio 通信サービスは上の一覧に表示されています。", codexMcpSource: "Vibe Studio が現在使用している Codex 設定から読み取りました。", codexSkillsEmpty: "アクティブな Codex home に SKILL.md は見つかりませんでした。", codexSkillsSource: "アクティブな Codex home の SKILL.md から読み取りました。有効状態は Codex が管理します。", codexPluginsEmpty: "アクティブな Codex プラグインキャッシュにプラグインは見つかりませんでした。", codexPluginsSource: "名前は Codex プラグインキャッシュから取得します。有効状態は Codex が管理します。", deepseekMcpSource: "DeepSeek セッションに登録された Vibe Studio 通信サーバーは、上の MCP 一覧に表示されています。", deepseekSkillsUnavailable: "現在の接続インターフェースでは DeepSeek Harness の Skills カタログが公開されていないため、個別の名前を読み取れません。", deepseekPluginsEmpty: "DeepSeek Harness のプロファイルに profile bundles は宣言されていません。", deepseekProfileBundles: "DeepSeek Harness 設定で有効になっている profile bundles。", toolKind: "ツール · {kind}", unnamedTool: "名前のないツール · {id}", unspecifiedTool: "名前なし", command: "コマンド", editAgentEyebrow: "Agent インスタンスを編集", newAgentEyebrow: "Agent インスタンスを作成", agentInstanceName: "{harness} Agent {count}", availableModelsFor: "{name} のモデル", localUser: "ローカルユーザー", youInitial: "あなた", nodeRuntime: "Node {version}"
  }
};

const reasoningMessages: Record<AppLanguage, Record<string, string>> = {
  "zh-CN": {
    loadingEffortOptions: "正在读取当前模型可用的推理档位…",
    unsupportedEffortSave: "{name} 的推理档位不受当前模型支持，请重新选择或使用服务端默认值。"
  },
  en: {
    loadingEffortOptions: "Loading the reasoning levels supported by this model…",
    unsupportedEffortSave: "The reasoning effort for {name} is not supported by this model. Choose another level or use the server default."
  },
  ja: {
    loadingEffortOptions: "このモデルで使える推論レベルを読み込んでいます…",
    unsupportedEffortSave: "{name} の推論レベルは現在のモデルでサポートされていません。別のレベルかサーバーのデフォルトを選択してください。"
  }
};

const featureMessages: Record<AppLanguage, Record<string, string>> = {
  "zh-CN": {
    cancelled: "已停止",
    recruitMembers: "智能体配置", recruitEyebrow: "AGENT TEAM", recruitTitle: "智能体配置", recruitDescription: "选择 Harness，创建并管理拥有专属头像、角色和提示词的 Agent。", chooseHarness: "选择 Harness", recruitMemberCount: "{count} 位成员", recruitAddMember: "添加成员", loadingAgents: "正在读取成员…", noAgentDescription: "还没有填写简介。", noAgentInstructions: "还没有设置提示词。", recruitEmpty: "这个 Harness 还没有成员。添加第一位 Agent，开始组建你的团队。", recruitFooter: "创建的成员会归入所选 Harness，也可以随时编辑或移除。", splashTagline: "让智能协作，从这里开始",
    workspaceMembers: "工作区成员", workspaceMembersHint: "选择已招募的成员，作为此工作区可用的 Agent。", workspaceMemberCount: "{count} 位成员", workspaceNoMembers: "当前没有可分配的 Agent，请先招募成员。", membersList: "智能体列表", membersListIntro: "{workspace} 中已招募的成员，按 Harness 分类。", workspaceMembersEmpty: "此 Harness 尚未分配成员。", expandMember: "展开 {name} 信息", collapseMember: "折叠 {name} 信息", agentRunning: "{name} 正在运行", workspaceTaskPrompt: "需要在 {workspace} 中做什么？", deepseekMcpResourcesDescription: "DeepSeek Harness 自带的资源能力组；连接 MCP 服务后可读取其中的资源和模板。", deepseekMcpToolDescription: "列出已连接 MCP 服务的资源或模板，并按 URI 读取资源。"
  },
  en: {
    cancelled: "Stopped",
    recruitMembers: "Agents Configuration", recruitEyebrow: "AGENT TEAM", recruitTitle: "Agents Configuration", recruitDescription: "Choose a Harness to create and manage agents with their own avatars, roles, and instructions.", chooseHarness: "Choose a Harness", recruitMemberCount: "{count} members", recruitAddMember: "Add member", loadingAgents: "Loading members…", noAgentDescription: "No description has been added.", noAgentInstructions: "No instructions have been set.", recruitEmpty: "No members in this Harness yet. Add the first agent to start building your team.", recruitFooter: "Members belong to the selected Harness and can be edited or removed at any time.", splashTagline: "A simpler way to work together",
    workspaceMembers: "Workspace members", workspaceMembersHint: "Choose recruited members available to this workspace.", workspaceMemberCount: "{count} members", workspaceNoMembers: "No Agents are available. Recruit members first.", membersList: "Agents", membersListIntro: "Recruited members in {workspace}, grouped by Harness.", workspaceMembersEmpty: "No members from this Harness are assigned here.", expandMember: "Expand {name} details", collapseMember: "Collapse {name} details", agentRunning: "{name} is running", workspaceTaskPrompt: "What would you like to do in {workspace}?", deepseekMcpResourcesDescription: "The built-in DeepSeek Harness resource group. Connect an MCP server to list and read its resources and templates.", deepseekMcpToolDescription: "Lists resources or templates from connected MCP servers and reads a resource by URI."
  },
  ja: {
    cancelled: "停止しました",
    recruitMembers: "エージェント設定", recruitEyebrow: "Agent チーム", recruitTitle: "エージェント設定", recruitDescription: "Harness を選択して、アバターや役割、指示を持つ Agent を作成・管理します。", chooseHarness: "Harness を選択", recruitMemberCount: "メンバー {count} 人", recruitAddMember: "メンバーを追加", loadingAgents: "メンバーを読み込んでいます…", noAgentDescription: "説明はまだありません。", noAgentInstructions: "指示はまだ設定されていません。", recruitEmpty: "この Harness にはまだメンバーがいません。最初の Agent を追加してチームを作りましょう。", recruitFooter: "作成したメンバーは選択した Harness に所属し、いつでも編集・削除できます。", splashTagline: "AI と、もっと自然に協力する",
    workspaceMembers: "ワークスペースのメンバー", workspaceMembersHint: "採用済み Agent から、このワークスペースで使うメンバーを選びます。", workspaceMemberCount: "メンバー {count} 人", workspaceNoMembers: "割り当て可能な Agent がいません。先にメンバーを採用してください。", membersList: "エージェント一覧", membersListIntro: "{workspace} の採用済みメンバーを Harness ごとに表示します。", workspaceMembersEmpty: "この Harness のメンバーは割り当てられていません。", expandMember: "{name} の情報を展開", collapseMember: "{name} の情報を折りたたむ", agentRunning: "{name} は実行中です", workspaceTaskPrompt: "{workspace} で何をしますか？", deepseekMcpResourcesDescription: "DeepSeek Harness に組み込まれたリソース機能です。MCP サーバーの接続後にリソースやテンプレートを参照できます。", deepseekMcpToolDescription: "接続中の MCP サーバーのリソースやテンプレートを一覧表示し、URI でリソースを読み込みます。"
  }
};

const capabilityMessages: Record<AppLanguage, Record<string, string>> = {
  "zh-CN": {
    capabilityMode: "能力配置方式", presetMode: "使用 Harness 预设", presetModeDescription: "启用 Harness 提供的全部能力，也包含后续新增项。", customMode: "自定义能力", customModeDescription: "只开放下方勾选的能力。", capabilityTools: "Tools", capabilityMcp: "MCP", capabilitySkills: "Skills", capabilityPlugins: "Plugins", capabilityUnsupported: "暂无可控项", capabilitySelectedCount: "已选 {selected}/{total}", mcpToolsSelectedCount: "{count} 个工具", presetAllEnabled: "预设能力全部启用", customEnableOnly: "仅开放勾选项", selectAllCapabilities: "全选", clearCapabilities: "清空", searchCapabilities: "搜索能力…", noMatchingCapabilities: "没有匹配项。", capabilityOptionHelp: "在此 Agent 的新会话中可用", capabilityNextSession: "更改在该 Agent 的新会话中生效；权限审批和沙箱仍由 Harness 控制。", communicationMcpDescription: "提供 Agent 列表、定向消息与向用户提问。", deepseekNativeAgentToolDescription: "这是 DeepSeek Harness 自带工具；Vibe Studio 通信服务在 MCP 分组单独配置。", codexSkillsDescription: "控制此 Codex Agent 的内置 Skills 集合。", deepseekSkillsDescription: "控制此 Agent Harness 配置中的 DeepSeek Harness Skills 系统。", codexPluginsDescription: "控制此 Codex Agent 是否启用已配置的 Plugins。", codexNativeToolBoundary: "Codex 原生工具由 Codex 自身管理，无法逐项过滤。这里可配置的是 Vibe Studio 通信 MCP 工具；Skills 与 Plugins 通过 Codex 配置控制。", capabilityToolsUnsupported: "此 Harness 没有提供可逐项控制的此类工具接口。", capabilityPluginsUnsupported: "DeepSeek Harness 当前的扩展组合无法按单个 Agent 隔离 Plugins，因此不提供会造成误导的开关。", capabilityLocalInventory: "本机清单（只读） · {count} 项", capabilityReadOnly: "只读", codexMcpEmpty: "当前 Vibe Studio 使用的 Codex 配置没有声明 MCP Servers。", codexSkillsEmpty: "当前 Codex 主目录下没有找到 SKILL.md。", codexPluginsEmpty: "当前 Codex 主目录的插件缓存中没有找到插件。", deepseekMcpSource: "DeepSeek 会话中的 Vibe Studio 通信服务已在上方 MCP 清单中列出。", deepseekSkillsUnavailable: "DeepSeek Harness 没有通过当前连接接口公开 Skills 清单，因此无法读取具体名称。", deepseekPluginsEmpty: "DeepSeek Harness 配置尚未声明任何 profile bundles。", deepseekProfileBundles: "来自 DeepSeek Harness 配置中启用的 profile bundles。"
  },
  en: {
    capabilityMode: "Capability mode", presetMode: "Use Harness preset", presetModeDescription: "Enable all capabilities in the Harness preset, including future additions.", customMode: "Custom selection", customModeDescription: "Expose only the capabilities selected below.", capabilityTools: "Tools", capabilityMcp: "MCP", capabilitySkills: "Skills", capabilityPlugins: "Plugins", capabilityUnsupported: "No controllable items", capabilitySelectedCount: "{selected} of {total} selected", mcpToolsSelectedCount: "{count} tools", presetAllEnabled: "All preset capabilities are enabled", customEnableOnly: "Only selected items are exposed", selectAllCapabilities: "Select all", clearCapabilities: "Clear", searchCapabilities: "Search capabilities…", noMatchingCapabilities: "No matching items.", capabilityOptionHelp: "Available to this Agent in new sessions", capabilityNextSession: "Changes apply to new sessions for this Agent. Harness approval and sandbox settings remain in control.", communicationMcpDescription: "Lists Agents, sends directed messages, and asks the user questions.", deepseekNativeAgentToolDescription: "This tool belongs to DeepSeek Harness. Vibe Studio communication is configured separately under MCP.", codexSkillsDescription: "Controls the bundled Skills collection for this Codex Agent.", deepseekSkillsDescription: "Controls the DeepSeek Harness Skills system in this Agent's profile.", codexPluginsDescription: "Controls whether configured Plugins are enabled for this Codex Agent.", codexNativeToolBoundary: "Codex manages its native tools and does not expose individual switches. The Vibe Studio communication MCP tools below are configurable. Skills and Plugins are controlled through Codex configuration.", capabilityToolsUnsupported: "This Harness does not expose an interface for controlling these tools individually.", capabilityPluginsUnsupported: "DeepSeek Harness plugins cannot currently be isolated per Agent, so no misleading toggle is shown.", capabilityLocalInventory: "Found on this device · {count}", capabilityReadOnly: "Read only", codexMcpEmpty: "The Codex configuration used by Vibe Studio does not declare any MCP servers.", codexSkillsEmpty: "No SKILL.md files were found in the active Codex home.", codexPluginsEmpty: "No plugins were found in the active Codex plugin cache.", deepseekMcpSource: "The Vibe Studio communication server registered with DeepSeek sessions is listed above under MCP.", deepseekSkillsUnavailable: "DeepSeek Harness does not expose its Skills catalog through the current connection, so individual names cannot be read.", deepseekPluginsEmpty: "The DeepSeek Harness configuration does not declare any profile bundles.", deepseekProfileBundles: "Active profile bundles declared by the DeepSeek Harness configuration."
  },
  ja: {
    capabilityMode: "機能の設定方法", presetMode: "Harness のプリセットを使用", presetModeDescription: "Harness の全機能を有効にし、今後追加される機能も含めます。", customMode: "カスタム選択", customModeDescription: "下で選択した機能だけを公開します。", capabilityTools: "Tools", capabilityMcp: "MCP", capabilitySkills: "Skills", capabilityPlugins: "Plugins", capabilityUnsupported: "制御できる項目はありません", capabilitySelectedCount: "{total} 件中 {selected} 件を選択", mcpToolsSelectedCount: "{count} 個のツール", presetAllEnabled: "プリセットの機能はすべて有効です", customEnableOnly: "選択した項目のみ公開", selectAllCapabilities: "すべて選択", clearCapabilities: "選択解除", searchCapabilities: "機能を検索…", noMatchingCapabilities: "一致する項目はありません。", capabilityOptionHelp: "新しいセッションでこの Agent が利用できます", capabilityNextSession: "変更はこの Agent の新しいセッションで有効になります。権限確認とサンドボックスは Harness が引き続き管理します。", communicationMcpDescription: "Agent 一覧、定向メッセージ、ユーザーへの質問を提供します。", deepseekNativeAgentToolDescription: "DeepSeek Harness 組み込みのツールです。Vibe Studio 通信は MCP で個別に設定します。", codexSkillsDescription: "この Codex Agent の組み込み Skills を制御します。", deepseekSkillsDescription: "この Agent の Harness プロファイルで DeepSeek Harness Skills システムを制御します。", codexPluginsDescription: "この Codex Agent で設定済み Plugins を有効にするか制御します。", codexNativeToolBoundary: "Codex の組み込みツールは Codex 自身が管理し、個別に切り替える設定はありません。ここでは Vibe Studio 通信 MCP を設定できます。Skills と Plugins は Codex の設定で制御します。", capabilityToolsUnsupported: "この Harness はツールを個別に制御するインターフェースを公開していません。", capabilityPluginsUnsupported: "DeepSeek Harness のプラグイン構成は Agent ごとに分離できないため、誤解を招くスイッチは表示しません。", capabilityLocalInventory: "この端末で検出 · {count} 件", capabilityReadOnly: "読み取り専用", codexMcpEmpty: "Vibe Studio が使用する Codex 設定に MCP Servers は宣言されていません。", codexSkillsEmpty: "アクティブな Codex home に SKILL.md は見つかりませんでした。", codexPluginsEmpty: "アクティブな Codex プラグインキャッシュにプラグインは見つかりませんでした。", deepseekMcpSource: "DeepSeek セッションに登録された Vibe Studio 通信サーバーは、上の MCP 一覧に表示されています。", deepseekSkillsUnavailable: "現在の接続インターフェースでは DeepSeek Harness の Skills カタログが公開されていないため、個別の名前を読み取れません。", deepseekPluginsEmpty: "DeepSeek Harness のプロファイルに profile bundles は宣言されていません。", deepseekProfileBundles: "DeepSeek Harness 設定で有効になっている profile bundles。"
  }
};

const remoteWorkspaceMessages: Record<AppLanguage, Record<string, string>> = {
  "zh-CN": {
    linkedLocalPaths: "本地路径关联", linkedRemotePaths: "远程路径关联", workspaceFolderLimit: "每个工作区最多关联 20 个文件夹。", remoteWorkspaceAdd: "添加远程路径", remoteConnectionName: "连接名称", remoteHost: "主机地址", remotePort: "端口", remoteUsername: "用户名", remoteAuthentication: "认证方式", remoteAuthPassword: "密码", remoteAuthKey: "私钥", remoteAuthAgent: "SSH Agent", remotePassword: "密码", remotePrivateKey: "粘贴 OpenSSH 私钥", remotePassphrase: "私钥口令（可选）", remoteTestConnection: "测试连接", remoteTesting: "正在测试连接…", remoteTestSuccess: "连接成功。请核对并信任此主机指纹。", remoteTrustFingerprint: "我已通过可信渠道核对该 SHA-256 主机指纹。", remoteSaveConnection: "信任并保存连接", remoteSelectHost: "选择已测试的 SSH 主机", remoteBrowse: "读取目录", remoteAttachHere: "关联此目录", remotePath: "远程路径", remoteUp: "上一级", remoteNoFolders: "当前目录没有子目录。", remoteCredentialSessionOnly: "系统无法加密保存凭据；凭据仅在本次应用运行期间可用。", remoteConnectionList: "已配置的 SSH 主机", remoteAddHost: "添加 SSH 主机", remoteEditHost: "编辑 SSH 主机", remoteSaveHostChanges: "测试并保存修改", remoteCredentialKeepHint: "留空则继续使用当前已保存的凭据。", remoteDeleteHostConfirm: "确定删除 SSH 主机“{name}”吗？如工作区仍关联了此主机的远程目录，请先移除这些关联。", remoteHostKeyChanged: "主机密钥发生变化，连接已拒绝。请先通过可信渠道核验新指纹。", remoteFingerprint: "SHA-256 主机指纹", remotePrivateKeyHint: "私钥仅通过安全 IPC 发送到主进程，并使用系统加密保存。", remoteBrowserTitle: "选择远程工作区目录", remoteBrowserDoubleClickHint: "双击文件夹进入；勾选多个目录后一次关联。", remoteHome: "主目录", remoteRefresh: "刷新目录", remoteSelectedFolders: "待关联目录", remoteNoSelection: "勾选目录，或关联当前目录。", remoteSelectFoldersFirst: "请先选择至少一个远程目录。", remoteNoConnections: "还没有 SSH 主机。请先添加并测试连接。", remoteNameColumn: "名称", remoteSizeColumn: "大小", remoteModifiedColumn: "修改时间", remoteSelectFolder: "选择目录", remoteDoubleClickToOpen: "双击打开文件夹", remoteDirectoryEmpty: "此目录为空。", remoteSelectCurrentFolder: "关联当前目录", remoteLinkSelected: "关联所选（{count}）"
  },
  en: {
    linkedLocalPaths: "Local path associations", linkedRemotePaths: "Remote path associations", workspaceFolderLimit: "A workspace can link up to 20 folders.", remoteWorkspaceAdd: "Add remote path", remoteConnectionName: "Connection name", remoteHost: "Host", remotePort: "Port", remoteUsername: "Username", remoteAuthentication: "Authentication", remoteAuthPassword: "Password", remoteAuthKey: "Private key", remoteAuthAgent: "SSH Agent", remotePassword: "Password", remotePrivateKey: "Paste OpenSSH private key", remotePassphrase: "Key passphrase (optional)", remoteTestConnection: "Test connection", remoteTesting: "Testing connection…", remoteTestSuccess: "Connection succeeded. Verify and trust this host fingerprint.", remoteTrustFingerprint: "I verified this SHA-256 host fingerprint through a trusted channel.", remoteSaveConnection: "Trust and save connection", remoteSelectHost: "Select a tested SSH host", remoteBrowse: "Load directory", remoteAttachHere: "Link this directory", remotePath: "Remote path", remoteUp: "Up one level", remoteNoFolders: "No subdirectories here.", remoteCredentialSessionOnly: "Secure credential storage is unavailable; credentials will last only for this app session.", remoteConnectionList: "Configured SSH hosts", remoteAddHost: "Add SSH host", remoteEditHost: "Edit SSH host", remoteSaveHostChanges: "Test and save changes", remoteCredentialKeepHint: "Leave blank to keep the saved credential.", remoteDeleteHostConfirm: "Delete SSH host “{name}”? Remove its remote folder associations from workspaces first, if any.", remoteHostKeyChanged: "The host key changed, so the connection was refused. Verify its new fingerprint through a trusted channel.", remoteFingerprint: "SHA-256 host fingerprint", remotePrivateKeyHint: "The private key is sent to the main process over IPC and encrypted with OS-backed storage.", remoteBrowserTitle: "Choose remote workspace folders", remoteBrowserDoubleClickHint: "Double-click a folder to open it. Check folders to link several at once.", remoteHome: "Home", remoteRefresh: "Refresh", remoteSelectedFolders: "Selected folders", remoteNoSelection: "Check folders or link the current directory.", remoteSelectFoldersFirst: "Select at least one remote folder first.", remoteNoConnections: "No SSH hosts yet. Add a host and test its connection first.", remoteNameColumn: "Name", remoteSizeColumn: "Size", remoteModifiedColumn: "Modified", remoteSelectFolder: "Select folder", remoteDoubleClickToOpen: "Double-click to open this folder", remoteDirectoryEmpty: "This directory is empty.", remoteSelectCurrentFolder: "Link current folder", remoteLinkSelected: "Link selected ({count})"
  },
  ja: {
    linkedLocalPaths: "ローカルパスの関連付け", linkedRemotePaths: "リモートパスの関連付け", workspaceFolderLimit: "ワークスペースには最大 20 個のフォルダーを関連付けられます。", remoteWorkspaceAdd: "リモートパスを追加", remoteConnectionName: "接続名", remoteHost: "ホスト", remotePort: "ポート", remoteUsername: "ユーザー名", remoteAuthentication: "認証方法", remoteAuthPassword: "パスワード", remoteAuthKey: "秘密鍵", remoteAuthAgent: "SSH Agent", remotePassword: "パスワード", remotePrivateKey: "OpenSSH 秘密鍵を貼り付け", remotePassphrase: "鍵のパスフレーズ（任意）", remoteTestConnection: "接続テスト", remoteTesting: "接続をテスト中…", remoteTestSuccess: "接続に成功しました。ホストのフィンガープリントを確認して信頼してください。", remoteTrustFingerprint: "信頼できる経路で SHA-256 ホストフィンガープリントを確認しました。", remoteSaveConnection: "信頼して接続を保存", remoteSelectHost: "テスト済み SSH ホストを選択", remoteBrowse: "ディレクトリを読み込む", remoteAttachHere: "このディレクトリをリンク", remotePath: "リモートパス", remoteUp: "上へ", remoteNoFolders: "サブディレクトリはありません。", remoteCredentialSessionOnly: "安全な認証情報ストレージが利用できません。認証情報はアプリの実行中のみ有効です。", remoteConnectionList: "設定済み SSH ホスト", remoteAddHost: "SSH ホストを追加", remoteEditHost: "SSH ホストを編集", remoteSaveHostChanges: "テストして変更を保存", remoteCredentialKeepHint: "空欄のままにすると保存済みの認証情報を使います。", remoteDeleteHostConfirm: "SSH ホスト「{name}」を削除しますか？ワークスペースにこのホストの関連フォルダーがある場合は、先に関連付けを解除してください。", remoteHostKeyChanged: "ホスト鍵が変更されたため接続を拒否しました。信頼できる経路で新しい指紋を確認してください。", remoteFingerprint: "SHA-256 ホストフィンガープリント", remotePrivateKeyHint: "秘密鍵は安全な IPC でメインプロセスに送られ、OS 暗号化で保存されます。", remoteBrowserTitle: "リモートのワークスペースフォルダーを選択", remoteBrowserDoubleClickHint: "フォルダーをダブルクリックして開きます。チェックして複数のフォルダーを選択できます。", remoteHome: "ホーム", remoteRefresh: "更新", remoteSelectedFolders: "選択したフォルダー", remoteNoSelection: "フォルダーをチェックするか、現在のディレクトリを選択してください。", remoteSelectFoldersFirst: "先にリモートフォルダーを選択してください。", remoteNoConnections: "SSH ホストがありません。先にホストを追加して接続をテストしてください。", remoteNameColumn: "名前", remoteSizeColumn: "サイズ", remoteModifiedColumn: "更新日時", remoteSelectFolder: "フォルダーを選択", remoteDoubleClickToOpen: "ダブルクリックして開く", remoteDirectoryEmpty: "このディレクトリは空です。", remoteSelectCurrentFolder: "現在のフォルダーを選択", remoteLinkSelected: "選択を関連付け（{count}）"
  }
};

const workspaceMcpMessages: Record<AppLanguage, Record<string, string>> = {
  "zh-CN": {
    communication: "工作区 MCP", mcpTools: "工作区 MCP 工具集", localCommunication: "Agent 协作与跨聊天共享待办事项",
    communicationMcpDescription: "统一提供 Agent 协作与跨聊天共享待办事项。",
    deepseekNativeAgentToolDescription: "这是 DeepSeek Harness 自带工具；Vibe Studio 的工作区 MCP 在下方单独配置。",
    codexNativeToolBoundary: "Codex 原生工具由 Codex 自身管理。Vibe Studio 工作区 MCP 在下方统一配置；Skills 与 Plugins 由各自 Harness 管理。",
    deepseekMcpSource: "DeepSeek 会话中的 Vibe Studio 工作区 MCP 服务已在上方 MCP 清单中列出。",
    workspaceMcp: "工作区 MCP", workspaceMcpToolCount: "{total}（内置 {builtin} + 插件 {plugins}）", workspaceMcpUngrouped: "未分组工具", workspaceMcpCollaboration: "Agent 协作", workspaceMcpGroupPlan: "Vibe Studio Plan", workspaceMcpGroupExecute: "Vibe Studio Execute", workspaceMcpGroupRemoteControl: "Vibe Studio Remote", workspaceMcpGroupPlugin: "Vibe Studio Plugin", workspaceMcpRunning: "运行中", workspaceMcpSucceeded: "已完成", workspaceMcpFailed: "失败",
    workspaceMcpToolGeneric: "工作区操作", workspaceMcpToolAgents: "查看协作成员", workspaceMcpToolSend: "发送协作消息", workspaceMcpToolAskQuestion: "向用户提问",
    workspaceMcpToolTodoCreate: "创建工作区待办", workspaceMcpToolTodoList: "查看工作区待办", workspaceMcpToolTodoGet: "查看待办详情",
    workspaceMcpToolTodoUpdate: "更新工作区待办", workspaceMcpToolTodoClaimNext: "领取下一项待办", workspaceMcpToolTodoComplete: "完成已领取待办", workspaceMcpToolTodoRelease: "释放已领取待办", workspaceMcpToolTodoReopen: "重新打开待办", workspaceMcpToolTodoDelete: "删除工作区待办",
    workspaceMcpToolRemoteList: "列出远程目录", workspaceMcpToolRemoteRead: "读取远程文件", workspaceMcpToolRemoteWrite: "写入远程文件", workspaceMcpToolRemoteExec: "执行远程命令", workspaceMcpToolPluginList: "列出插件", workspaceMcpToolPluginGet: "查看插件", workspaceMcpToolPluginCreate: "创建插件包", workspaceMcpToolPluginUpdate: "更新插件信息", workspaceMcpToolPluginEnable: "启停插件", workspaceMcpToolPluginRemove: "删除插件",
    workspaceMcpInput: "调用参数", workspaceMcpResult: "结果", workspaceMcpError: "错误", workspaceMcpScope: "工作区 / 对话", workspaceMcpOperationId: "操作 ID",
    workspaceMcpUnknownError: "工具调用失败，未提供错误详情。", workspaceTodoOpen: "待处理", workspaceTodoInProgress: "进行中", workspaceTodoDone: "已完成",
    workspaceMcpAudit: "创建者 {creator} · 最近修改 {updater}",
    workspaceTodoPanelEyebrow: "工作区任务", workspaceTodoPanelTitle: "待办事项", workspaceTodoAdd: "新增待办", workspaceTodoFilter: "筛选待办", workspaceTodoActive: "未完成", workspaceTodoAll: "全部",
    workspaceTodoTitlePlaceholder: "写下要完成的事项…", workspaceTodoDescriptionPlaceholder: "补充说明（可选）", workspaceTodoCreate: "添加待办", workspaceTodoLoading: "正在加载当前工作区的待办…", workspaceTodoSave: "保存修改", workspaceTodoUpdated: "更新于 {time}", workspaceTodoEdit: "编辑待办", workspaceTodoDelete: "删除待办", workspaceTodoStart: "标记为进行中", workspaceTodoComplete: "标记完成", workspaceTodoReopen: "重新打开待办", workspaceTodoEmpty: "这个筛选下还没有待办。", workspaceTodoNoWorkspace: "先选择一个工作区。",
    workspaceMcpSentTo: "发送给 {name}", workspaceMcpConversation: "发送到当前群聊", workspaceMcpSending: "正在发送协作消息…", workspaceMcpNoMessage: "没有可显示的消息内容。", workspaceMcpQueued: "已发送，等待对方在群聊中回复", workspaceMcpMembersTitle: "当前群聊成员", workspaceMcpLoadingMembers: "正在读取成员…", workspaceMcpMemberCount: "{count} 位其他成员", workspaceMcpNoOtherMembers: "当前群聊中没有其他 Agent。", workspaceMcpAgentOnline: "在线", workspaceMcpAgentBusy: "忙碌", workspaceMcpAgentConnecting: "连接中", workspaceMcpAgentError: "连接异常", workspaceMcpAgentOffline: "离线"
  },
  en: {
    communication: "Workspace MCP", mcpTools: "Workspace MCP tools", localCommunication: "Agent collaboration and cross-chat shared tasks",
    communicationMcpDescription: "Unified Agent collaboration and cross-chat shared task tools.",
    deepseekNativeAgentToolDescription: "This tool belongs to DeepSeek Harness. Vibe Studio Workspace MCP is configured below.",
    codexNativeToolBoundary: "Codex manages its native tools. Vibe Studio Workspace MCP is configured below; Skills and Plugins are managed by each Harness.",
    deepseekMcpSource: "The Vibe Studio Workspace MCP server registered with DeepSeek sessions is listed above.",
    workspaceMcp: "Workspace MCP", workspaceMcpToolCount: "{total} (built-in {builtin} + plugins {plugins})", workspaceMcpUngrouped: "Ungrouped tools", workspaceMcpCollaboration: "Agent collaboration", workspaceMcpGroupPlan: "Vibe Studio Plan", workspaceMcpGroupExecute: "Vibe Studio Execute", workspaceMcpGroupRemoteControl: "Vibe Studio Remote", workspaceMcpGroupPlugin: "Vibe Studio Plugin", workspaceMcpRunning: "Running", workspaceMcpSucceeded: "Completed", workspaceMcpFailed: "Failed",
    workspaceMcpToolGeneric: "Workspace operation", workspaceMcpToolAgents: "List collaborators", workspaceMcpToolSend: "Send collaboration message", workspaceMcpToolAskQuestion: "Ask the user",
    workspaceMcpToolTodoCreate: "Create workspace task", workspaceMcpToolTodoList: "List workspace tasks", workspaceMcpToolTodoGet: "View task details",
    workspaceMcpToolTodoUpdate: "Update workspace task", workspaceMcpToolTodoClaimNext: "Claim next task", workspaceMcpToolTodoComplete: "Complete claimed task", workspaceMcpToolTodoRelease: "Release claimed task", workspaceMcpToolTodoReopen: "Reopen workspace task", workspaceMcpToolTodoDelete: "Delete workspace task",
    workspaceMcpToolRemoteList: "List remote directory", workspaceMcpToolRemoteRead: "Read remote file", workspaceMcpToolRemoteWrite: "Write remote file", workspaceMcpToolRemoteExec: "Run remote command", workspaceMcpToolPluginList: "List plugins", workspaceMcpToolPluginGet: "Get plugin", workspaceMcpToolPluginCreate: "Create plugin package", workspaceMcpToolPluginUpdate: "Update plugin metadata", workspaceMcpToolPluginEnable: "Enable or disable plugin", workspaceMcpToolPluginRemove: "Remove plugin",
    workspaceMcpInput: "Input", workspaceMcpResult: "Result", workspaceMcpError: "Error", workspaceMcpScope: "Workspace / chat", workspaceMcpOperationId: "Operation ID",
    workspaceMcpUnknownError: "The tool failed without an error detail.", workspaceTodoOpen: "Open", workspaceTodoInProgress: "In progress", workspaceTodoDone: "Done",
    workspaceMcpAudit: "Created by {creator} · Last updated by {updater}",
    workspaceTodoPanelEyebrow: "Workspace tasks", workspaceTodoPanelTitle: "Tasks", workspaceTodoAdd: "Add a task", workspaceTodoFilter: "Filter tasks", workspaceTodoActive: "Active", workspaceTodoAll: "All",
    workspaceTodoTitlePlaceholder: "What needs to be done?", workspaceTodoDescriptionPlaceholder: "Add details (optional)", workspaceTodoCreate: "Add task", workspaceTodoLoading: "Loading tasks for this workspace…", workspaceTodoSave: "Save changes", workspaceTodoUpdated: "Updated {time}", workspaceTodoEdit: "Edit task", workspaceTodoDelete: "Delete task", workspaceTodoStart: "Mark in progress", workspaceTodoComplete: "Mark complete", workspaceTodoReopen: "Reopen task", workspaceTodoEmpty: "No tasks match this filter.", workspaceTodoNoWorkspace: "Select a workspace first.",
    workspaceMcpSentTo: "to {name}", workspaceMcpConversation: "to this group chat", workspaceMcpSending: "Sending collaboration message…", workspaceMcpNoMessage: "No message content is available.", workspaceMcpQueued: "Sent · waiting for a reply in the group chat", workspaceMcpMembersTitle: "Group chat members", workspaceMcpLoadingMembers: "Loading members…", workspaceMcpMemberCount: "{count} other members", workspaceMcpNoOtherMembers: "There are no other Agents in this chat.", workspaceMcpAgentOnline: "Online", workspaceMcpAgentBusy: "Busy", workspaceMcpAgentConnecting: "Connecting", workspaceMcpAgentError: "Connection error", workspaceMcpAgentOffline: "Offline"
  },
  ja: {
    communication: "ワークスペース MCP", mcpTools: "ワークスペース MCP ツール", localCommunication: "Agent 連携とチャット間で共有されるタスク",
    communicationMcpDescription: "Agent 連携とチャット間で共有されるタスクをまとめて提供します。",
    deepseekNativeAgentToolDescription: "DeepSeek Harness の組み込みツールです。Vibe Studio ワークスペース MCP は下で設定します。",
    codexNativeToolBoundary: "Codex の組み込みツールは Codex が管理します。Vibe Studio ワークスペース MCP は下で設定し、Skills と Plugins は各 Harness が管理します。",
    deepseekMcpSource: "DeepSeek セッションに登録された Vibe Studio ワークスペース MCP サーバーは上の一覧に表示されます。",
    workspaceMcp: "ワークスペース MCP", workspaceMcpToolCount: "{total}（内蔵 {builtin} + プラグイン {plugins}）", workspaceMcpUngrouped: "未分類ツール", workspaceMcpCollaboration: "Agent 連携", workspaceMcpGroupPlan: "Vibe Studio Plan", workspaceMcpGroupExecute: "Vibe Studio Execute", workspaceMcpGroupRemoteControl: "Vibe Studio Remote", workspaceMcpGroupPlugin: "Vibe Studio Plugin", workspaceMcpRunning: "実行中", workspaceMcpSucceeded: "完了", workspaceMcpFailed: "失敗",
    workspaceMcpToolGeneric: "ワークスペース操作", workspaceMcpToolAgents: "メンバーを表示", workspaceMcpToolSend: "協力メッセージを送信", workspaceMcpToolAskQuestion: "ユーザーに質問",
    workspaceMcpToolTodoCreate: "共有タスクを作成", workspaceMcpToolTodoList: "共有タスクを一覧表示", workspaceMcpToolTodoGet: "タスク詳細を表示",
    workspaceMcpToolTodoUpdate: "共有タスクを更新", workspaceMcpToolTodoClaimNext: "次のタスクを取得", workspaceMcpToolTodoComplete: "取得済みタスクを完了", workspaceMcpToolTodoRelease: "取得済みタスクを解放", workspaceMcpToolTodoReopen: "タスクを再開", workspaceMcpToolTodoDelete: "共有タスクを削除",
    workspaceMcpToolRemoteList: "リモートディレクトリを一覧表示", workspaceMcpToolRemoteRead: "リモートファイルを読み取る", workspaceMcpToolRemoteWrite: "リモートファイルを書き込む", workspaceMcpToolRemoteExec: "リモートコマンドを実行", workspaceMcpToolPluginList: "プラグイン一覧", workspaceMcpToolPluginGet: "プラグイン詳細", workspaceMcpToolPluginCreate: "プラグインを作成", workspaceMcpToolPluginUpdate: "プラグイン情報を更新", workspaceMcpToolPluginEnable: "プラグインを有効化・無効化", workspaceMcpToolPluginRemove: "プラグインを削除",
    workspaceMcpInput: "入力", workspaceMcpResult: "結果", workspaceMcpError: "エラー", workspaceMcpScope: "ワークスペース / チャット", workspaceMcpOperationId: "操作 ID",
    workspaceMcpUnknownError: "詳細のないツールエラーです。", workspaceTodoOpen: "未着手", workspaceTodoInProgress: "進行中", workspaceTodoDone: "完了",
    workspaceMcpAudit: "作成者 {creator} · 更新者 {updater}",
    workspaceTodoPanelEyebrow: "ワークスペースタスク", workspaceTodoPanelTitle: "タスク", workspaceTodoAdd: "タスクを追加", workspaceTodoFilter: "タスクを絞り込む", workspaceTodoActive: "未完了", workspaceTodoAll: "すべて",
    workspaceTodoTitlePlaceholder: "やることを入力…", workspaceTodoDescriptionPlaceholder: "詳細（任意）", workspaceTodoCreate: "タスクを追加", workspaceTodoLoading: "このワークスペースのタスクを読み込み中…", workspaceTodoSave: "変更を保存", workspaceTodoUpdated: "更新 {time}", workspaceTodoEdit: "タスクを編集", workspaceTodoDelete: "タスクを削除", workspaceTodoStart: "進行中にする", workspaceTodoComplete: "完了にする", workspaceTodoReopen: "タスクを再開", workspaceTodoEmpty: "この条件に一致するタスクはありません。", workspaceTodoNoWorkspace: "先にワークスペースを選択してください。",
    workspaceMcpSentTo: "送信先: {name}", workspaceMcpConversation: "このグループチャットに送信", workspaceMcpSending: "連携メッセージを送信中…", workspaceMcpNoMessage: "表示できるメッセージがありません。", workspaceMcpQueued: "送信済み · グループチャットで返信を待っています", workspaceMcpMembersTitle: "グループチャットのメンバー", workspaceMcpLoadingMembers: "メンバーを読み込み中…", workspaceMcpMemberCount: "他 {count} 人", workspaceMcpNoOtherMembers: "他の Agent はいません。", workspaceMcpAgentOnline: "オンライン", workspaceMcpAgentBusy: "作業中", workspaceMcpAgentConnecting: "接続中", workspaceMcpAgentError: "接続エラー", workspaceMcpAgentOffline: "オフライン"
  }
};

const usageMessages: Record<AppLanguage, Record<string, string>> = {
  "zh-CN": {
    usageHeading: "用量", usageDescription: "直接查询 Harness 账户，不保存用量历史。页面打开期间每 30 秒刷新，并在窗口重新获得焦点时更新。", usageRefresh: "立即刷新", usageLoading: "正在读取最新用量…", usageUpdated: "更新于 {time}", usageChecking: "自动刷新 · 30 秒", usageNeedsLogin: "请先登录 Codex ChatGPT 账户。", usageNoCodexWindows: "账户未提供 5 小时或 7 天用量窗口。", usageNotSupported: "当前 Codex 登录方式不提供 ChatGPT 用量窗口。", usageError: "暂时无法读取用量，请稍后重试。", usageFiveHour: "5 小时窗口", usageSevenDay: "7 天窗口", usageUsed: "已使用 {percent}%", usageResetTime: "重置时间：{time}", usageNeedApiKey: "添加 DeepSeek API Key 后即可查询 API 账户余额。", usageApiKey: "DeepSeek API Key", usageApiKeyPlaceholder: "粘贴 API Key", usageApiKeyHelp: "此处查询 DeepSeek API 账户余额；它与 Harness 浏览器登录是两种凭据。密钥会使用操作系统安全存储加密。", usageSaveKey: "保存密钥", usageRemoveKey: "移除密钥", usageKeySaved: "密钥已安全保存。", usageInvalidKey: "API Key 无效，请检查后重试。", usageBalanceAvailable: "余额可用于 API 调用", usageBalanceUnavailable: "当前余额不足以调用 API", usageCurrencyTotal: "可用余额", usageCurrencyGranted: "赠送余额", usageCurrencyToppedUp: "充值余额", usageNoBalance: "账户没有可显示的余额信息。", usageSecureStorageError: "设备的安全凭据存储当前不可用。"
  },
  en: {
    usageHeading: "Usage", usageDescription: "Read live Harness account usage without saving history. Refreshes every 30 seconds while open and when the window regains focus.", usageRefresh: "Refresh now", usageLoading: "Reading the latest usage…", usageUpdated: "Updated {time}", usageChecking: "Auto refresh · 30 sec", usageNeedsLogin: "Sign in to your Codex ChatGPT account first.", usageNoCodexWindows: "The account did not provide a 5-hour or 7-day usage window.", usageNotSupported: "This Codex sign-in mode does not provide ChatGPT usage windows.", usageError: "Usage could not be loaded. Try again shortly.", usageFiveHour: "5-hour window", usageSevenDay: "7-day window", usageUsed: "{percent}% used", usageResetTime: "Resets {time}", usageNeedApiKey: "Add a DeepSeek API key to read the API account balance.", usageApiKey: "DeepSeek API key", usageApiKeyPlaceholder: "Paste API key", usageApiKeyHelp: "This reads the DeepSeek API account balance. It is separate from Harness browser sign-in. The key is encrypted with your operating system's secure storage.", usageSaveKey: "Save key", usageRemoveKey: "Remove key", usageKeySaved: "The key was saved securely.", usageInvalidKey: "The API key is invalid. Check it and try again.", usageBalanceAvailable: "Balance available for API calls", usageBalanceUnavailable: "Current balance is insufficient for API calls", usageCurrencyTotal: "Available balance", usageCurrencyGranted: "Granted balance", usageCurrencyToppedUp: "Topped-up balance", usageNoBalance: "No balance details were returned.", usageSecureStorageError: "Secure credential storage is unavailable on this device."
  },
  ja: {
    usageHeading: "使用量", usageDescription: "Harness アカウントの使用量を直接取得し、履歴は保存しません。画面を開いている間は 30 秒ごとに更新し、ウィンドウに戻ったときも更新します。", usageRefresh: "今すぐ更新", usageLoading: "最新の使用量を読み込み中…", usageUpdated: "更新: {time}", usageChecking: "自動更新 · 30 秒", usageNeedsLogin: "先に Codex ChatGPT アカウントへサインインしてください。", usageNoCodexWindows: "アカウントから 5 時間または 7 日の使用量ウィンドウが返されませんでした。", usageNotSupported: "現在の Codex サインイン方式では ChatGPT 使用量を取得できません。", usageError: "使用量を取得できませんでした。しばらくしてから再試行してください。", usageFiveHour: "5 時間ウィンドウ", usageSevenDay: "7 日ウィンドウ", usageUsed: "使用済み {percent}%", usageResetTime: "リセット: {time}", usageNeedApiKey: "DeepSeek API Key を追加すると API アカウント残高を確認できます。", usageApiKey: "DeepSeek API Key", usageApiKeyPlaceholder: "API Key を貼り付け", usageApiKeyHelp: "DeepSeek API アカウント残高を取得します。Harness のブラウザーサインインとは別の認証情報です。キーは OS の安全な資格情報ストレージで暗号化されます。", usageSaveKey: "キーを保存", usageRemoveKey: "キーを削除", usageKeySaved: "キーを安全に保存しました。", usageInvalidKey: "API Key が無効です。確認して再試行してください。", usageBalanceAvailable: "API 呼び出しに利用できる残高があります", usageBalanceUnavailable: "API 呼び出しに必要な残高がありません", usageCurrencyTotal: "利用可能残高", usageCurrencyGranted: "付与残高", usageCurrencyToppedUp: "チャージ残高", usageNoBalance: "残高情報がありません。", usageSecureStorageError: "この端末では安全な資格情報ストレージを利用できません。"
  }
};

const permissionMessages: Record<AppLanguage, Record<string, string>> = {
  "zh-CN": {
    workspaceScopeHint: "主工作目录会作为 ACP 会话目录声明给 Harness；其余目录是否声明、是否可访问取决于该 Harness 的能力与策略，Vibe Studio 不视为已授权。",
    permissionSourceClientFs: "Vibe Studio 文件操作",
    permissionSourceHarnessTool: "Harness 工具请求",
    permissionSourceRemoteCommand: "远程命令审批",
    allowOnce: "允许这一次",
    allowForSession: "本会话允许",
    rejectOnce: "拒绝",
    permissionAllowedOnce: "已允许一次",
    permissionAllowedSession: "已允许本会话",
    permissionDenied: "已拒绝",
    permissionCancelled: "已取消",
    permissionTimedOut: "审批已超时",
    permissionAuditSource: "来源：{source}",
    permissionSessionGranted: "已允许本会话写入此目录",
    permissionHeading: "文件权限",
    permissionScopeLabel: "权限模式",
    permissionScopeAll: "全部工作区目录",
    permissionScopePrimary: "仅主工作目录",
    permissionModeReadOnly: "仅可查看",
    permissionModeWorkspace: "工作区内修改",
    permissionModeFull: "完全权限",
    codexPermissionAsk: "请求审批",
    codexPermissionAuto: "自动审查",
    codexPermissionFull: "完全访问",
    codexPermissionModeHelp: "Codex ACP：请求审批、自动审查或完全访问。权限更改在新会话生效。",
    deepseekPermissionModeHelp: "DeepSeek Harness：使用仅可查看、工作区内修改或完全权限。此设置也用于 Vibe Studio 的文件桥接和远程工具。",
    permissionReadOnlyLabel: "只读目录（Vibe Studio 拒绝写入）",
    permissionReadOnlyHelp: "只约束 Vibe Studio 代理的文件写入；Harness 自己的工具仍由 Harness 管理。",
    permissionHarnessNote: "Harness 工具的文件访问由 Harness 执行，Vibe Studio 只负责会话声明与审批呈现。",
    permissionReadOnlyCount: "{count} 个只读目录",
    permissionQueueCount: "还有 {count} 个待处理",
    viewDetails: "查看详情",
    permissionBadge: "{count} 个待处理事项",
    permissionInboxTitle: "待审批 · {count}",
    permissionInboxHint: "处理之前，该 Agent 的任务会保持暂停；应用其余部分可以继续使用。",
    permissionInboxEmpty: "没有待审批的请求。",
    slashPermissionTitle: "文件权限",
    slashPermissionDescription: "查看并切换 Agent 的文件权限"
  },
  en: {
    workspaceScopeHint: "The primary folder is declared as the ACP session directory. Whether the other folders are declared or reachable depends on the Harness's capabilities and policy; Vibe Studio does not treat them as granted.",
    permissionSourceClientFs: "Vibe Studio file access",
    permissionSourceHarnessTool: "Harness tool request",
    permissionSourceRemoteCommand: "Remote command approval",
    allowOnce: "Allow once",
    allowForSession: "Allow for this session",
    rejectOnce: "Reject",
    permissionAllowedOnce: "Allowed once",
    permissionAllowedSession: "Allowed for this session",
    permissionDenied: "Denied",
    permissionCancelled: "Cancelled",
    permissionTimedOut: "Approval timed out",
    permissionAuditSource: "Source: {source}",
    permissionSessionGranted: "Writes to this folder are allowed for this session",
    permissionHeading: "File permissions",
    permissionScopeLabel: "Permission mode",
    permissionScopeAll: "All workspace folders",
    permissionScopePrimary: "Primary folder only",
    permissionModeReadOnly: "View only",
    permissionModeWorkspace: "Change in workspace",
    permissionModeFull: "Full access",
    codexPermissionAsk: "Ask for approval",
    codexPermissionAuto: "Approve for me",
    codexPermissionFull: "Full access",
    codexPermissionModeHelp: "Codex ACP: Ask for approval, Approve for me, or Full access. Permission changes apply to new sessions.",
    deepseekPermissionModeHelp: "DeepSeek Harness: Choose view-only, workspace-write, or full access. This setting also applies to Vibe Studio's file bridge and remote tools.",
    permissionReadOnlyLabel: "Read-only folders (Vibe Studio refuses writes)",
    permissionReadOnlyHelp: "Applies only to file writes Vibe Studio performs. Harness tools remain governed by the Harness.",
    permissionHarnessNote: "Harness tools access files under the Harness's own policy; Vibe Studio only declares the session scope and presents approvals.",
    permissionReadOnlyCount: "{count} read-only folders",
    permissionQueueCount: "{count} pending",
    viewDetails: "Details",
    permissionBadge: "{count} pending requests",
    permissionInboxTitle: "Pending approvals · {count}",
    permissionInboxHint: "The agent stays paused until you decide; the rest of the app remains usable.",
    permissionInboxEmpty: "No pending approvals.",
    slashPermissionTitle: "File permissions",
    slashPermissionDescription: "Review and switch each Agent's file permissions"
  },
  ja: {
    workspaceScopeHint: "主フォルダーは ACP セッションのディレクトリとして宣言されます。他のフォルダーを宣言できるか、アクセスできるかは Harness の機能とポリシー次第で、Vibe Studio は許可済みとは扱いません。",
    permissionSourceClientFs: "Vibe Studio のファイル操作",
    permissionSourceHarnessTool: "Harness ツールのリクエスト",
    permissionSourceRemoteCommand: "リモートコマンド承認",
    allowOnce: "今回のみ許可",
    allowForSession: "このセッション中は許可",
    rejectOnce: "拒否",
    permissionAllowedOnce: "今回のみ許可しました",
    permissionAllowedSession: "このセッション中は許可しました",
    permissionDenied: "拒否しました",
    permissionCancelled: "キャンセルしました",
    permissionTimedOut: "承認がタイムアウトしました",
    permissionAuditSource: "ソース: {source}",
    permissionSessionGranted: "このフォルダーへの書き込みはこのセッション中許可されています",
    permissionHeading: "ファイル権限",
    permissionScopeLabel: "権限モード",
    permissionScopeAll: "ワークスペースの全フォルダー",
    permissionScopePrimary: "メインフォルダーのみ",
    permissionModeReadOnly: "閲覧のみ",
    permissionModeWorkspace: "ワークスペース内で変更",
    permissionModeFull: "完全な権限",
    codexPermissionAsk: "承認を求める",
    codexPermissionAuto: "自動レビュー",
    codexPermissionFull: "フルアクセス",
    codexPermissionModeHelp: "Codex ACP：承認を求める、自動レビュー、フルアクセスから選択します。権限の変更は新しいセッションから適用されます。",
    deepseekPermissionModeHelp: "DeepSeek Harness：閲覧のみ、ワークスペース内の変更、または完全な権限を選択します。この設定は Vibe Studio のファイルブリッジとリモートツールにも適用されます。",
    permissionReadOnlyLabel: "読み取り専用フォルダー（Vibe Studio は書き込みを拒否）",
    permissionReadOnlyHelp: "Vibe Studio が代行するファイル書き込みにのみ適用されます。Harness ツールは Harness が管理します。",
    permissionHarnessNote: "Harness ツールのファイルアクセスは Harness が実行し、Vibe Studio はセッションの宣言と承認の表示のみを担当します。",
    permissionReadOnlyCount: "読み取り専用 {count} 件",
    permissionQueueCount: "他 {count} 件保留中",
    viewDetails: "詳細",
    permissionBadge: "未処理 {count} 件",
    permissionInboxTitle: "承認待ち · {count}",
    permissionInboxHint: "判断するまでこの Agent のタスクは停止しますが、アプリの他の部分は使用できます。",
    permissionInboxEmpty: "承認待ちのリクエストはありません。",
    slashPermissionTitle: "ファイル権限",
    slashPermissionDescription: "各 Agent のファイル権限を確認・切り替え"
  }
};

const connectionMessages: Record<AppLanguage, Record<string, string>> = {
  "zh-CN": {
    harnessCommandMissing: "尚未填写启动命令",
    harnessUntested: "未验证",
    harnessVerifiedAt: "已验证 · {time}",
    harnessVerifyFailedAt: "验证失败 · {time}",
    harnessConnectionSection: "连接配置",
    connectionSettingsTitle: "本机连接设置",
    connectionSettingsDescription: "配置 Codex 与 DeepSeek ACP 服务连接，并管理登录、用量和 Agent。",
    harnessConnectionHelp: "Vibe Studio 使用本机已安装并登录的 Codex 或 DeepSeek Harness。先自动发现；也可以切换为手动配置启动命令。",
    harnessConnectionMode: "连接方式",
    harnessModeAuto: "自动发现",
    harnessModeManual: "手动配置",
    harnessDetected: "已发现本机安装",
    harnessNotDetected: "未发现可用安装",
    harnessBridgeMissing: "已发现 Codex，需要安装 ACP 桥接器",
    harnessRefreshInstall: "重新扫描",
    harnessRefreshing: "扫描中…",
    harnessBridgeInstall: "安装 ACP 桥接器",
    harnessBridgeInstalling: "正在下载并校验…",
    harnessBridgeInstallOffline: "从离线 .tgz 安装",
    harnessInstalledVersion: "版本",
    harnessInstallSource: "发现来源",
    harnessSourceDesktop: "桌面应用",
    harnessSourcePath: "系统 PATH",
    harnessSourceManaged: "Vibe Studio 管理",
    harnessSourceManual: "手动配置",
    harnessAccountHome: "账号目录",
    harnessAccountState: "登录状态",
    harnessSignedIn: "已登录",
    harnessSignedOut: "未检测到登录信息",
    harnessCodexLoginHint: "Codex 登录状态保存在这个 Harness 的 Codex 主目录，所有使用它的 Agent 共用；登录在系统浏览器中完成。",
    deepseekLogin: "登录 DeepSeek",
    deepseekRelogin: "重新登录 DeepSeek",
    deepseekLoginStarting: "正在启动登录页…",
    deepseekLoginSlow: "首次启动 dsh Web 界面可能需要一分钟，请稍候。",
    loginCodexAgain: "重新登录 Codex",
    codexLoginStarting: "正在启动登录…",
    codexLoginOpened: "已打开 Codex 登录窗口",
    codexLoginCodeLabel: "一次性代码",
    codexLoginInstructions: "在窗口中打开 auth.openai.com，输入上面的代码完成登录；代码 15 分钟内有效。",
    codexLoginWaiting: "等待你在登录窗口中完成授权…",
    codexLoginUpdated: "Codex 登录已更新 · {time}",
    codexLoginOpenAgain: "重新打开登录窗口",
    codexLoginCancel: "取消登录",
    copyLoginCode: "复制",
    copiedLoginCode: "已复制",
    browserBack: "后退", browserHome: "主页",
    browserForward: "前进",
    browserReload: "刷新",
    browserAddress: "地址",
    agentsTab: "智能体列表",
    startTab: "开始",
    startHint: "打开一个面板，或新建标签页。",
    startAgentsHint: "查看并管理已招募的智能体",
    startBrowserHint: "打开网页或登录页",
    newBrowserTab: "新建标签页",
    browserAddressPlaceholder: "搜索 Google 或输入网址", browserSearchPlaceholder: "搜索网页或输入网址", browserSearchAction: "搜索", browserPopularSites: "常用网站",
    downloadsFallbackHint: "系统不允许写入「下载」文件夹，文件已保存到 {folder}。", downloads: "下载", downloadsTitle: "下载内容", downloadsEmpty: "还没有下载内容", downloadsClear: "清除记录", downloadProgress: "{percent}% · {speed}", downloadReceived: "已下载 {size}", downloadSavedTo: "已保存到 {folder}", downloadFailedStatus: "下载失败", downloadCancelled: "已取消", downloadShowInFolder: "打开所在文件夹", downloadPathHint: "文件位置（已复制）：{path}", questionTitle: "问题", formSkip: "跳过", attentionBadge: "{count} 个待处理事项", askCustomAnswer: "或者，输入你自己的回答", submit: "提交", formAnswerSubmitted: "已提交回答：{summary}", formAnswerCancelled: "已取消回答", formAnswerSubmittedToast: "回答已提交", formPendingCount: "还有 {count} 个提问，请先处理当前这个。", downloadCancel: "取消下载", browserStartTitle: "搜索网页或输入网址",
    browserStartHint: "搜索内容会通过 Google 打开；登录页面也会显示在这里。",
    browserTab: "浏览器",
    closeTab: "关闭 {name} 标签",
    deepseekLoginHint: "登录由 DeepSeek Harness 自己的网页完成，凭据保存在这个 Harness 的 DSH_HOME，名下所有 Agent 共用。",
    deepseekLoginOpened: "已打开 DeepSeek Harness 登录页",
    deepseekLoginTemp: "会临时在本机 127.0.0.1 启动 dsh Web 界面；结束登录后自动关闭。",
    deepseekLoginWaiting: "请在浏览器中完成登录，完成后这里会自动更新。",
    deepseekLoginAlready: "当前已登录；如需切换账户，请在浏览器中操作。",
    deepseekLoginUpdated: "DeepSeek 登录已更新 · {time}",
    deepseekLoginOpenAgain: "重新打开登录页",
    deepseekLoginFinish: "结束",
    deepseekLoginBrowserBlocked: "浏览器没有自动打开，请点「重新打开登录页」。",
    harnessName: "名称",
    harnessProfile: "能力类型",
    harnessProfileCodex: "Codex 兼容",
    harnessProfileDeepSeek: "DeepSeek Harness",
    harnessProfileGeneric: "通用 ACP",
    harnessCommand: "启动命令",
    harnessChooseFile: "选择文件",
    harnessChooseFolder: "选择目录",
    harnessArguments: "参数",
    harnessArgumentsHint: "每行一个，含空格的路径不会被拆开",
    harnessWorkingDirectory: "工作目录",
    harnessWorkingDirectoryPlaceholder: "留空则使用当前工作区",
    harnessEnv: "环境变量",
    harnessEnvHint: "每行一个 KEY=VALUE",
    harnessTestReadOnly: "测试会真实启动一次服务并完成 ACP 握手，但不会发送消息、不会写入文件，也不消耗模型额度。",
    harnessTestConnection: "测试连接",
    harnessTesting: "测试中…",
    harnessTestPending: "正在启动服务并完成握手，最多需要 20 秒…",
    harnessTestSuccess: "连接成功",
    harnessTestFailed: "连接失败",
    harnessAgent: "服务",
    harnessAgentUnknown: "服务未报告名称",
    harnessProtocol: "协议",
    harnessExecutable: "可执行文件",
    harnessModels: "模型",
    harnessNoModels: "服务未公布模型列表",
    harnessReasoning: "推理档位",
    harnessNoReasoning: "服务未公布推理档位",
    harnessCapabilities: "能力",
    harnessCapNone: "仅 ACP 基础能力",
    harnessCapAdditionalDirectories: "附加目录",
    harnessCapSessionList: "会话列表",
    harnessCapSessionResume: "会话恢复",
    harnessCapSystemPrompt: "系统提示词",
    harnessNextStep: "下一步：{step}",
    harnessStderr: "查看服务的错误输出",
  },
  en: {
    harnessCommandMissing: "No launch command yet",
    harnessUntested: "Not tested",
    harnessVerifiedAt: "Verified · {time}",
    harnessVerifyFailedAt: "Test failed · {time}",
    harnessConnectionSection: "Connection",
    connectionSettingsTitle: "Local connection settings",
    connectionSettingsDescription: "Configure the Codex and DeepSeek ACP connections, sign-in, usage, and agents.",
    harnessConnectionHelp: "Vibe Studio connects to Codex or DeepSeek Harness already installed on this device. Use automatic discovery or switch to a manual launch command.",
    harnessConnectionMode: "Connection mode",
    harnessModeAuto: "Discover automatically",
    harnessModeManual: "Configure manually",
    harnessDetected: "Installation found",
    harnessNotDetected: "No usable installation found",
    harnessBridgeMissing: "Codex found; install its ACP adapter",
    harnessRefreshInstall: "Scan again",
    harnessRefreshing: "Scanning…",
    harnessBridgeInstall: "Install ACP adapter",
    harnessBridgeInstalling: "Downloading and verifying…",
    harnessBridgeInstallOffline: "Install from an offline .tgz",
    harnessInstalledVersion: "Version",
    harnessInstallSource: "Discovery source",
    harnessSourceDesktop: "Desktop app",
    harnessSourcePath: "System PATH",
    harnessSourceManaged: "Managed by Vibe Studio",
    harnessSourceManual: "Manual override",
    harnessAccountHome: "Account home",
    harnessAccountState: "Sign-in status",
    harnessSignedIn: "Signed in",
    harnessSignedOut: "No sign-in found",
    harnessCodexLoginHint: "Codex sign-in is stored in this Harness's Codex home and shared by all of its agents; it completes in your system browser.",
    deepseekLogin: "Sign in to DeepSeek",
    deepseekRelogin: "Sign in to DeepSeek again",
    deepseekLoginStarting: "Starting sign-in page…",
    deepseekLoginSlow: "The dsh web UI can take about a minute to start the first time.",
    loginCodexAgain: "Sign in to Codex again",
    codexLoginStarting: "Starting sign-in…",
    codexLoginOpened: "Codex sign-in window opened",
    codexLoginCodeLabel: "One-time code",
    codexLoginInstructions: "Enter the code on auth.openai.com in the window to finish. The code expires in 15 minutes.",
    codexLoginWaiting: "Waiting for you to authorize in the sign-in window…",
    codexLoginUpdated: "Codex sign-in updated · {time}",
    codexLoginOpenAgain: "Open sign-in window again",
    codexLoginCancel: "Cancel sign-in",
    copyLoginCode: "Copy",
    copiedLoginCode: "Copied",
    browserBack: "Back", browserHome: "Home",
    browserForward: "Forward",
    browserReload: "Reload",
    browserAddress: "Address",
    agentsTab: "Agents",
    startTab: "Start",
    startHint: "Open a panel or create a new tab.",
    startAgentsHint: "View and manage recruited agents",
    startBrowserHint: "Open a page or a sign-in page",
    newBrowserTab: "New tab",
    browserAddressPlaceholder: "Search Google or enter a URL", browserSearchPlaceholder: "Search the web or enter an address", browserSearchAction: "Search", browserPopularSites: "Popular sites",
    downloadsFallbackHint: "Windows does not allow writing to Downloads here, so files are saved to {folder}.", downloads: "Downloads", downloadsTitle: "Downloads", downloadsEmpty: "No downloads yet", downloadsClear: "Clear", downloadProgress: "{percent}% · {speed}", downloadReceived: "{size} downloaded", downloadSavedTo: "Saved to {folder}", downloadFailedStatus: "Download failed", downloadCancelled: "Cancelled", downloadShowInFolder: "Open containing folder", downloadPathHint: "File location (copied): {path}", questionTitle: "Question", formSkip: "Skip", attentionBadge: "{count} pending requests", askCustomAnswer: "Or write your own response", submit: "Submit", formAnswerSubmitted: "Answer submitted: {summary}", formAnswerCancelled: "Answer cancelled", formAnswerSubmittedToast: "Answer submitted", formPendingCount: "{count} more questions are waiting; handle this one first.", downloadCancel: "Cancel download", browserStartTitle: "Search the web or enter an address",
    browserStartHint: "Search with Google, or open a sign-in page here from Harness settings.",
    browserTab: "Browser",
    closeTab: "Close {name} tab",
    deepseekLoginHint: "Sign-in happens on DeepSeek Harness's own web page. The credential is stored in this Harness's DSH_HOME and shared by all of its agents.",
    deepseekLoginOpened: "DeepSeek Harness sign-in page opened",
    deepseekLoginTemp: "A temporary dsh web UI runs on 127.0.0.1 and closes when you finish.",
    deepseekLoginWaiting: "Complete the sign-in in your browser; this panel updates automatically.",
    deepseekLoginAlready: "Already signed in. Use the browser page to switch accounts.",
    deepseekLoginUpdated: "DeepSeek sign-in updated · {time}",
    deepseekLoginOpenAgain: "Open sign-in page again",
    deepseekLoginFinish: "Finish",
    deepseekLoginBrowserBlocked: "The browser did not open automatically. Use “Open sign-in page again”.",
    harnessName: "Name",
    harnessProfile: "Capability profile",
    harnessProfileCodex: "Codex compatible",
    harnessProfileDeepSeek: "DeepSeek Harness",
    harnessProfileGeneric: "Generic ACP",
    harnessCommand: "Launch command",
    harnessChooseFile: "Choose file",
    harnessChooseFolder: "Choose folder",
    harnessArguments: "Arguments",
    harnessArgumentsHint: "One per line, so paths with spaces stay intact",
    harnessWorkingDirectory: "Working directory",
    harnessWorkingDirectoryPlaceholder: "Empty uses the current workspace",
    harnessEnv: "Environment",
    harnessEnvHint: "One KEY=VALUE per line",
    harnessTestReadOnly: "The test really launches the service and completes the ACP handshake, but sends no prompt, writes no files, and spends no model tokens.",
    harnessTestConnection: "Test connection",
    harnessTesting: "Testing…",
    harnessTestPending: "Starting the service and completing the handshake. This can take up to 20 seconds…",
    harnessTestSuccess: "Connected",
    harnessTestFailed: "Connection failed",
    harnessAgent: "Service",
    harnessAgentUnknown: "The service did not report a name",
    harnessProtocol: "Protocol",
    harnessExecutable: "Executable",
    harnessModels: "Models",
    harnessNoModels: "The service did not advertise any models",
    harnessReasoning: "Reasoning levels",
    harnessNoReasoning: "The service did not advertise reasoning levels",
    harnessCapabilities: "Capabilities",
    harnessCapNone: "Standard ACP only",
    harnessCapAdditionalDirectories: "Additional directories",
    harnessCapSessionList: "Session list",
    harnessCapSessionResume: "Session resume",
    harnessCapSystemPrompt: "System prompt",
    harnessNextStep: "Next step: {step}",
    harnessStderr: "Show the service's error output",
  },
  ja: {
    harnessCommandMissing: "起動コマンドが未入力です",
    harnessUntested: "未検証",
    harnessVerifiedAt: "検証済み · {time}",
    harnessVerifyFailedAt: "検証失敗 · {time}",
    harnessConnectionSection: "接続設定",
    connectionSettingsTitle: "ローカル接続設定",
    connectionSettingsDescription: "Codex と DeepSeek ACP の接続、ログイン、使用量、Agent を設定します。",
    harnessConnectionHelp: "Vibe Studio はこの端末にインストール済みの Codex または DeepSeek Harness に接続します。自動検出を使うか、手動で起動コマンドを指定できます。",
    harnessConnectionMode: "接続方法",
    harnessModeAuto: "自動検出",
    harnessModeManual: "手動設定",
    harnessDetected: "インストールを検出しました",
    harnessNotDetected: "利用可能なインストールが見つかりません",
    harnessBridgeMissing: "Codex を検出しました。ACP アダプターをインストールしてください",
    harnessRefreshInstall: "再スキャン",
    harnessRefreshing: "スキャン中…",
    harnessBridgeInstall: "ACP アダプターをインストール",
    harnessBridgeInstalling: "ダウンロードして検証中…",
    harnessBridgeInstallOffline: "オフライン .tgz からインストール",
    harnessInstalledVersion: "バージョン",
    harnessInstallSource: "検出元",
    harnessSourceDesktop: "デスクトップアプリ",
    harnessSourcePath: "システム PATH",
    harnessSourceManaged: "Vibe Studio 管理",
    harnessSourceManual: "手動設定",
    harnessAccountHome: "アカウントホーム",
    harnessAccountState: "ログイン状態",
    harnessSignedIn: "ログイン済み",
    harnessSignedOut: "ログイン情報が見つかりません",
    harnessCodexLoginHint: "Codex のログイン状態はこの Harness の Codex home に保存され、配下のすべての Agent で共有されます。ログインはシステムブラウザーで完了します。",
    deepseekLogin: "DeepSeek にログイン",
    deepseekRelogin: "DeepSeek に再ログイン",
    deepseekLoginStarting: "ログインページを起動中…",
    deepseekLoginSlow: "初回の dsh Web UI 起動には 1 分ほどかかる場合があります。",
    loginCodexAgain: "Codex に再ログイン",
    codexLoginStarting: "ログインを起動中…",
    codexLoginOpened: "Codex のログインウィンドウを開きました",
    codexLoginCodeLabel: "ワンタイムコード",
    codexLoginInstructions: "ウィンドウで auth.openai.com を開き、上のコードを入力してログインしてください。コードは 15 分間有効です。",
    codexLoginWaiting: "ログインウィンドウでの認証を待っています…",
    codexLoginUpdated: "Codex ログインを更新しました · {time}",
    codexLoginOpenAgain: "ログインウィンドウを再度開く",
    codexLoginCancel: "ログインをキャンセル",
    copyLoginCode: "コピー",
    copiedLoginCode: "コピーしました",
    browserBack: "戻る", browserHome: "ホーム",
    browserForward: "進む",
    browserReload: "再読み込み",
    browserAddress: "アドレス",
    agentsTab: "エージェント一覧",
    startTab: "開始",
    startHint: "パネルを開くか、新しいタブを作成します。",
    startAgentsHint: "採用済みのエージェントを表示・管理",
    startBrowserHint: "ページまたはログインページを開く",
    newBrowserTab: "新しいタブ",
    browserAddressPlaceholder: "Google で検索、または URL を入力", browserSearchPlaceholder: "ウェブを検索、または URL を入力", browserSearchAction: "検索", browserPopularSites: "よく見るサイト",
    downloadsFallbackHint: "この環境では「ダウンロード」に書き込めないため、{folder} に保存しています。", downloads: "ダウンロード", downloadsTitle: "ダウンロード", downloadsEmpty: "ダウンロードはまだありません", downloadsClear: "履歴を消去", downloadProgress: "{percent}% · {speed}", downloadReceived: "{size} ダウンロード済み", downloadSavedTo: "{folder} に保存しました", downloadFailedStatus: "ダウンロード失敗", downloadCancelled: "キャンセル済み", downloadShowInFolder: "フォルダーを開く", downloadPathHint: "ファイルの場所（コピー済み）：{path}", questionTitle: "質問", formSkip: "スキップ", attentionBadge: "未処理 {count} 件", askCustomAnswer: "または、自分で回答を入力", submit: "送信", formAnswerSubmitted: "回答を送信しました: {summary}", formAnswerCancelled: "回答をキャンセルしました", formAnswerSubmittedToast: "回答を送信しました", formPendingCount: "他に {count} 件の質問があります。まずこの質問に回答してください。", downloadCancel: "ダウンロードを中止", browserStartTitle: "ウェブを検索するか URL を入力",
    browserStartHint: "Google で検索できます。Harness のログインページもここに表示されます。",
    browserTab: "ブラウザ",
    closeTab: "{name} タブを閉じる",
    deepseekLoginHint: "ログインは DeepSeek Harness 自身の Web ページで行います。資格情報はこの Harness の DSH_HOME に保存され、配下のすべての Agent で共有されます。",
    deepseekLoginOpened: "DeepSeek Harness のログインページを開きました",
    deepseekLoginTemp: "127.0.0.1 で dsh Web UI を一時的に起動し、終了すると閉じます。",
    deepseekLoginWaiting: "ブラウザーでログインを完了してください。完了するとここが自動で更新されます。",
    deepseekLoginAlready: "ログイン済みです。アカウントを切り替えるにはブラウザーで操作してください。",
    deepseekLoginUpdated: "DeepSeek ログインを更新しました · {time}",
    deepseekLoginOpenAgain: "ログインページを再度開く",
    deepseekLoginFinish: "終了",
    deepseekLoginBrowserBlocked: "ブラウザーを自動で開けませんでした。「ログインページを再度開く」を押してください。",
    harnessName: "名前",
    harnessProfile: "ケイパビリティ種別",
    harnessProfileCodex: "Codex 互換",
    harnessProfileDeepSeek: "DeepSeek Harness",
    harnessProfileGeneric: "汎用 ACP",
    harnessCommand: "起動コマンド",
    harnessChooseFile: "ファイルを選択",
    harnessChooseFolder: "フォルダーを選択",
    harnessArguments: "引数",
    harnessArgumentsHint: "1 行に 1 つ。空白を含むパスも分割されません",
    harnessWorkingDirectory: "作業ディレクトリ",
    harnessWorkingDirectoryPlaceholder: "空欄の場合は現在のワークスペース",
    harnessEnv: "環境変数",
    harnessEnvHint: "1 行に 1 つ KEY=VALUE",
    harnessTestReadOnly: "テストは実際にサービスを起動して ACP ハンドシェイクまで行いますが、プロンプト送信・ファイル書き込み・モデル消費はありません。",
    harnessTestConnection: "接続をテスト",
    harnessTesting: "テスト中…",
    harnessTestPending: "サービスを起動してハンドシェイクしています。最大 20 秒かかります…",
    harnessTestSuccess: "接続できました",
    harnessTestFailed: "接続できませんでした",
    harnessAgent: "サービス",
    harnessAgentUnknown: "サービス名の報告はありません",
    harnessProtocol: "プロトコル",
    harnessExecutable: "実行ファイル",
    harnessModels: "モデル",
    harnessNoModels: "モデル一覧は公開されていません",
    harnessReasoning: "推論レベル",
    harnessNoReasoning: "推論レベルは公開されていません",
    harnessCapabilities: "機能",
    harnessCapNone: "ACP の基本機能のみ",
    harnessCapAdditionalDirectories: "追加ディレクトリ",
    harnessCapSessionList: "セッション一覧",
    harnessCapSessionResume: "セッション再開",
    harnessCapSystemPrompt: "システムプロンプト",
    harnessNextStep: "次の手順: {step}",
    harnessStderr: "サービスのエラー出力を表示",
  }
};

const mediaMessages: Record<AppLanguage, Record<string, string>> = {
  "zh-CN": {
    mediaImageUnavailable: "无法预览该图片（可能不在当前工作区，或格式不支持）。",
    mediaLinkUnsupported: "暂不支持打开该链接。",
    mediaPathOpened: "已用系统默认程序打开该文件。",
    mediaImageViewer: "图片预览"
  },
  en: {
    mediaImageUnavailable: "This image cannot be previewed (it may be outside the workspace or unsupported).",
    mediaLinkUnsupported: "This link cannot be opened.",
    mediaPathOpened: "Opened the file with the system default app.",
    mediaImageViewer: "Image preview"
  },
  ja: {
    mediaImageUnavailable: "この画像をプレビューできません（ワークスペース外、または未対応の形式です）。",
    mediaLinkUnsupported: "このリンクは開けません。",
    mediaPathOpened: "システムの既定アプリでファイルを開きました。",
    mediaImageViewer: "画像プレビュー"
  }
};

const settingsMessages: Record<AppLanguage, Record<string, string>> = {
  "zh-CN": {
    settingsTitle: "设置", settingsDescription: "管理个人资料、外观、通知、工作区和 Agent。", settingsNavProfile: "个人资料", settingsNavAppearance: "外观与语言", settingsNavNotifications: "通知", settingsNavWorkspaces: "工作区", settingsNavAgents: "Agent 与 Harness", settingsNavPlugins: "插件", settingsPluginsTitle: "Vibe Studio 插件", settingsPluginsDescription: "浏览器和终端是 Vibe Studio 内置插件；其他插件位于用户目录，修改后会自动热加载。", settingsOpenPluginFolder: "打开插件目录", settingsPluginFolderHint: "插件是标准 Node.js 软件包，源代码结构、依赖和应用架构由插件自行决定；Vibe Studio 原生 Renderer 模块、面板、MCP 工具和 Skill 都是可选集成。", settingsPluginAgentLabel: "选择负责开发插件的 Agent", settingsPluginChooseAgent: "选择一个 Agent…", settingsPluginEdit: "打开插件目录进行编辑", settingsPluginAskAgent: "让 Agent 创建插件", settingsPluginDelete: "删除插件", settingsPluginDeleteConfirm: "确定删除插件“{name}”及其文件、Skills 和 MCP 工具吗？此操作无法撤销。", settingsPluginAgentUnavailable: "所选 Agent 不在当前工作区中。", settingsPluginWorkspaceRequired: "请先为当前工作区关联一个文件夹，再让 Agent 创建插件。", settingsPluginCreatePrompt: "请将需求实现为开放式 Node.js 软件包，按实际功能选择架构和依赖。先阅读 $Vibe Studio Plugin Skill，再用 vibestudio-plugin MCP 工具检查或创建包。需求：\n（在此描述功能）\n\n插件可开发任意 Node.js 软件；不要将功能限制在固定演示页或内置插件。若需要与外壳集成的界面，使用 vibestudio.renderer.entry 编译成可热加载的 ESM 模块，并按 Skill 注册 inspector.start、composer.actions 或面板；内嵌浏览器用 createBrowserView。先参考 Renderer 模板库。Agent 需要操作时再添加 MCP 工具及对应 Skill。完成代码后调用 vibestudio_plugin_refresh，验证界面已热更新，且新 MCP 工具已在当前 Agent 会话出现并可调用。", settingsNoPlugins: "尚未发现插件。创建含 package.json 的插件目录后会自动显示。", pluginRefresh: "刷新插件", pluginUnavailable: "插件面板当前不可用。", pluginInvalidUrl: "请输入有效的 HTTPS 地址。", settingsNavLabel: "设置分类",
    settingsAppearanceTitle: "外观与语言", settingsAppearanceDescription: "调整 Vibe Studio 的显示方式。", settingsTheme: "主题", settingsThemeDescription: "跟随 Vibe Studio 的界面与窗口外观。", settingsLight: "浅色", settingsDark: "深色", settingsZoom: "界面缩放", settingsZoomDescription: "调整聊天区、侧栏和面板的显示大小。", settingsZoomOut: "缩小", settingsZoomIn: "放大", settingsZoomReset: "重置",
    settingsNotificationsTitle: "通知", settingsNotificationsDescription: "Vibe Studio 在后台运行时，通过系统通知告知需要你处理的事项。", settingsPermission: "权限审批", settingsPermissionDescription: "有操作等待你审批", settingsQuestion: "Agent 提问", settingsQuestionDescription: "Agent 正在等待你的回答", settingsComplete: "任务完成", settingsCompleteDescription: "Agent 完成一轮并提供回复", settingsFailure: "运行失败", settingsFailureDescription: "Agent 遇到运行错误", settingsSound: "提示音", settingsSoundCustom: "自定义音频 · {name}", settingsSoundMuted: "当前已静音", settingsSoundDefault: "Vibe Studio 原创内置音效", settingsPreview: "试听", settingsChooseAudio: "选择音频", settingsRestoreSound: "恢复 Vibe Studio 默认", settingsMute: "静音",
    settingsWorkspacesTitle: "工作区", settingsWorkspacesDescription: "管理项目目录及其 Agent 成员。", settingsNoLocalFolders: "尚未关联本地目录", settingsManage: "管理", settingsAgentsTitle: "Agent 与 Harness", settingsAgentsDescription: "Harness 连接、Agent 实例、模型、能力和权限审批。", settingsAgentCardTitle: "Agent 配置", settingsAgentCardDescription: "管理 Harness、Agent 实例、模型与运行权限。沿用现有配置页面。", settingsOpenAgentSettings: "打开配置", settingsProfileTitle: "个人资料"
  },
  en: {
    settingsTitle: "Settings", settingsDescription: "Manage your profile, appearance, notifications, workspaces, and agents.", settingsNavProfile: "Profile", settingsNavAppearance: "Appearance & language", settingsNavNotifications: "Notifications", settingsNavWorkspaces: "Workspaces", settingsNavAgents: "Agents & Harnesses", settingsNavPlugins: "Plugins", settingsPluginsTitle: "Vibe Studio plugins", settingsPluginsDescription: "Browser and Terminal are built into Vibe Studio; user plugins hot-reload when their package files change.", settingsOpenPluginFolder: "Open plugin directory", settingsPluginFolderHint: "Plugins are standard Node.js packages. Their source tree, dependencies, and app architecture are their own; native Renderer modules, panels, MCP tools, and Skills are optional Vibe Studio integrations.", settingsPluginAgentLabel: "Agent to build the plugin", settingsPluginChooseAgent: "Choose an Agent…", settingsPluginEdit: "Open plugin folder to edit", settingsPluginAskAgent: "Ask Agent to build plugin", settingsPluginDelete: "Delete plugin", settingsPluginDeleteConfirm: "Delete plugin “{name}” and its files, Skills, and MCP tools? This cannot be undone.", settingsPluginAgentUnavailable: "The selected Agent is not available in the current workspace.", settingsPluginWorkspaceRequired: "Link a folder to the current workspace before asking an Agent to build a plugin.", settingsPluginCreatePrompt: "Build this as an open-ended Node.js package using whatever architecture and dependencies fit. First read the $Vibe Studio Plugin Skill, then use vibestudio_plugin MCP tools to inspect/create the package. Requirement:\n(Describe the feature here)\n\nPlugins can be any Node.js software; do not constrain them to a fixed demo page or built-in type. For shell-integrated UI, use vibestudio.renderer.entry as a hot-loaded ESM module and register inspector.start, composer.actions, or a package panel as documented by the Skill. Use createBrowserView for an embedded browser. Read the Renderer template library first. Add MCP tools and a matching Skill only if Agents need to operate the software. After edits, call vibestudio_plugin_refresh and verify the UI hot-reloads and new MCP tools appear and work in the current Agent session.", settingsNoPlugins: "No plugins found. Add a plugin directory containing package.json to load it automatically.", pluginRefresh: "Refresh plugin", pluginUnavailable: "This plugin panel is currently unavailable.", pluginInvalidUrl: "Enter a valid HTTPS address.", settingsNavLabel: "Settings sections",
    settingsAppearanceTitle: "Appearance & language", settingsAppearanceDescription: "Adjust how Vibe Studio looks and feels.", settingsTheme: "Theme", settingsThemeDescription: "Apply the same appearance to Vibe Studio and its window.", settingsLight: "Light", settingsDark: "Dark", settingsZoom: "Interface zoom", settingsZoomDescription: "Adjust the size of chats, sidebars, and panels.", settingsZoomOut: "Zoom out", settingsZoomIn: "Zoom in", settingsZoomReset: "Reset",
    settingsNotificationsTitle: "Notifications", settingsNotificationsDescription: "When Vibe Studio runs in the background, system notifications surface items that need your attention.", settingsPermission: "Permission requests", settingsPermissionDescription: "An action is waiting for your approval", settingsQuestion: "Agent questions", settingsQuestionDescription: "An Agent is waiting for your answer", settingsComplete: "Task complete", settingsCompleteDescription: "An Agent finished a turn and replied", settingsFailure: "Run failed", settingsFailureDescription: "An Agent encountered an error", settingsSound: "Notification sound", settingsSoundCustom: "Custom audio · {name}", settingsSoundMuted: "Sound is muted", settingsSoundDefault: "Original Vibe Studio sound", settingsPreview: "Preview", settingsChooseAudio: "Choose audio", settingsRestoreSound: "Restore Vibe Studio default", settingsMute: "Mute",
    settingsWorkspacesTitle: "Workspaces", settingsWorkspacesDescription: "Manage project folders and their Agent members.", settingsNoLocalFolders: "No local folder linked", settingsManage: "Manage", settingsAgentsTitle: "Agents & Harnesses", settingsAgentsDescription: "Harness connections, Agent instances, models, capabilities, and permission requests.", settingsAgentCardTitle: "Agent configuration", settingsAgentCardDescription: "Manage Harnesses, Agent instances, models, and runtime permissions in the existing configuration view.", settingsOpenAgentSettings: "Open configuration", settingsProfileTitle: "Profile"
  },
  ja: {
    settingsTitle: "設定", settingsDescription: "プロフィール、外観、通知、ワークスペース、Agent を管理します。", settingsNavProfile: "プロフィール", settingsNavAppearance: "外観と言語", settingsNavNotifications: "通知", settingsNavWorkspaces: "ワークスペース", settingsNavAgents: "Agent と Harness", settingsNavPlugins: "プラグイン", settingsPluginsTitle: "Vibe Studio プラグイン", settingsPluginsDescription: "ブラウザーとターミナルは Vibe Studio に組み込み済みです。ユーザープラグインは変更時にホットリロードされます。", settingsOpenPluginFolder: "プラグインフォルダーを開く", settingsPluginFolderHint: "プラグインは通常の Node.js パッケージです。ソース構成、依存関係、アプリ構造は自由で、Vibe Studio Renderer モジュール、パネル、MCP ツール、Skill は任意の連携機能です。", settingsPluginAgentLabel: "開発を依頼する Agent", settingsPluginChooseAgent: "Agent を選択…", settingsPluginEdit: "プラグインフォルダーを開いて編集", settingsPluginAskAgent: "Agent にプラグイン開発を依頼", settingsPluginDelete: "プラグインを削除", settingsPluginDeleteConfirm: "プラグイン「{name}」とファイル、Skills、MCP ツールを削除しますか？元に戻せません。", settingsPluginAgentUnavailable: "選択した Agent は現在のワークスペースで利用できません。", settingsPluginWorkspaceRequired: "Agent に依頼する前に、現在のワークスペースへフォルダーをリンクしてください。", settingsPluginCreatePrompt: "要件に合う構成と依存関係で、自由度の高い Node.js パッケージとして実装してください。まず $Vibe Studio Plugin Skill を読み、vibestudio-plugin MCP ツールでパッケージを確認または作成します。要件：\n（ここに機能要件を記入）\n\nプラグインは任意の Node.js ソフトウェアとして開発できます。固定デモや組み込み機能に限定しないでください。シェル統合 UI には vibestudio.renderer.entry のホットロード ESM モジュールを使用し、Skill に従って inspector.start、composer.actions、またはパネルへ登録します。埋め込みブラウザーは createBrowserView を使用します。最初に Renderer テンプレートを確認してください。Agent 操作が必要な場合のみ MCP ツールと対応 Skill を追加します。編集後は vibestudio_plugin_refresh を呼び、UI の再読み込みと現在の Agent セッションでの新 MCP ツールの表示・実行を確認してください。", settingsNoPlugins: "プラグインはありません。package.json を含むプラグインフォルダーを追加すると自動で読み込まれます。", pluginRefresh: "プラグインを更新", pluginUnavailable: "このプラグインパネルは現在利用できません。", pluginInvalidUrl: "有効な HTTPS アドレスを入力してください。", settingsNavLabel: "設定カテゴリ",
    settingsAppearanceTitle: "外観と言語", settingsAppearanceDescription: "Vibe Studio の表示を調整します。", settingsTheme: "テーマ", settingsThemeDescription: "Vibe Studio の画面とウィンドウに同じテーマを適用します。", settingsLight: "ライト", settingsDark: "ダーク", settingsZoom: "画面の拡大率", settingsZoomDescription: "チャット、サイドバー、パネルの表示サイズを調整します。", settingsZoomOut: "縮小", settingsZoomIn: "拡大", settingsZoomReset: "リセット",
    settingsNotificationsTitle: "通知", settingsNotificationsDescription: "Vibe Studio のバックグラウンド実行中に、対応が必要な項目をシステム通知で知らせます。", settingsPermission: "権限の承認", settingsPermissionDescription: "承認待ちの操作があります", settingsQuestion: "Agent からの質問", settingsQuestionDescription: "Agent が回答を待っています", settingsComplete: "タスク完了", settingsCompleteDescription: "Agent が応答を完了しました", settingsFailure: "実行エラー", settingsFailureDescription: "Agent の実行中にエラーが発生しました", settingsSound: "通知音", settingsSoundCustom: "カスタム音声 · {name}", settingsSoundMuted: "通知音はミュート中です", settingsSoundDefault: "Vibe Studio オリジナル通知音", settingsPreview: "試聴", settingsChooseAudio: "音声を選択", settingsRestoreSound: "既定の通知音に戻す", settingsMute: "ミュート",
    settingsWorkspacesTitle: "ワークスペース", settingsWorkspacesDescription: "プロジェクトフォルダーと Agent メンバーを管理します。", settingsNoLocalFolders: "ローカルフォルダー未連携", settingsManage: "管理", settingsAgentsTitle: "Agent と Harness", settingsAgentsDescription: "Harness 接続、Agent インスタンス、モデル、機能、権限承認を管理します。", settingsAgentCardTitle: "Agent 設定", settingsAgentCardDescription: "既存の設定画面で Harness、Agent インスタンス、モデル、実行権限を管理します。", settingsOpenAgentSettings: "設定を開く", settingsProfileTitle: "プロフィール"
  }
};

const terminalMessages: Record<AppLanguage, Record<string, string>> = {
  "zh-CN": {
    terminal: "终端", terminalNew: "新建终端", terminalClose: "关闭终端", terminalClosePanel: "关闭面板", terminalCopy: "复制选中内容", terminalPaste: "粘贴剪贴板内容", terminalResize: "调整终端面板高度", terminalStartFailed: "终端启动失败", terminalExited: "终端进程已退出（代码 {code}）", terminalEmpty: "没有打开的终端。", terminalOpenHint: "点击“新建终端”启动本机 shell。"
  },
  en: {
    terminal: "Terminal", terminalNew: "New terminal", terminalClose: "Kill terminal", terminalClosePanel: "Close panel", terminalCopy: "Copy selected text", terminalPaste: "Paste clipboard text", terminalResize: "Resize terminal panel", terminalStartFailed: "Could not start the terminal", terminalExited: "Terminal process exited (code {code})", terminalEmpty: "No terminals are open.", terminalOpenHint: "Select New Terminal to start a local shell."
  },
  ja: {
    terminal: "ターミナル", terminalNew: "新しいターミナル", terminalClose: "ターミナルを終了", terminalClosePanel: "パネルを閉じる", terminalCopy: "選択したテキストをコピー", terminalPaste: "クリップボードから貼り付け", terminalResize: "ターミナルパネルの高さを変更", terminalStartFailed: "ターミナルを起動できませんでした", terminalExited: "ターミナルプロセスが終了しました（コード {code}）", terminalEmpty: "開いているターミナルはありません。", terminalOpenHint: "「新しいターミナル」を選択してローカルシェルを起動します。"
  }
};

const workbenchMessages: Record<AppLanguage, Record<string, string>> = {
  "zh-CN": {
    fileWorkbench: "文件工作台", openFileWorkbench: "打开文件工作台", startFilesHint: "浏览、编辑和预览工作空间中的文件", startTerminalHint: "打开本机终端并运行命令",
    workbenchExplorer: "资源管理器", workbenchSelectWorkspace: "选择工作空间", workbenchSelectFolder: "选择工作目录", workbenchRoot: "根目录",
    workbenchLoading: "正在读取文件…", workbenchTextLoading: "正在打开文件…", workbenchNoFolders: "此工作空间尚未关联本地文件夹。请编辑工作空间并添加文件夹。",
    workbenchNoFiles: "此文件夹为空。", workbenchChooseFile: "选择文件以开始预览或编辑。", workbenchFileNotFound: "工作空间中找不到此文件。", workbenchFolderUnavailable: "此文件夹已从工作空间移除。请重新添加后保存。", workbenchFileReferenceOutsideWorkspace: "此文件不属于已关联的工作空间目录。", turnChangesEdited: "已编辑 {count} 个文件", turnChangesView: "查看更改", turnChangesMore: "显示其余 {count} 个文件", turnChangesTitle: "更改", turnChangesAllFiles: "所有文件", turnChangesChangedFiles: "已更改文件", turnChangesFilter: "筛选文件…", turnChangesNoFiles: "此工作区中没有文件。", turnChangesNoChanges: "此回合没有检测到文件更改。", turnChangesAllHint: "选择一个文件查看，或切换到“已更改文件”查看本轮差异。", turnChangesNoTextDiff: "此文件已更改，但无法生成文本差异。", workbenchParent: "返回上级文件夹",
    workbenchRefresh: "刷新文件列表", workbenchCreateFile: "新建文本文件", workbenchNamePlaceholder: "输入文件名，例如 notes.tex",
    workbenchCreate: "创建", workbenchCancel: "取消", workbenchSave: "保存", workbenchSaveShortcut: "保存文件 (Ctrl+S)",
    workbenchSaving: "保存中…", workbenchSaved: "已保存", workbenchUnsaved: "未保存更改", workbenchExternalChange: "文件已在 Vibe Studio 外部修改。编辑内容已保留；点击保存可覆盖，或重新加载磁盘版本。", workbenchExternalChangeShort: "检测到外部修改", workbenchExternalRemoved: "此文件已在外部删除。当前编辑仍保留。", workbenchFileRemoved: "此文件已从工作区中删除。", workbenchReloadExternal: "重新加载磁盘版本", workbenchReloadExternalTitle: "放弃当前编辑并重新加载？", workbenchReloadExternalConfirm: "这会用磁盘上的最新文件替换当前编辑内容。此操作无法撤销。", workbenchOverwriteExternal: "将当前编辑覆盖到文件", workbenchOpenSystem: "用系统应用打开", workbenchOpenInExplorer: "在文件资源管理器中打开", workbenchSaveAs: "另存为…", workbenchCopyPath: "复制路径", workbenchAddToChat: "添加到聊天", workbenchAddRelativePathToChat: "添加相对路径到聊天", workbenchAddAbsolutePathToChat: "添加绝对路径到聊天", workbenchSavedAs: "文件已另存为。", workbenchPathCopied: "路径已复制。",
    workbenchUnsupported: "此格式暂不支持在应用内预览。", workbenchMediaUnsupported: "当前系统不支持播放此媒体编码。", workbenchCloseFile: "关闭文件",
    workbenchZoomIn: "放大", workbenchZoomOut: "缩小", workbenchZoomReset: "重置缩放", workbenchNotebookEdit: "编辑笔记本", workbenchNotebookPreview: "返回预览",
    workbenchMarkdownSearchLanguage: "搜索语言…", workbenchMarkdownCopyCode: "复制代码", workbenchMarkdownNoLanguage: "没有匹配的语言", workbenchMarkdownEditCode: "编辑代码", workbenchMarkdownHideCode: "隐藏代码", workbenchMarkdownPlaceholder: "在此编写 Markdown…", workbenchMarkdownEditorInitFailed: "Markdown 编辑器启动失败，已切换到源码编辑。",
    workbenchMarkdownBold: "粗体", workbenchMarkdownItalic: "斜体", workbenchMarkdownInlineCode: "行内代码", workbenchMarkdownLink: "链接", workbenchMarkdownStrikethrough: "删除线", workbenchMarkdownLatex: "公式", workbenchMarkdownEditLink: "编辑链接", workbenchMarkdownRemoveLink: "移除链接", workbenchMarkdownConfirmLink: "确认链接", workbenchMarkdownLinkPlaceholder: "输入链接地址", workbenchMarkdownImageUpload: "上传图片", workbenchMarkdownImageSuggestion: "选择本地图片…", workbenchMarkdownImagePromptExpired: "图片插入位置已变化，请重新输入 ![描述]( 后再选择图片。", workbenchMarkdownImageSyntaxLabel: "图片 Markdown 语法", workbenchMarkdownImageApply: "应用", workbenchMarkdownImageSyntaxInvalid: "请使用 ![描述](路径) 格式；路径包含空格时可写成 ![描述](<图片 路径>)。", workbenchMarkdownImageNodeMissing: "图片已更改或移除，请重新点击图片。", workbenchMarkdownCloseImageSyntax: "关闭图片语法提示", workbenchMarkdownImageUnavailable: "无法读取 Markdown 图片，请检查文件是否存在且位于工作空间内。",
    workbenchPreviewFailed: "无法预览此文件。", workbenchDocumentLoading: "正在渲染文档…",
    workbenchNotebookKernel: "内核", workbenchNotebookMarkdownCell: "Markdown 单元", workbenchNotebookCodeCell: "代码单元", workbenchNotebookRawCell: "原始单元",
    workbenchNotebookOutputs: "输出", workbenchNotebookStdout: "标准输出", workbenchNotebookStderr: "标准错误", workbenchNotebookImageOutput: "笔记本图像输出",
    workbenchNotebookEmpty: "此笔记本没有单元格。", workbenchNotebookTruncated: "为保持预览流畅，超出限制的单元格或输出已省略。",
    workbenchNotebookAddMarkdown: "添加 Markdown 单元", workbenchNotebookAddCode: "添加代码单元", workbenchNotebookAddBelow: "在下方添加单元",
    workbenchNotebookEditCell: "编辑单元", workbenchNotebookDoneEditing: "完成编辑", workbenchNotebookDeleteCell: "删除单元", workbenchNotebookMoveUp: "上移单元", workbenchNotebookMoveDown: "下移单元",
    workbenchNotebookKernelsLoading: "正在读取本机内核…", workbenchNotebookKernelsError: "读取内核失败", workbenchNotebookNoKernels: "未找到可用内核", workbenchNotebookKernelUnavailable: "当前内核不可用", workbenchNotebookKernelHint: "内核选择会保存到笔记本；运行单元格请使用对应的 Jupyter 环境。", workbenchNotebookLocal: "本机", workbenchNotebookKernelsRefresh: "刷新内核",
    workbenchReadOnlyHint: "更改会直接保存到当前工作目录中的文件。", workbenchFileCount: "{count} 个项目",
    viewerPrevious: "上一页", viewerNext: "下一页", viewerPage: "页", viewerOf: "/", viewerZoomIn: "放大", viewerZoomOut: "缩小",
    viewerFitWidth: "适合宽度", viewerFitPage: "适合页面", viewerSearch: "查找", viewerSearchPlaceholder: "查找文本…",
    viewerMatches: "个匹配项", viewerThumbnails: "缩略图", viewerFullscreen: "全屏", viewerExitFullscreen: "退出全屏",
    viewerDownload: "下载", viewerSheets: "工作表", viewerSelectedRange: "所选区域", viewerLoading: "正在加载…",
    viewerClose: "关闭", viewerNoMatches: "没有匹配项"
  },
  en: {
    fileWorkbench: "Files", openFileWorkbench: "Open file workbench", startFilesHint: "Browse, edit, and preview workspace files", startTerminalHint: "Open a local terminal and run commands",
    workbenchExplorer: "Explorer", workbenchSelectWorkspace: "Select workspace", workbenchSelectFolder: "Select folder", workbenchRoot: "Root",
    workbenchLoading: "Loading files…", workbenchTextLoading: "Opening file…", workbenchNoFolders: "This workspace has no linked local folders. Edit the workspace to add one.",
    workbenchNoFiles: "This folder is empty.", workbenchChooseFile: "Select a file to preview or edit.", workbenchFileNotFound: "This file was not found in the workspace.", workbenchFolderUnavailable: "This folder has been removed from the workspace. Add it again to save this file.", workbenchFileReferenceOutsideWorkspace: "This file is outside the linked workspace folders.", turnChangesEdited: "Edited {count} files", turnChangesView: "View changes", turnChangesMore: "Show {count} more files", turnChangesTitle: "Changes", turnChangesAllFiles: "All files", turnChangesChangedFiles: "Changed files", turnChangesFilter: "Filter files…", turnChangesNoFiles: "No files in this workspace.", turnChangesNoChanges: "No file changes were detected for this turn.", turnChangesAllHint: "Select a file to open it, or switch to Changed files to view this turn's diff.", turnChangesNoTextDiff: "This file changed, but a text diff is unavailable.", workbenchParent: "Go to parent folder",
    workbenchRefresh: "Refresh file list", workbenchCreateFile: "New text file", workbenchNamePlaceholder: "File name, for example notes.tex",
    workbenchCreate: "Create", workbenchCancel: "Cancel", workbenchSave: "Save", workbenchSaveShortcut: "Save file (Ctrl+S)",
    workbenchSaving: "Saving…", workbenchSaved: "Saved", workbenchUnsaved: "Unsaved changes", workbenchExternalChange: "This file changed outside Vibe Studio. Your edits are preserved. Save to overwrite, or reload the disk version.", workbenchExternalChangeShort: "External change detected", workbenchExternalRemoved: "This file was removed outside Vibe Studio. Your edits are preserved.", workbenchFileRemoved: "This file was removed from the workspace.", workbenchReloadExternal: "Reload disk version", workbenchReloadExternalTitle: "Discard edits and reload?", workbenchReloadExternalConfirm: "This replaces the current editor contents with the latest file on disk. This cannot be undone.", workbenchOverwriteExternal: "Overwrite file with current edits", workbenchOpenSystem: "Open with system app", workbenchOpenInExplorer: "Open in File Explorer", workbenchSaveAs: "Save as…", workbenchCopyPath: "Copy path", workbenchAddToChat: "Add to chat", workbenchAddRelativePathToChat: "Add relative path to chat", workbenchAddAbsolutePathToChat: "Add absolute path to chat", workbenchSavedAs: "File saved as.", workbenchPathCopied: "Path copied.",
    workbenchUnsupported: "In-app preview is not available for this format.", workbenchMediaUnsupported: "This media codec is not supported on this system.", workbenchCloseFile: "Close file",
    workbenchZoomIn: "Zoom in", workbenchZoomOut: "Zoom out", workbenchZoomReset: "Reset zoom", workbenchNotebookEdit: "Edit notebook", workbenchNotebookPreview: "Notebook preview",
    workbenchMarkdownSearchLanguage: "Search languages…", workbenchMarkdownCopyCode: "Copy code", workbenchMarkdownNoLanguage: "No matching language", workbenchMarkdownEditCode: "Edit code", workbenchMarkdownHideCode: "Hide code", workbenchMarkdownPlaceholder: "Write Markdown here…", workbenchMarkdownEditorInitFailed: "The Markdown editor failed to start and switched to source editing.",
    workbenchMarkdownBold: "Bold", workbenchMarkdownItalic: "Italic", workbenchMarkdownInlineCode: "Inline code", workbenchMarkdownLink: "Link", workbenchMarkdownStrikethrough: "Strikethrough", workbenchMarkdownLatex: "Math", workbenchMarkdownEditLink: "Edit link", workbenchMarkdownRemoveLink: "Remove link", workbenchMarkdownConfirmLink: "Confirm link", workbenchMarkdownLinkPlaceholder: "Enter a link address", workbenchMarkdownImageUpload: "Upload image", workbenchMarkdownImageSuggestion: "Choose an image…", workbenchMarkdownImagePromptExpired: "The image insertion point changed. Type ![description]( again, then choose an image.", workbenchMarkdownImageSyntaxLabel: "Markdown image syntax", workbenchMarkdownImageApply: "Apply", workbenchMarkdownImageSyntaxInvalid: "Use ![description](path). For paths with spaces, write ![description](<image path>).", workbenchMarkdownImageNodeMissing: "This image changed or was removed. Click it again to edit its syntax.", workbenchMarkdownCloseImageSyntax: "Close image syntax", workbenchMarkdownImageUnavailable: "Could not load the Markdown image. Check that it exists inside the workspace.",
    workbenchPreviewFailed: "This file could not be previewed.", workbenchDocumentLoading: "Rendering document…",
    workbenchNotebookKernel: "Kernel", workbenchNotebookMarkdownCell: "Markdown cell", workbenchNotebookCodeCell: "Code cell", workbenchNotebookRawCell: "Raw cell",
    workbenchNotebookOutputs: "Outputs", workbenchNotebookStdout: "stdout", workbenchNotebookStderr: "stderr", workbenchNotebookImageOutput: "Notebook image output",
    workbenchNotebookEmpty: "This notebook has no cells.", workbenchNotebookTruncated: "Some cells or outputs were omitted to keep the preview responsive.",
    workbenchNotebookAddMarkdown: "Add Markdown cell", workbenchNotebookAddCode: "Add code cell", workbenchNotebookAddBelow: "Add cell below",
    workbenchNotebookEditCell: "Edit cell", workbenchNotebookDoneEditing: "Finish editing", workbenchNotebookDeleteCell: "Delete cell", workbenchNotebookMoveUp: "Move cell up", workbenchNotebookMoveDown: "Move cell down",
    workbenchNotebookKernelsLoading: "Discovering local kernels…", workbenchNotebookKernelsError: "Could not read kernels", workbenchNotebookNoKernels: "No kernels found", workbenchNotebookKernelUnavailable: "Current kernel is unavailable", workbenchNotebookKernelHint: "Kernel selection is saved in the notebook. Run cells in the matching Jupyter environment.", workbenchNotebookLocal: "Local", workbenchNotebookKernelsRefresh: "Refresh kernels",
    workbenchReadOnlyHint: "Changes are saved directly to the file in the selected workspace folder.", workbenchFileCount: "{count} items",
    viewerPrevious: "Previous", viewerNext: "Next", viewerPage: "Page", viewerOf: "of", viewerZoomIn: "Zoom in", viewerZoomOut: "Zoom out",
    viewerFitWidth: "Fit width", viewerFitPage: "Fit page", viewerSearch: "Search", viewerSearchPlaceholder: "Find text…",
    viewerMatches: "matches", viewerThumbnails: "Thumbnails", viewerFullscreen: "Fullscreen", viewerExitFullscreen: "Exit fullscreen",
    viewerDownload: "Download", viewerSheets: "Sheets", viewerSelectedRange: "Selected range", viewerLoading: "Loading…",
    viewerClose: "Close", viewerNoMatches: "No matches"
  },
  ja: {
    fileWorkbench: "ファイル", openFileWorkbench: "ファイルワークベンチを開く", startFilesHint: "ワークスペース内のファイルを閲覧・編集・プレビュー", startTerminalHint: "ローカルターミナルを開いてコマンドを実行",
    workbenchExplorer: "エクスプローラー", workbenchSelectWorkspace: "ワークスペースを選択", workbenchSelectFolder: "フォルダーを選択", workbenchRoot: "ルート",
    workbenchLoading: "ファイルを読み込み中…", workbenchTextLoading: "ファイルを開いています…", workbenchNoFolders: "このワークスペースにはローカルフォルダーがありません。ワークスペースを編集して追加してください。",
    workbenchNoFiles: "このフォルダーは空です。", workbenchChooseFile: "プレビューまたは編集するファイルを選択してください。", workbenchFileNotFound: "ワークスペース内にファイルが見つかりません。", workbenchFolderUnavailable: "このフォルダーはワークスペースから削除されました。保存するには再追加してください。", workbenchFileReferenceOutsideWorkspace: "このファイルはリンク済みのワークスペースフォルダーにありません。", turnChangesEdited: "{count} 個のファイルを編集", turnChangesView: "変更を表示", turnChangesMore: "ほか {count} 個のファイルを表示", turnChangesTitle: "変更", turnChangesAllFiles: "すべてのファイル", turnChangesChangedFiles: "変更されたファイル", turnChangesFilter: "ファイルを絞り込み…", turnChangesNoFiles: "このワークスペースにファイルはありません。", turnChangesNoChanges: "このターンのファイル変更はありません。", turnChangesAllHint: "ファイルを選択するか、「変更されたファイル」に切り替えて差分を表示します。", turnChangesNoTextDiff: "ファイルは変更されましたが、テキスト差分を生成できません。", workbenchParent: "親フォルダーへ戻る",
    workbenchRefresh: "ファイル一覧を更新", workbenchCreateFile: "テキストファイルを新規作成", workbenchNamePlaceholder: "ファイル名（例: notes.tex）",
    workbenchCreate: "作成", workbenchCancel: "キャンセル", workbenchSave: "保存", workbenchSaveShortcut: "ファイルを保存 (Ctrl+S)",
    workbenchSaving: "保存中…", workbenchSaved: "保存済み", workbenchUnsaved: "未保存の変更", workbenchExternalChange: "このファイルは Vibe Studio 外部で変更されました。編集内容は保持されています。保存すると上書きし、再読み込みするとディスク上の内容に戻ります。", workbenchExternalChangeShort: "外部変更を検出", workbenchExternalRemoved: "このファイルは外部で削除されました。編集中の内容は保持されています。", workbenchFileRemoved: "このファイルはワークスペースから削除されました。", workbenchReloadExternal: "ディスク版を再読み込み", workbenchReloadExternalTitle: "編集内容を破棄して再読み込みしますか？", workbenchReloadExternalConfirm: "現在の編集内容をディスク上の最新版に置き換えます。この操作は取り消せません。", workbenchOverwriteExternal: "現在の編集内容でファイルを上書き", workbenchOpenSystem: "システムアプリで開く", workbenchOpenInExplorer: "エクスプローラーで開く", workbenchSaveAs: "名前を付けて保存…", workbenchCopyPath: "パスをコピー", workbenchAddToChat: "チャットに追加", workbenchAddRelativePathToChat: "相対パスをチャットに追加", workbenchAddAbsolutePathToChat: "絶対パスをチャットに追加", workbenchSavedAs: "ファイルを別名で保存しました。", workbenchPathCopied: "パスをコピーしました。",
    workbenchUnsupported: "この形式はアプリ内プレビューに対応していません。", workbenchMediaUnsupported: "このシステムではこのメディアコーデックを再生できません。", workbenchCloseFile: "ファイルを閉じる",
    workbenchZoomIn: "拡大", workbenchZoomOut: "縮小", workbenchZoomReset: "ズームをリセット", workbenchNotebookEdit: "ノートブックを編集", workbenchNotebookPreview: "プレビューに戻る",
    workbenchMarkdownSearchLanguage: "言語を検索…", workbenchMarkdownCopyCode: "コードをコピー", workbenchMarkdownNoLanguage: "一致する言語はありません", workbenchMarkdownEditCode: "コードを編集", workbenchMarkdownHideCode: "コードを非表示", workbenchMarkdownPlaceholder: "ここに Markdown を入力…", workbenchMarkdownEditorInitFailed: "Markdown エディターを起動できず、ソース編集に切り替えました。",
    workbenchMarkdownBold: "太字", workbenchMarkdownItalic: "斜体", workbenchMarkdownInlineCode: "インラインコード", workbenchMarkdownLink: "リンク", workbenchMarkdownStrikethrough: "取り消し線", workbenchMarkdownLatex: "数式", workbenchMarkdownEditLink: "リンクを編集", workbenchMarkdownRemoveLink: "リンクを削除", workbenchMarkdownConfirmLink: "リンクを確定", workbenchMarkdownLinkPlaceholder: "リンク先を入力", workbenchMarkdownImageUpload: "画像をアップロード", workbenchMarkdownImageSuggestion: "画像を選択…", workbenchMarkdownImagePromptExpired: "画像の挿入位置が変わりました。もう一度 ![説明]( と入力してから画像を選択してください。", workbenchMarkdownImageSyntaxLabel: "画像の Markdown 構文", workbenchMarkdownImageApply: "適用", workbenchMarkdownImageSyntaxInvalid: "![説明](パス) の形式で入力してください。パスに空白がある場合は ![説明](<画像のパス>) と書けます。", workbenchMarkdownImageNodeMissing: "画像が変更または削除されています。もう一度画像をクリックしてください。", workbenchMarkdownCloseImageSyntax: "画像構文の表示を閉じる", workbenchMarkdownImageUnavailable: "Markdown の画像を読み込めません。ワークスペース内にファイルがあるか確認してください。",
    workbenchPreviewFailed: "ファイルをプレビューできませんでした。", workbenchDocumentLoading: "ドキュメントをレンダリング中…",
    workbenchNotebookKernel: "カーネル", workbenchNotebookMarkdownCell: "Markdown セル", workbenchNotebookCodeCell: "コードセル", workbenchNotebookRawCell: "Raw セル",
    workbenchNotebookOutputs: "出力", workbenchNotebookStdout: "標準出力", workbenchNotebookStderr: "標準エラー", workbenchNotebookImageOutput: "ノートブックの画像出力",
    workbenchNotebookEmpty: "このノートブックにセルはありません。", workbenchNotebookTruncated: "プレビューを快適に保つため、一部のセルまたは出力を省略しました。",
    workbenchNotebookAddMarkdown: "Markdown セルを追加", workbenchNotebookAddCode: "コードセルを追加", workbenchNotebookAddBelow: "下にセルを追加",
    workbenchNotebookEditCell: "セルを編集", workbenchNotebookDoneEditing: "編集を終了", workbenchNotebookDeleteCell: "セルを削除", workbenchNotebookMoveUp: "セルを上へ移動", workbenchNotebookMoveDown: "セルを下へ移動",
    workbenchNotebookKernelsLoading: "ローカルカーネルを検索中…", workbenchNotebookKernelsError: "カーネルを読み込めませんでした", workbenchNotebookNoKernels: "利用可能なカーネルがありません", workbenchNotebookKernelUnavailable: "現在のカーネルは利用できません", workbenchNotebookKernelHint: "カーネルの選択はノートブックに保存されます。セルの実行には対応する Jupyter 環境を使用してください。", workbenchNotebookLocal: "ローカル", workbenchNotebookKernelsRefresh: "カーネルを再読み込み",
    workbenchReadOnlyHint: "変更は選択したワークスペースフォルダー内のファイルに保存されます。", workbenchFileCount: "{count} 項目",
    viewerPrevious: "前へ", viewerNext: "次へ", viewerPage: "ページ", viewerOf: "/", viewerZoomIn: "拡大", viewerZoomOut: "縮小",
    viewerFitWidth: "幅に合わせる", viewerFitPage: "ページに合わせる", viewerSearch: "検索", viewerSearchPlaceholder: "テキストを検索…",
    viewerMatches: "件", viewerThumbnails: "サムネイル", viewerFullscreen: "全画面表示", viewerExitFullscreen: "全画面表示を終了",
    viewerDownload: "ダウンロード", viewerSheets: "シート", viewerSelectedRange: "選択範囲", viewerLoading: "読み込み中…",
    viewerClose: "閉じる", viewerNoMatches: "一致する項目はありません"
  }
};

type TranslationKey = keyof typeof messages["zh-CN"] | string;
interface I18nValue { language: AppLanguage; setLanguage: (language: AppLanguage) => void; t: (key: TranslationKey, values?: Record<string, string | number>) => string; }
const I18nContext = createContext<I18nValue | null>(null);

export function I18nProvider({ language, setLanguage, children }: Pick<I18nValue, "language" | "setLanguage"> & { children: ReactNode }) {
  const t = useCallback((key: TranslationKey, values: Record<string, string | number> = {}) => {
    const localized = { ...reasoningMessages[language], ...messages[language] } as Record<string, string>;
    const simplifiedChinese = messages["zh-CN"] as Record<string, string>;
    let value: string = composerMessages[language][key] ?? settingsMessages[language][key] ?? remoteWorkspaceMessages[language][key] ?? workspaceMcpMessages[language][key] ?? connectionMessages[language][key] ?? usageMessages[language][key] ?? capabilityMessages[language][key] ?? permissionMessages[language][key] ?? workbenchMessages[language][key] ?? mediaMessages[language][key] ?? terminalMessages[language][key] ?? polishedMessages[language][key] ?? featureMessages[language][key] ?? uiMessages[language][key] ?? extendedMessages[language][key] ?? localized[key] ?? composerMessages["zh-CN"][key] ?? settingsMessages["zh-CN"][key] ?? remoteWorkspaceMessages["zh-CN"][key] ?? workspaceMcpMessages["zh-CN"][key] ?? connectionMessages["zh-CN"][key] ?? usageMessages["zh-CN"][key] ?? capabilityMessages["zh-CN"][key] ?? permissionMessages["zh-CN"][key] ?? workbenchMessages["zh-CN"][key] ?? mediaMessages["zh-CN"][key] ?? terminalMessages["zh-CN"][key] ?? polishedMessages["zh-CN"][key] ?? featureMessages["zh-CN"][key] ?? uiMessages["zh-CN"][key] ?? extendedMessages["zh-CN"][key] ?? simplifiedChinese[key] ?? key;
    for (const [name, replacement] of Object.entries(values)) value = value.replaceAll(`{${name}}`, String(replacement));
    return value;
  }, [language]);
  return <I18nContext.Provider value={{ language, setLanguage, t }}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const value = useContext(I18nContext);
  if (!value) throw new Error("useI18n must be used inside I18nProvider");
  return value;
}
