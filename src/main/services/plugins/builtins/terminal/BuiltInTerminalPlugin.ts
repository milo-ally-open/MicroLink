import { registerTerminalIpcHandlers } from "./ipc/terminalHandlers.ts";
import { TerminalService } from "./TerminalService.ts";

/** Electron host adapter for the bundled Terminal plugin package. */
export class BuiltInTerminalPlugin {
  private readonly service = new TerminalService();

  register(): void {
    registerTerminalIpcHandlers(this.service);
  }

  dispose(): void {
    this.service.dispose();
  }
}
