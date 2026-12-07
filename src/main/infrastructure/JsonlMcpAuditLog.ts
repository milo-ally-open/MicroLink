import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";
import type { McpAuditPort, McpAuditRecord } from "../../core/application/ports/McpAuditPort";

/** Asynchronous, content-free audit log for authenticated MCP tool calls. */
export class JsonlMcpAuditLog implements McpAuditPort {
  private pending: Promise<void> = Promise.resolve();
  private readonly filePath: string;

  constructor(filePath: string) { this.filePath = filePath; }

  write(record: McpAuditRecord): Promise<void> {
    const serialized = `${JSON.stringify({ ...record, toolId: record.toolId.slice(0, 100) })}\n`;
    const next = this.pending.then(async () => {
      await mkdir(path.dirname(this.filePath), { recursive: true });
      await appendFile(this.filePath, serialized, "utf8");
    });
    this.pending = next.catch(() => undefined);
    return next;
  }

  flush(): Promise<void> { return this.pending; }
}
