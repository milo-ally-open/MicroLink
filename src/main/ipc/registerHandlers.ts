import { dialog, ipcMain, shell } from "electron";
import { IPC } from "../../shared/ipc";
import type { AgentRuntimePort } from "../../core/application/ports/AgentRuntimePort";
import type { DesktopRuntimePort } from "../desktop/DesktopRuntimePort";
import type { WorkspaceFileApplicationService } from "../../core/application/workspace/WorkspaceFileApplicationService";
import type { ApplicationDataApplicationService } from "../../core/application/state/ApplicationDataApplicationService";
import type { CoreService } from "../../core/CoreService";
import { requireAgentId, requireAttachmentUploadRequest, requireConversationId, requireFilePath, requireHarnessId, requirePersistedAppData, requireText, requireUploadChunk, requireUploadChunkIndex, requireUploadId, requireWorkspaceFolderIndex, requireWorkspaceId, requireWorkspaceWatchTargets } from "./validate";

const workspaceWatchStops = new Map<string, () => void>();

function workspaceWatchKey(webContentsId: number, subscriptionId: string): string {
  return `${webContentsId}:${subscriptionId}`;
}

/**
 * Maps the renderer API onto main-process application and runtime services.
 * Payload shapes are validated here before they cross the IPC boundary.
 */
const coreConnections = new Map<number, { id: string; stop: () => void }>();

export function registerIpcHandlers(core: CoreService, manager: AgentRuntimePort, desktop: DesktopRuntimePort, workspaceFiles: WorkspaceFileApplicationService, applicationData: ApplicationDataApplicationService): void {
  ipcMain.handle(IPC.coreConnect, (event, connectionId) => {
    if (typeof connectionId !== "string" || connectionId.length < 1 || connectionId.length > 128) throw new Error("Invalid Core connection ID.");
    coreConnections.get(event.sender.id)?.stop();
    const sender = event.sender;
    const stop = core.subscribe((envelope) => {
      if (!sender.isDestroyed()) sender.send(IPC.coreEvent, connectionId, envelope);
    });
    const connection = { id: connectionId, stop };
    coreConnections.set(sender.id, connection);
    sender.once("destroyed", () => {
      if (coreConnections.get(sender.id) !== connection) return;
      coreConnections.delete(sender.id);
      stop();
    });
    return core.getSnapshot();
  });
  ipcMain.handle(IPC.coreDisconnect, (event) => {
    coreConnections.get(event.sender.id)?.stop();
    coreConnections.delete(event.sender.id);
  });
  ipcMain.handle(IPC.loadAppData, () => applicationData.load());
  ipcMain.handle(IPC.saveAppData, (_event, data) => applicationData.save(requirePersistedAppData(data, "Invalid application state payload.")));
  ipcMain.handle(IPC.status, () => manager.getStatus());
  ipcMain.handle(IPC.extensionInventory, () => manager.getExtensionInventory());
  ipcMain.handle(IPC.prompt, (_event, request) => manager.prompt(request));
  ipcMain.handle(IPC.deleteConversation, (_event, roomId) => manager.deleteConversation(requireConversationId(roomId, "无效的对话删除请求。")));
  ipcMain.handle(IPC.cancel, (_event, roomId) => {
    manager.cancel(requireText(roomId, "无效会话 ID。"));
    return { cancelled: true };
  });
  ipcMain.handle(IPC.cancelAgent, (_event, roomId, agentId) => {
    manager.cancelAgent(requireConversationId(roomId, "无效 Agent 停止请求。"), requireAgentId(agentId, "无效 Agent 停止请求。"));
    return { cancelled: true };
  });
  ipcMain.handle(IPC.configureAgents, (_event, agents) => manager.configureAgents(agents));
  ipcMain.handle(IPC.configureHarnesses, (_event, harnesses) => manager.configureHarnesses(harnesses));
  ipcMain.handle(IPC.refreshHarnessInstallations, (_event, harnesses) => {
    if (harnesses === undefined) return manager.refreshHarnessInstallations();
    if (!Array.isArray(harnesses) || harnesses.length < 1 || harnesses.length > 2) throw new Error("Invalid Harness discovery request.");
    return manager.refreshHarnessInstallations(harnesses);
  });
  ipcMain.handle(IPC.testHarnessConfiguration, (_event, harness) => {
    if (!harness || typeof harness !== "object" || Array.isArray(harness)) throw new Error("无效的 Harness 连通测试请求。");
    return manager.testHarnessConfiguration(harness);
  });
  ipcMain.handle(IPC.chooseHarnessExecutable, async () => {
    // A harness installed outside PATH is a normal case; let the user point at it.
    const result = await dialog.showOpenDialog({ properties: ["openFile"] });
    return result.canceled || !result.filePaths.length ? null : result.filePaths[0];
  });
  ipcMain.handle(IPC.chooseHarnessDirectory, async () => {
    const result = await dialog.showOpenDialog({ properties: ["openDirectory", "createDirectory"] });
    return result.canceled || !result.filePaths.length ? null : result.filePaths[0];
  });
  ipcMain.handle(IPC.listAgentModels, (_event, agentId, modelOverride?: unknown) => {
    const id = requireAgentId(agentId, "无效的模型列表请求。");
    if (modelOverride !== undefined && (typeof modelOverride !== "string" || modelOverride.length > 180 || /[\r\n\0]/.test(modelOverride))) throw new Error("无效的模型列表请求。");
    return manager.listAgentModels(id, modelOverride);
  });
  ipcMain.handle(IPC.agentCapabilities, (_event, agentId) => manager.getAgentCapabilities(requireAgentId(agentId, "无效的能力查询请求。")));
  ipcMain.handle(IPC.authenticateAgent, (_event, agentId) => manager.authenticateAgent(requireAgentId(agentId, "无效的 Agent 认证请求。")));
  ipcMain.handle(IPC.authenticateHarness, (_event, harnessId) => manager.authenticateHarness(requireHarnessId(harnessId, "无效的 Harness 认证请求。")));
  ipcMain.handle(IPC.deepseekLoginStart, (_event, harnessId) => manager.startDeepSeekLogin(requireHarnessId(harnessId, "无效的 DeepSeek 登录请求。")));
  ipcMain.handle(IPC.deepseekLoginState, (_event, harnessId) => manager.getDeepSeekLoginState(requireHarnessId(harnessId, "无效的 DeepSeek 登录状态请求。")));
  ipcMain.handle(IPC.deepseekLoginCancel, (_event, harnessId) => manager.cancelDeepSeekLogin(requireHarnessId(harnessId, "无效的 DeepSeek 登录取消请求。")));
  ipcMain.handle(IPC.codexLoginStart, (_event, harnessId) => manager.startCodexLogin(requireHarnessId(harnessId, "无效的 Codex 登录请求。")));
  ipcMain.handle(IPC.codexLoginState, (_event, harnessId) => manager.getCodexLoginState(requireHarnessId(harnessId, "无效的 Codex 登录状态请求。")));
  ipcMain.handle(IPC.codexLoginCancel, (_event, harnessId) => manager.cancelCodexLogin(requireHarnessId(harnessId, "无效的 Codex 登录取消请求。")));
  ipcMain.handle(IPC.harnessUsage, (_event, harnessId) => manager.getHarnessUsage(requireHarnessId(harnessId, "Invalid Harness usage request.")));
  ipcMain.handle(IPC.deepSeekUsageApiKeyStatus, () => manager.hasDeepSeekUsageApiKey());
  ipcMain.handle(IPC.saveDeepSeekUsageApiKey, (_event, apiKey) => manager.saveDeepSeekUsageApiKey(requireText(apiKey, "Invalid API key.")));
  ipcMain.handle(IPC.openExternal, async (_event, value) => {
    let url: URL;
    try { url = new URL(requireText(value, "无效的登录地址。")); } catch { throw new Error("无效的登录地址。"); }
    if (url.protocol !== "https:") throw new Error("仅允许打开 HTTPS 登录地址。");
    await shell.openExternal(url.toString());
  });
  ipcMain.handle(IPC.chooseWorkspaceFolders, () => desktop.chooseWorkspaceFolders());
  ipcMain.handle(IPC.startAttachmentUpload, (_event, request) => manager.startAttachmentUpload(requireAttachmentUploadRequest(request, "Invalid attachment upload request.")));
  ipcMain.handle(IPC.writeAttachmentUploadChunk, (_event, uploadId, index, chunk) => manager.writeAttachmentUploadChunk(
    requireUploadId(uploadId, "Invalid attachment upload id."),
    requireUploadChunkIndex(index, "Invalid attachment upload chunk index."),
    requireUploadChunk(chunk, "Invalid attachment upload chunk.")
  ));
  ipcMain.handle(IPC.finishAttachmentUpload, (_event, uploadId) => manager.finishAttachmentUpload(requireUploadId(uploadId, "Invalid attachment upload id.")));
  ipcMain.handle(IPC.abortAttachmentUpload, (_event, uploadId) => manager.abortAttachmentUpload(requireUploadId(uploadId, "Invalid attachment upload id.")));
  ipcMain.handle(IPC.generatedImagePreview, (_event, imagePath) => desktop.generatedImagePreview(requireFilePath(imagePath, "无效的图片路径。")));
  ipcMain.handle(IPC.workspaceImagePreview, (_event, filePath) => desktop.workspaceImagePreview(requireFilePath(filePath, "无效的图片路径。")));
  ipcMain.handle(IPC.openWorkspacePath, (_event, filePath) => desktop.openWorkspacePath(requireFilePath(filePath, "无效的文件路径。")));
  ipcMain.handle(IPC.workspaceFilesList, (_event, workspaceId, folderIndex, relativePath) => {
    const id = requireWorkspaceId(workspaceId, "Invalid file workbench request.");
    const index = requireWorkspaceFolderIndex(folderIndex, "Invalid workspace folder selection.");
    if (relativePath !== undefined && (typeof relativePath !== "string" || relativePath.length > 4096)) throw new Error("Invalid workspace-relative path.");
    return workspaceFiles.listDirectory(id, index, relativePath ?? "");
  });
  ipcMain.handle(IPC.workspaceWatchStart, async (event, workspaceId, subscriptionId, targets) => {
    const id = requireWorkspaceId(workspaceId, "Invalid workspace watch request.");
    const subscription = requireText(subscriptionId, "Invalid workspace watch subscription.");
    if (subscription.length > 128) throw new Error("Invalid workspace watch subscription.");
    const watchTargets = requireWorkspaceWatchTargets(targets, "Invalid workspace watch targets.");
    const key = workspaceWatchKey(event.sender.id, subscription);
    workspaceWatchStops.get(key)?.();
    const stop = await workspaceFiles.watchWorkspace(id, key, watchTargets, (change) => {
      if (!event.sender.isDestroyed()) event.sender.send(IPC.workspaceFileChanged, subscription, change);
    });
    workspaceWatchStops.set(key, stop);
    event.sender.once("destroyed", () => {
      if (workspaceWatchStops.get(key) !== stop) return;
      workspaceWatchStops.delete(key);
      stop();
    });
  });
  ipcMain.handle(IPC.workspaceWatchStop, (event, subscriptionId) => {
    const subscription = requireText(subscriptionId, "Invalid workspace watch subscription.");
    const key = workspaceWatchKey(event.sender.id, subscription);
    workspaceWatchStops.get(key)?.();
    workspaceWatchStops.delete(key);
  });
  ipcMain.handle(IPC.workspaceTextCreate, (_event, workspaceId, folderIndex, relativeDirectory, fileName) => {
    if (typeof relativeDirectory !== "string" || relativeDirectory.length > 4096) throw new Error("Invalid workspace-relative path.");
    if (typeof fileName !== "string" || fileName.length > 180) throw new Error("Invalid text file name.");
    return workspaceFiles.createTextFile(
      requireWorkspaceId(workspaceId, "Invalid text file creation request."),
      requireWorkspaceFolderIndex(folderIndex, "Invalid workspace folder selection."),
      relativeDirectory,
      fileName
    );
  });
  ipcMain.handle(IPC.workspaceTextRead, (_event, workspaceId, folderIndex, relativePath) => workspaceFiles.readTextFile(
    requireWorkspaceId(workspaceId, "Invalid file editor request."),
    requireWorkspaceFolderIndex(folderIndex, "Invalid workspace folder selection."),
    requireFilePath(relativePath, "Invalid workspace-relative path.")
  ));
  ipcMain.handle(IPC.workspaceTextWrite, (_event, workspaceId, folderIndex, relativePath, content, expectedRevision, overwriteExternal) => {
    if (typeof content !== "string") throw new Error("Invalid editor content.");
    if (expectedRevision !== undefined && (typeof expectedRevision !== "string" || !/^[a-f0-9]{64}$/i.test(expectedRevision))) throw new Error("Invalid editor revision.");
    if (overwriteExternal !== undefined && typeof overwriteExternal !== "boolean") throw new Error("Invalid overwrite option.");
    return workspaceFiles.writeTextFile(
      requireWorkspaceId(workspaceId, "Invalid file save request."),
      requireWorkspaceFolderIndex(folderIndex, "Invalid workspace folder selection."),
      requireFilePath(relativePath, "Invalid workspace-relative path."),
      content,
      expectedRevision,
      overwriteExternal ?? false
    );
  });
  ipcMain.handle(IPC.workspaceFilePreview, (_event, workspaceId, folderIndex, relativePath) => workspaceFiles.previewFile(
    requireWorkspaceId(workspaceId, "Invalid file preview request."),
    requireWorkspaceFolderIndex(folderIndex, "Invalid workspace folder selection."),
    requireFilePath(relativePath, "Invalid workspace-relative path.")
  ));
  ipcMain.handle(IPC.workspaceNotebookKernels, () => workspaceFiles.listNotebookKernels());
  ipcMain.handle(IPC.workspaceMarkdownImageImport, (_event, workspaceId, folderIndex, markdownPath, fileName, content) => {
    if (typeof fileName !== "string" || fileName.length > 260 || !(content instanceof Uint8Array)) throw new Error("Invalid Markdown image upload.");
    return workspaceFiles.importMarkdownImage(
      requireWorkspaceId(workspaceId, "Invalid Markdown image upload."),
      requireWorkspaceFolderIndex(folderIndex, "Invalid workspace folder selection."),
      requireFilePath(markdownPath, "Invalid Markdown file path."),
      fileName,
      content
    );
  });
  ipcMain.handle(IPC.workspaceMarkdownImagePreview, (_event, workspaceId, folderIndex, markdownPath, imageSource) => {
    if (typeof imageSource !== "string" || imageSource.length > 4096) throw new Error("Invalid Markdown image path.");
    return workspaceFiles.previewMarkdownImage(
      requireWorkspaceId(workspaceId, "Invalid Markdown image preview request."),
      requireWorkspaceFolderIndex(folderIndex, "Invalid workspace folder selection."),
      requireFilePath(markdownPath, "Invalid Markdown file path."),
      imageSource
    );
  });
  ipcMain.handle(IPC.workspaceFileOpen, (_event, workspaceId, folderIndex, relativePath) => workspaceFiles.openFile(
    requireWorkspaceId(workspaceId, "Invalid file open request."),
    requireWorkspaceFolderIndex(folderIndex, "Invalid workspace folder selection."),
    requireFilePath(relativePath, "Invalid workspace-relative path.")
  ));
  ipcMain.handle(IPC.copyGeneratedImage, (_event, imagePath) => desktop.copyGeneratedImageToClipboard(requireFilePath(imagePath, "Invalid image copy request.")));
  ipcMain.handle(IPC.startCommunication, () => manager.startCommunication());
  ipcMain.handle(IPC.respondPermission, (_event, approvalId, optionId) => {
    manager.answerPermission(requireText(approvalId, "权限回复格式无效。"), requireText(optionId, "权限回复格式无效。"));
  });
  ipcMain.handle(IPC.answerQuestion, (_event, questionId, action, answer) => {
    if (action !== "accept" && action !== "cancel") throw new Error("无效的回答操作。");
    if (answer !== undefined && typeof answer !== "string") throw new Error("无效的回答内容。");
    manager.answerQuestion(requireText(questionId, "无效的提问 ID。"), action, answer);
  });
}
