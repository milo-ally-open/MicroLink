import { dialog, ipcMain, shell } from "electron";
import { IPC } from "../../shared/ipc";
import type { HarnessId } from "../../shared/types";
import type { AcpManager } from "../services/acp/AcpManager";

export function registerIpcHandlers(manager: AcpManager): void {
  ipcMain.handle(IPC.loadAppData, () => manager.loadAppData());
  ipcMain.handle(IPC.saveAppData, (_event, data) => manager.saveAppData(data));
  ipcMain.handle(IPC.status, () => manager.getStatus());
  ipcMain.handle(IPC.extensionInventory, () => manager.getExtensionInventory());
  ipcMain.handle(IPC.prompt, (_event, request) => manager.prompt(request));
  ipcMain.handle(IPC.deleteConversation, (_event, roomId: string) => {
    if (typeof roomId !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(roomId)) throw new Error("无效的对话删除请求。");
    manager.deleteConversation(roomId);
  });
  ipcMain.handle(IPC.cancel, (_event, roomId: string) => {
    if (typeof roomId !== "string") throw new Error("无效会话 ID。");
    manager.cancel(roomId);
    return { cancelled: true };
  });
  ipcMain.handle(IPC.cancelAgent, (_event, roomId: string, agentId: string) => {
    if (typeof roomId !== "string" || typeof agentId !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(agentId)) throw new Error("无效 Agent 停止请求。");
    manager.cancelAgent(roomId, agentId);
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
  ipcMain.handle(IPC.listAgentModels, (_event, agentId: string, modelOverride?: string) => {
    if (typeof agentId !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(agentId)) throw new Error("无效的模型列表请求。");
    if (modelOverride !== undefined && (typeof modelOverride !== "string" || modelOverride.length > 180 || /[\r\n\0]/.test(modelOverride))) throw new Error("无效的模型列表请求。");
    return manager.listAgentModels(agentId, modelOverride);
  });
  ipcMain.handle(IPC.agentCapabilities, (_event, agentId: string) => {
    if (typeof agentId !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(agentId)) throw new Error("无效的能力查询请求。");
    return manager.getAgentCapabilities(agentId);
  });
  ipcMain.handle(IPC.authenticateAgent, (_event, agentId: string) => {
    if (typeof agentId !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(agentId)) throw new Error("无效的 Agent 认证请求。");
    return manager.authenticateAgent(agentId);
  });
  ipcMain.handle(IPC.authenticateHarness, (_event, harnessId: HarnessId) => {
    if (typeof harnessId !== "string" || !/^[a-zA-Z0-9_-]{1,40}$/.test(harnessId)) throw new Error("无效的 Harness 认证请求。");
    return manager.authenticateHarness(harnessId);
  });
  ipcMain.handle(IPC.deepseekLoginStart, (_event, harnessId: HarnessId) => {
    if (typeof harnessId !== "string" || !/^[a-zA-Z0-9_-]{1,40}$/.test(harnessId)) throw new Error("无效的 DeepSeek 登录请求。");
    return manager.startDeepSeekLogin(harnessId);
  });
  ipcMain.handle(IPC.deepseekLoginState, (_event, harnessId: HarnessId) => {
    if (typeof harnessId !== "string" || !/^[a-zA-Z0-9_-]{1,40}$/.test(harnessId)) throw new Error("无效的 DeepSeek 登录状态请求。");
    return manager.getDeepSeekLoginState(harnessId);
  });
  ipcMain.handle(IPC.deepseekLoginCancel, (_event, harnessId: HarnessId) => {
    if (typeof harnessId !== "string" || !/^[a-zA-Z0-9_-]{1,40}$/.test(harnessId)) throw new Error("无效的 DeepSeek 登录取消请求。");
    manager.cancelDeepSeekLogin(harnessId);
  });
  ipcMain.handle(IPC.codexLoginStart, (_event, harnessId: HarnessId) => {
    if (typeof harnessId !== "string" || !/^[a-zA-Z0-9_-]{1,40}$/.test(harnessId)) throw new Error("无效的 Codex 登录请求。");
    return manager.startCodexLogin(harnessId);
  });
  ipcMain.handle(IPC.codexLoginState, (_event, harnessId: HarnessId) => {
    if (typeof harnessId !== "string" || !/^[a-zA-Z0-9_-]{1,40}$/.test(harnessId)) throw new Error("无效的 Codex 登录状态请求。");
    return manager.getCodexLoginState(harnessId);
  });
  ipcMain.handle(IPC.codexLoginCancel, (_event, harnessId: HarnessId) => {
    if (typeof harnessId !== "string" || !/^[a-zA-Z0-9_-]{1,40}$/.test(harnessId)) throw new Error("无效的 Codex 登录取消请求。");
    manager.cancelCodexLogin(harnessId);
  });
  ipcMain.handle(IPC.harnessUsage, (_event, harnessId: HarnessId) => {
    if (typeof harnessId !== "string" || !/^[a-zA-Z0-9_-]{1,40}$/.test(harnessId)) throw new Error("Invalid Harness usage request.");
    return manager.getHarnessUsage(harnessId);
  });
  ipcMain.handle(IPC.deepSeekUsageApiKeyStatus, () => manager.hasDeepSeekUsageApiKey());
  ipcMain.handle(IPC.saveDeepSeekUsageApiKey, (_event, apiKey: string) => {
    if (typeof apiKey !== "string") throw new Error("Invalid API key.");
    return manager.saveDeepSeekUsageApiKey(apiKey);
  });
  ipcMain.handle(IPC.openExternal, async (_event, value: string) => {
    if (typeof value !== "string") throw new Error("无效的登录地址。");
    let url: URL;
    try { url = new URL(value); } catch { throw new Error("无效的登录地址。"); }
    if (url.protocol !== "https:") throw new Error("仅允许打开 HTTPS 登录地址。");
    await shell.openExternal(url.toString());
  });
  ipcMain.handle(IPC.chooseWorkspaceFolders, () => manager.chooseWorkspaceFolders());
  ipcMain.handle(IPC.startAttachmentUpload, (_event, request) => manager.startAttachmentUpload(request));
  ipcMain.handle(IPC.writeAttachmentUploadChunk, (_event, uploadId: string, index: number, chunk: Uint8Array) => manager.writeAttachmentUploadChunk(uploadId, index, chunk));
  ipcMain.handle(IPC.finishAttachmentUpload, (_event, uploadId: string) => manager.finishAttachmentUpload(uploadId));
  ipcMain.handle(IPC.abortAttachmentUpload, (_event, uploadId: string) => manager.abortAttachmentUpload(uploadId));
  ipcMain.handle(IPC.generatedImagePreview, (_event, imagePath: string) => {
    if (typeof imagePath !== "string" || imagePath.length > 4096) throw new Error("无效的图片路径。");
    return manager.generatedImagePreview(imagePath);
  });
  ipcMain.handle(IPC.workspaceImagePreview, (_event, filePath: string) => {
    if (typeof filePath !== "string" || filePath.length > 4096) throw new Error("无效的图片路径。");
    return manager.workspaceImagePreview(filePath);
  });
  ipcMain.handle(IPC.openWorkspacePath, (_event, filePath: string) => {
    if (typeof filePath !== "string" || filePath.length > 4096) throw new Error("无效的文件路径。");
    return manager.openWorkspacePath(filePath);
  });
  ipcMain.handle(IPC.copyGeneratedImage, (_event, imagePath: string) => {
    if (typeof imagePath !== "string" || imagePath.length > 4096) throw new Error("Invalid image copy request.");
    return manager.copyGeneratedImageToClipboard(imagePath);
  });
  ipcMain.handle(IPC.startCommunication, () => manager.startCommunication());
  ipcMain.handle(IPC.respondPermission, (_event, approvalId: string, optionId: string) => {
    if (typeof approvalId !== "string" || typeof optionId !== "string") throw new Error("权限回复格式无效。");
    manager.answerPermission(approvalId, optionId);
  });
}
