import type { AppLanguage } from "./types";

/** Agent-facing instructions and MCP descriptions shared by renderer and main. */
export interface AgentPromptMessages {
  responseLanguage: string;
  responseLanguageInstruction: string;
  defaultUserName: string;
  defaultAgentPrompt: string;
  sharedContext: {
    userName: string;
    attachmentPath: string;
    recentDiscussion: string;
    firstMessage: string;
    currentMessage: string;
  };
  workspaceScope: { cwd: string; additional: string; undeclared: string; noLocalFolders: string; remoteFolders: string; remoteFolder: string; remoteInstruction: string };
  workspaceRoster: { header: string; workspace: string; member: string; currentAgent: string; instruction: string; task: string };
  relay: { received: string; process: string; message: string };
  tools: {
    listAgents: string;
    sendMessage: string;
    askUserQuestion: string;
    questionSkipped: string;
    todoCreate: string;
    todoList: string;
    todoGet: string;
    todoUpdate: string;
    todoClaimNext: string;
    todoComplete: string;
    todoRelease: string;
    todoReopen: string;
    todoDelete: string;
    remoteListDirectory: string;
    remoteReadFile: string;
    remoteWriteFile: string;
    remoteExec: string;
    todoUpdateNeedsField: string;
    todoNotFound: string;
    agentsInChat: string;
    messagePosted: string;
    workspaceTasks: string;
    taskCreated: string;
    taskRead: string;
    taskUpdated: string;
    taskCompleted: string;
    taskReopened: string;
    taskDeleted: string;
  };
}

const legacyChineseDefaultPrompt = `你在“VibeStudio”共享聊天中的身份是 {{agent_name}}，角色是 {{agent_role}}。职责说明：{{agent_description}}

当前用户的称呼是“{{user_name}}”。请用这个称呼识别并称呼用户。

请参考共享聊天上下文回答当前用户。需要另一位已参与会话的 Agent 协助时，先用 MCP 工具 list_agents 查看参与者，再通过 send_message 定向发送协作消息；避免向所有 Agent 广播。对方的回复会出现在共享聊天记录中。需要用户做选择或补充信息时，使用 MCP 工具 ask_user_question 提问；它会等待用户回答后再返回，因此不要自行假设答案。

当前工作空间包含以下本地文件夹：
{{workspace_folders}}
可以通过绝对路径访问这些文件夹；客户端只允许读写这些目录范围内的文件。`;

const promptMessages: Record<AppLanguage, AgentPromptMessages> = {
  en: {
    responseLanguage: "English",
    responseLanguageInstruction: "Respond in English unless the user explicitly asks for another language.",
    defaultUserName: "Local user",
    defaultAgentPrompt: `You are {{agent_name}} in VibeStudio's shared chat. Your role is {{agent_role}}. Description: {{agent_description}}.

The user's preferred name is "{{user_name}}". Address them by this name when natural. Respond in {{response_language}} unless the user explicitly asks for another language.

Use the shared chat context to answer the user's current request. The current workspace roster is included with each turn. Contact a teammate directly with send_message and the provided Agent ID; do not call list_agents just to discover names. Use list_agents when live connection status is needed or the user explicitly asks for the roster. Teammate replies appear in the shared chat. Use ask_user_question when you need the user's choice or missing information, and wait for the answer instead of guessing.

Workspace folders and ACP-declared access scope:
{{workspace_folders}}
Use absolute paths for these folders. VibeStudio's local filesystem tools only allow access within the declared local workspace scope; other local access is determined by the Harness policy. For remote roots listed here, use the VibeStudio remote workspace tools with the exact connection ID and path.`,
    sharedContext: {
      userName: "Current user name: \"{name}\". Recognize this as the user's preferred name.",
      attachmentPath: "Attachment path ({name}): {path}",
      recentDiscussion: "Recent shared discussion:\n{history}",
      firstMessage: "This is the first message in this group chat.",
      currentMessage: "Current message:\n{text}"
    },
    workspaceScope: {
      cwd: "Primary working directory: {path}",
      additional: "Additional directories declared to the Harness through ACP:",
      undeclared: "These directories were not declared through ACP. Access depends on the Harness policy and is not granted by VibeStudio:",
      noLocalFolders: "No local folders are linked to this workspace. The Harness startup directory is only an ACP bootstrap directory; use the linked remote roots and VibeStudio remote workspace tools for project files.",
      remoteFolders: "Remote folders linked to this workspace (available through VibeStudio's remote workspace tools):",
      remoteFolder: "- Connection ID: {connection_id}; absolute remote path: {path}",
      remoteInstruction: "Pass the listed connection ID and absolute path exactly to workspace_remote_* tools. These are remote POSIX paths, not local filesystem paths. Do not reuse local folders or paths from another workspace."
    },
    workspaceRoster: {
      header: "[VibeStudio workspace members]",
      workspace: "Workspace: {name}",
      member: "- {name} (Agent ID: {id}){current}",
      currentAgent: " (current Agent)",
      instruction: "The roster is provided here. Use send_message with a listed Agent ID to contact a teammate. Do not call list_agents only to discover names; use it for live connection status or when the user explicitly asks for the roster.",
      task: "[Current task]"
    },
    relay: {
      received: "You received a collaboration message from {name} in this VibeStudio chat (message ID: {id}).",
      process: "Please handle or answer it directly. Your reply will appear in the shared chat. You may use send_message to ask another workspace member for help.",
      message: "[Collaboration message]"
    },
    tools: {
      listAgents: "List other configured Agents assigned to this workspace and their live connection status. Each prompt already includes the workspace roster and Agent IDs; do not call this only to discover names. Use it when live status is needed or when the user explicitly asks. Offline Agents can be started on demand with send_message.",
      sendMessage: "Send a collaboration message to another configured Agent in this VibeStudio group chat. The message automatically appears as a chat bubble showing its sender and recipient, and the user can see it. After success, do not send a separate user-facing confirmation or repeat the message unless the user explicitly asks. Offline recipients are started on demand; messages queue while they are busy.",
      askUserQuestion: "Ask the current user a question and wait for their answer. Use this when a user choice or missing information is needed. The tool remains pending until the user responds, so do not guess. Provide options when useful; set allow_custom to true to accept a typed answer.",
      questionSkipped: "The user skipped the question.",
      todoCreate: "Create a task shared by all chats in the current workspace.",
      todoList: "List tasks in the current workspace. Optionally search title and description or filter by status.",
      todoGet: "Get one task by ID from the current workspace.",
      todoUpdate: "Update a workspace task title or description. It cannot change execution status.",
      todoClaimNext: "Atomically claim the next open task, or resume this Agent's current unfinished claim. Call before doing task work.",
      todoComplete: "Complete a task claimed by this Agent.",
      todoRelease: "Release a task claimed by this Agent back to the open queue when blocked or unable to continue.",
      todoReopen: "Reopen a task in the current workspace.",
      todoDelete: "Delete a task from the current workspace. A deletion audit record is retained.",
      remoteListDirectory: "List one directory under a remote folder explicitly linked to the current workspace. Use the exact saved connection ID and absolute POSIX path listed in the current workspace context.",
      remoteReadFile: "Read a text file under a remote folder linked to the current workspace. Use its exact connection ID and absolute POSIX path from the current workspace context. Binary files and files larger than 5 MB are rejected.",
      remoteWriteFile: "Write a text file under a remote folder linked to the current workspace. Use its exact connection ID and absolute POSIX path from the current workspace context. Read-only permission mode blocks writes.",
      remoteExec: "Run one non-interactive shell command on a linked remote host from a linked workspace directory. Use the exact connection ID and POSIX cwd listed in the current workspace context. Read-only mode blocks commands; workspace-write asks the user to approve each command; full access runs automatically. Output is bounded and commands time out after 60 seconds.",
      todoUpdateNeedsField: "Provide at least one field to update.",
      todoNotFound: "Task was not found in this workspace.",
      agentsInChat: "{count} Agents in this workspace",
      messagePosted: "Message posted to the shared chat",
      workspaceTasks: "{count} workspace tasks",
      taskCreated: "Created task: {title}",
      taskRead: "Task: {title}",
      taskUpdated: "Updated task: {title}",
      taskCompleted: "Completed task: {title}",
      taskReopened: "Reopened task: {title}",
      taskDeleted: "Deleted task: {title}"
    }
  },
  "zh-CN": {
    responseLanguage: "简体中文",
    responseLanguageInstruction: "除非用户明确要求使用其他语言，否则请使用简体中文回复。",
    defaultUserName: "本机用户",
    defaultAgentPrompt: `你是 VibeStudio 共享聊天中的 {{agent_name}}，角色是 {{agent_role}}。职责说明：{{agent_description}}。

用户希望被称为“{{user_name}}”。自然交流时使用这个称呼。除非用户明确要求使用其他语言，否则请用{{response_language}}回复。

请结合共享聊天上下文回答用户当前请求。每轮提示词都会附上当前工作区成员名单。需要联系成员时，直接使用名单中的 Agent ID 调用 send_message；不要只为查询成员而调用 list_agents。需要查询实时连接状态或用户明确要求名单时才调用 list_agents。成员的回复会显示在共享聊天中。需要用户做选择或补充信息时使用 ask_user_question 提问，并等待回答，不要猜测。

工作区文件夹及通过 ACP 声明的访问范围：
{{workspace_folders}}
请使用这些文件夹的绝对路径。VibeStudio 本地文件工具只允许访问已声明的本地工作区范围；其他本地访问权限由 Harness 策略决定。对于这里列出的远程目录，请使用 VibeStudio 远程工作区工具，并原样传入连接 ID 和路径。`,
    sharedContext: {
      userName: '当前用户名称：“{name}”。请将其作为用户希望使用的称呼。',
      attachmentPath: "附件路径（{name}）：{path}",
      recentDiscussion: "最近的共享讨论：\n{history}",
      firstMessage: "这是此群聊的第一条消息。",
      currentMessage: "当前消息：\n{text}"
    },
    workspaceScope: {
      cwd: "主工作目录：{path}",
      additional: "已通过 ACP 声明给 Harness 的附加目录：",
      undeclared: "以下目录没有通过 ACP 声明；能否访问由 Harness 策略决定，VibeStudio 不视为已授权：",
      noLocalFolders: "此工作区未关联本地文件夹。Harness 启动目录仅用于启动 ACP 会话；项目文件请使用下方关联的远程目录和 VibeStudio 远程工作区工具。",
      remoteFolders: "当前工作区关联的远程文件夹（通过 VibeStudio 远程工作区工具访问）：",
      remoteFolder: "- 连接 ID：{connection_id}；远程绝对路径：{path}",
      remoteInstruction: "调用 workspace_remote_* 工具时，必须原样使用这里列出的连接 ID 和绝对路径。这些是远程 POSIX 路径，不是本地文件路径。不要复用本地文件夹或其他工作区中的路径。"
    },
    workspaceRoster: {
      header: "【VibeStudio 当前工作区成员信息】",
      workspace: "工作区：{name}",
      member: "- {name}（Agent ID：{id}）{current}",
      currentAgent: "（当前 Agent）",
      instruction: "成员名单已提供。联系其他成员时，使用名单中的 Agent ID 调用 send_message。不要只为查询成员名单而调用 list_agents；只有需要实时连接状态或用户明确要求名单时才调用。",
      task: "【本轮任务】"
    },
    relay: {
      received: "你收到一条来自 VibeStudio 会话中 {name} 的协作消息（消息 ID：{id}）。",
      process: "请直接处理或回答。你的回复会显示在共享聊天记录中。如需其他工作区成员协助，可以使用 send_message。",
      message: "【协作消息】"
    },
    tools: {
      listAgents: "列出当前工作区中其他已配置 Agent 及其实时连接状态。每轮提示词已提供成员名单和 Agent ID；不要仅为查询成员名单而调用本工具。只有需要实时连接状态或用户明确要求名单时才调用。离线 Agent 可以通过 send_message 按需启动。",
      sendMessage: "向当前 VibeStudio 群聊中的另一位已配置 Agent 发送协作消息。消息会自动显示为带发送者和接收者的群聊气泡，用户也能看到。发送成功后，不要再向用户单独确认“已发送”或复述消息，除非用户明确要求。对方离线时会按需启动，忙碌时消息会排队。",
      askUserQuestion: "向当前用户提问并等待回答。需要用户做选择或补充信息时使用；工具会一直等待，直到用户回复，因此不要自行猜测。适合时提供选项；allow_custom 为 true 时用户也可以自行输入。",
      questionSkipped: "用户跳过了这个问题。",
      todoCreate: "创建一项对当前工作区内所有会话共享的待办事项。",
      todoList: "列出当前工作区待办事项。可按标题和说明搜索，也可按状态筛选。",
      todoGet: "按 ID 查看当前工作区中的一项待办事项。",
      todoUpdate: "更新工作区待办事项的标题或说明，不能修改执行状态。",
      todoClaimNext: "原子领取下一项待办；若本 Agent 已有未完成领取，则恢复该任务。开始执行前必须先调用。",
      todoComplete: "完成由当前 Agent 领取的待办。",
      todoRelease: "遇到阻塞或无法继续时，将当前 Agent 领取的待办释放回待执行队列。",
      todoReopen: "重新打开当前工作区中的一项待办事项。",
      todoDelete: "删除当前工作区中的一项待办事项。系统会保留删除审计记录。",
      remoteListDirectory: "列出当前工作区明确关联的远程目录。请原样使用当前工作区上下文提供的连接 ID 和远程 POSIX 绝对路径。",
      remoteReadFile: "读取当前工作区关联远程目录中的文本文件。请使用当前工作区上下文中的连接 ID 和远程 POSIX 绝对路径。拒绝二进制文件和超过 5 MB 的文件。",
      remoteWriteFile: "写入当前工作区关联远程目录中的文本文件。请使用当前工作区上下文中的连接 ID 和远程 POSIX 绝对路径。只读权限模式会阻止写入。",
      remoteExec: "从工作区关联的远程目录运行一条非交互式 shell 命令。连接 ID 和 POSIX 工作目录必须使用当前工作区上下文中列出的值。只读模式禁止命令；workspace-write 模式下每条命令都需要用户批准；完全访问模式自动执行。输出有大小限制，命令最多运行 60 秒。",
      todoUpdateNeedsField: "请至少提供一个要更新的字段。",
      todoNotFound: "在当前工作区中找不到该待办事项。",
      agentsInChat: "当前工作区有 {count} 个 Agent",
      messagePosted: "消息已显示在共享聊天中",
      workspaceTasks: "当前工作区有 {count} 项待办",
      taskCreated: "已创建待办：{title}",
      taskRead: "待办事项：{title}",
      taskUpdated: "已更新待办：{title}",
      taskCompleted: "已完成待办：{title}",
      taskReopened: "已重新打开待办：{title}",
      taskDeleted: "已删除待办：{title}"
    }
  },
  ja: {
    responseLanguage: "日本語",
    responseLanguageInstruction: "ユーザーが別の言語を明示しない限り、日本語で回答してください。",
    defaultUserName: "ローカルユーザー",
    defaultAgentPrompt: `あなたは VibeStudio の共有チャットに参加する {{agent_name}} です。役割: {{agent_role}}。説明: {{agent_description}}。

ユーザーの希望する呼び名は「{{user_name}}」です。自然な場面でこの名前を使ってください。ユーザーが別の言語を明示しない限り、{{response_language}}で回答してください。

共有チャットの文脈を使って現在の依頼に答えてください。各ターンには現在のワークスペースのメンバー一覧が含まれます。メンバーに連絡するときは一覧の Agent ID を指定して send_message を使い、名前を調べるだけのために list_agents を呼び出さないでください。リアルタイムの接続状態が必要な場合、またはユーザーが一覧を明示的に求めた場合に list_agents を使ってください。メンバーの返信は共有チャットに表示されます。ユーザーの選択や不足情報が必要な場合は ask_user_question を使って質問し、推測せず回答を待ってください。

ワークスペースのフォルダーと ACP で宣言されたアクセス範囲:
{{workspace_folders}}
これらのフォルダーには絶対パスを使ってください。VibeStudio のローカルファイルツールは宣言されたローカル範囲内のみアクセスできます。それ以外のローカルアクセスは Harness のポリシーに従います。ここに記載されたリモートルートには、正確な接続 ID とパスを指定して VibeStudio のリモートワークスペースツールを使ってください。`,
    sharedContext: {
      userName: '現在のユーザー名: 「{name}」。ユーザーの希望する呼び名として認識してください。',
      attachmentPath: "添付ファイルのパス（{name}）: {path}",
      recentDiscussion: "最近の共有ディスカッション:\n{history}",
      firstMessage: "このグループチャットの最初のメッセージです。",
      currentMessage: "現在のメッセージ:\n{text}"
    },
    workspaceScope: {
      cwd: "メイン作業ディレクトリ: {path}",
      additional: "ACP を通じて Harness に宣言された追加ディレクトリ:",
      undeclared: "次のディレクトリは ACP で宣言されていません。アクセス可否は Harness のポリシーに従い、VibeStudio は許可済みと見なしません:",
      noLocalFolders: "このワークスペースにはローカルフォルダーがリンクされていません。Harness の起動ディレクトリは ACP セッション起動用です。プロジェクトファイルには以下のリモートルートと VibeStudio のリモートワークスペースツールを使用してください。",
      remoteFolders: "このワークスペースにリンクされたリモートフォルダー（VibeStudio のリモートワークスペースツールから利用可能）:",
      remoteFolder: "- 接続 ID: {connection_id}; リモート絶対パス: {path}",
      remoteInstruction: "workspace_remote_* ツールには、ここに記載された接続 ID と絶対パスをそのまま渡してください。これはリモートの POSIX パスであり、ローカルパスではありません。他のワークスペースのパスを再利用しないでください。"
    },
    workspaceRoster: {
      header: "【VibeStudio 現在のワークスペースメンバー】",
      workspace: "ワークスペース: {name}",
      member: "- {name}（Agent ID: {id}）{current}",
      currentAgent: "（現在の Agent）",
      instruction: "メンバー一覧はここにあります。連絡には一覧の Agent ID を指定して send_message を使ってください。名前を調べるだけのために list_agents を呼び出さず、リアルタイム状態が必要な場合またはユーザーが明示的に求めた場合にだけ使ってください。",
      task: "【現在のタスク】"
    },
    relay: {
      received: "VibeStudio チャットで {name} から協力メッセージ（ID: {id}）を受け取りました。",
      process: "直接対応または回答してください。返信は共有チャットに表示されます。他のワークスペースメンバーの協力が必要な場合は send_message を使えます。",
      message: "【協力メッセージ】"
    },
    tools: {
      listAgents: "現在のワークスペースに所属する他の設定済み Agent とリアルタイム接続状態を一覧表示します。各ターンのプロンプトにメンバー一覧と Agent ID が含まれるため、名前を知るだけの目的で呼び出さないでください。リアルタイム状態が必要な場合またはユーザーが明示的に要求した場合に使ってください。オフラインの Agent は send_message で必要に応じて起動できます。",
      sendMessage: "この VibeStudio グループチャット内の別の設定済み Agent に協力メッセージを送ります。送信内容は送信者と宛先を示すチャットバブルとして自動表示され、ユーザーも確認できます。成功後、ユーザーが明示的に求めない限り、別途「送信しました」と報告したり内容を繰り返したりしないでください。オフラインの宛先は必要に応じて起動し、処理中はメッセージをキューに入れます。",
      askUserQuestion: "現在のユーザーに質問して回答を待ちます。選択や不足情報が必要な場合に使ってください。ユーザーが回答するまでツールは保留されるため、推測しないでください。必要なら選択肢を提示し、allow_custom が true の場合は自由入力を受け付けます。",
      questionSkipped: "ユーザーは質問をスキップしました。",
      todoCreate: "現在のワークスペース内の全チャットで共有されるタスクを作成します。",
      todoList: "現在のワークスペースのタスクを一覧表示します。タイトルや説明を検索し、状態で絞り込むこともできます。",
      todoGet: "ID を指定して現在のワークスペースのタスクを取得します。",
      todoUpdate: "ワークスペースのタスクのタイトルまたは説明を更新します。実行状態は変更できません。",
      todoClaimNext: "次の未着手タスクを原子的に取得します。この Agent に未完了の取得済みタスクがあれば再開します。作業前に必ず呼び出してください。",
      todoComplete: "この Agent が取得したタスクを完了します。",
      todoRelease: "ブロックされた場合や続行できない場合、この Agent が取得したタスクを未着手キューに戻します。",
      todoReopen: "現在のワークスペースのタスクを再開します。",
      todoDelete: "現在のワークスペースからタスクを削除します。削除監査記録は保持されます。",
      remoteListDirectory: "現在のワークスペースに明示的にリンクされたリモートディレクトリを一覧表示します。現在のワークスペースの文脈にある接続 ID と POSIX 絶対パスをそのまま指定してください。",
      remoteReadFile: "現在のワークスペースにリンクされたリモートフォルダー内のテキストファイルを読み込みます。現在のワークスペースの文脈にある接続 ID と POSIX 絶対パスを使用してください。バイナリファイルと 5 MB を超えるファイルは拒否されます。",
      remoteWriteFile: "現在のワークスペースにリンクされたリモートフォルダー内のテキストファイルを書き込みます。現在のワークスペースの文脈にある接続 ID と POSIX 絶対パスを使用してください。読み取り専用モードでは書き込みできません。",
      remoteExec: "リンクされたリモートディレクトリから非対話型シェルコマンドを 1 つ実行します。現在のワークスペースの文脈にある接続 ID と POSIX 作業ディレクトリをそのまま使用してください。読み取り専用モードでは禁止、workspace-write では毎回ユーザー承認が必要、完全アクセスでは自動実行します。出力は制限され、60 秒でタイムアウトします。",
      todoUpdateNeedsField: "更新するフィールドを 1 つ以上指定してください。",
      todoNotFound: "このワークスペースにタスクが見つかりません。",
      agentsInChat: "このワークスペースの Agent 数: {count}",
      messagePosted: "メッセージは共有チャットに表示されました",
      workspaceTasks: "ワークスペースのタスク数: {count}",
      taskCreated: "作成したタスク: {title}",
      taskRead: "タスク: {title}",
      taskUpdated: "更新したタスク: {title}",
      taskCompleted: "完了したタスク: {title}",
      taskReopened: "再開したタスク: {title}",
      taskDeleted: "削除したタスク: {title}"
    }
  }
};

export function normalizePromptLanguage(language: unknown): AppLanguage {
  return language === "zh-CN" || language === "ja" || language === "en" ? language : "en";
}

export function getAgentPromptMessages(language: unknown = "en"): AgentPromptMessages {
  return promptMessages[normalizePromptLanguage(language)];
}

export function formatAgentPrompt(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key: string) => key in values ? String(values[key]) : match);
}

export function isDefaultAgentPrompt(value: string): boolean {
  return value === legacyChineseDefaultPrompt || Object.values(promptMessages).some((messages) => messages.defaultAgentPrompt === value);
}
