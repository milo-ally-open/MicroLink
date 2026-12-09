import { safeStorage } from "electron";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import type { DeepSeekBalanceInfo, HarnessUsageSnapshot } from "../../../../../shared/contracts/harness";

const BALANCE_ENDPOINT = "https://api.deepseek.com/user/balance";
const REQUEST_TIMEOUT_MS = 10_000;

export class DeepSeekUsageAdapter {
  private readonly secretPath: string;

  constructor(userDataPath: string) {
    this.secretPath = path.join(userDataPath, "deepseek-usage-api-key.enc");
  }

  hasApiKey(): boolean {
    return existsSync(this.secretPath);
  }

  async saveApiKey(apiKey: string): Promise<void> {
    const normalized = apiKey.trim();
    if (normalized.length > 4096 || /[\r\n\0]/.test(normalized)) throw new Error("Invalid API key.");
    if (!normalized) {
      await rm(this.secretPath, { force: true });
      return;
    }
    if (!safeStorage.isEncryptionAvailable()) throw new Error("Secure credential storage is unavailable on this device.");
    await mkdir(path.dirname(this.secretPath), { recursive: true });
    const encrypted = safeStorage.encryptString(normalized);
    const temporaryPath = `${this.secretPath}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporaryPath, encrypted, { mode: 0o600 });
      await rename(temporaryPath, this.secretPath);
    } catch (error) {
      await rm(temporaryPath, { force: true }).catch(() => undefined);
      throw error;
    }
  }

  async read(): Promise<HarnessUsageSnapshot> {
    const checkedAt = Date.now();
    let apiKey: string;
    try {
      apiKey = await this.readApiKey();
    } catch {
      return { harnessId: "deepseek", status: "error", checkedAt };
    }
    if (!apiKey) return { harnessId: "deepseek", status: "needsApiKey", checkedAt };

    try {
      const response = await fetch(BALANCE_ENDPOINT, {
        method: "GET",
        headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        cache: "no-store",
        redirect: "error"
      });
      if (response.status === 401 || response.status === 403) {
        return { harnessId: "deepseek", status: "invalidApiKey", checkedAt: Date.now() };
      }
      if (!response.ok) return { harnessId: "deepseek", status: "error", checkedAt: Date.now() };
      const payload = await response.json() as {
        is_available?: unknown;
        balance_infos?: unknown;
      };
      if (typeof payload.is_available !== "boolean" || !Array.isArray(payload.balance_infos)) {
        return { harnessId: "deepseek", status: "error", checkedAt: Date.now() };
      }
      const balances = payload.balance_infos.flatMap((entry): DeepSeekBalanceInfo[] => {
        if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
        const value = entry as Record<string, unknown>;
        if ((value.currency !== "CNY" && value.currency !== "USD") ||
            typeof value.total_balance !== "string" || typeof value.granted_balance !== "string" || typeof value.topped_up_balance !== "string" ||
            ![value.total_balance, value.granted_balance, value.topped_up_balance].every((item) => /^-?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(item))) return [];
        return [{ currency: value.currency, totalBalance: value.total_balance, grantedBalance: value.granted_balance, toppedUpBalance: value.topped_up_balance }];
      });
      return { harnessId: "deepseek", status: "ready", checkedAt: Date.now(), balanceAvailable: payload.is_available, balances };
    } catch {
      return { harnessId: "deepseek", status: "error", checkedAt: Date.now() };
    }
  }

  private async readApiKey(): Promise<string> {
    let encrypted: Buffer;
    try { encrypted = await readFile(this.secretPath); } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return "";
      throw error;
    }
    if (!safeStorage.isEncryptionAvailable()) throw new Error("Secure credential storage is unavailable on this device.");
    return safeStorage.decryptString(encrypted);
  }
}
