import { dialog, ipcMain, shell } from "electron";
import { IPC } from "../../shared/ipc";
import type { AcpManager } from "../services/acp/AcpManager";
import { requireAgentId, requireConversationId, requireFilePath, requireHarnessId, requireText } from "./validate";

/**
 * Maps the renderer API onto the manager. Payload shapes are validated here so
 * no service has to guard against a malformed IPC call, and the manager can
 * assume the ids it receives are well-formed.
 */
export function registerIpcHandlers(manager: AcpManager): void {
  ipcMain.handle(IPC.loadAppData, () => manager.loadAppData());
  ipcMain.handle(IPC.saveAppData, (_event, data) => manager.saveAppData(data));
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
  ipcMain.handle(IPC.chooseWorkspaceFolders, () => manager.chooseWorkspaceFolders());
  ipcMain.handle(IPC.startAttachmentUpload, (_event, request) => manager.startAttachmentUpload(request));
  ipcMain.handle(IPC.writeAttachmentUploadChunk, (_event, uploadId: string, index: number, chunk: Uint8Array) => manager.writeAttachmentUploadChunk(uploadId, index, chunk));
  ipcMain.handle(IPC.finishAttachmentUpload, (_event, uploadId: string) => manager.finishAttachmentUpload(uploadId));
  ipcMain.handle(IPC.abortAttachmentUpload, (_event, uploadId: string) => manager.abortAttachmentUpload(uploadId));
  ipcMain.handle(IPC.generatedImagePreview, (_event, imagePath) => manager.generatedImagePreview(requireFilePath(imagePath, "无效的图片路径。")));
  ipcMain.handle(IPC.workspaceImagePreview, (_event, filePath) => manager.workspaceImagePreview(requireFilePath(filePath, "无效的图片路径。")));
  ipcMain.handle(IPC.openWorkspacePath, (_event, filePath) => manager.openWorkspacePath(requireFilePath(filePath, "无效的文件路径。")));
  ipcMain.handle(IPC.copyGeneratedImage, (_event, imagePath) => manager.copyGeneratedImageToClipboard(requireFilePath(imagePath, "Invalid image copy request.")));
  ipcMain.handle(IPC.startCommunication, () => manager.startCommunication());
  ipcMain.handle(IPC.respondPermission, (_event, approvalId, optionId) => {
    manager.answerPermission(requireText(approvalId, "权限回复格式无效。"), requireText(optionId, "权限回复格式无效。"));
  });
  ipcMain.handle(IPC.respondElicitation, (_event, requestId, action, content) => {
    if (!["accept", "decline", "cancel"].includes(action)) throw new Error("无效的表单回复。");
    if (content !== undefined && (!content || typeof content !== "object" || Array.isArray(content))) throw new Error("无效的表单答案。");
    manager.answerElicitation(requireText(requestId, "无效的表单请求 ID。"), action, content);
  });
}
