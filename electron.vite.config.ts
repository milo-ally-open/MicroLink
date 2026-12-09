import { resolve } from "node:path";
import { defineConfig, externalizeDepsPlugin } from "electron-vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  main: {
    // MCP SDK packages are development dependencies and get bundled into the
    // MCP service process entry, so Node can run it without unpacked modules.
    plugins: [externalizeDepsPlugin()],
    build: {
      outDir: resolve("dist/main"),
      rollupOptions: {
        input: {
          index: resolve("src/main/index.ts"),
          mcpHost: resolve("src/main/services/mcp/runtime/McpHostEntry.ts"),
          pluginHost: resolve("src/main/services/plugins/PluginHostEntry.ts")
        },
        output: {
          entryFileNames: (chunk) => ["mcpHost", "pluginHost"].includes(chunk.name) ? `${chunk.name}.mjs` : "[name].js",
          chunkFileNames: "[name]-[hash].mjs"
        }
      }
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: {
      outDir: resolve("dist/preload"),
      rollupOptions: {
        input: { index: resolve("src/preload/index.ts") },
        output: { format: "cjs", entryFileNames: "index.cjs" }
      }
    }
  },
  renderer: {
    root: resolve("src/renderer"),
    plugins: [react()],
    resolve: { alias: { "@renderer": resolve("src/renderer/src"), "@shared": resolve("src/shared") } },
    server: { host: "127.0.0.1", strictPort: true },
    build: { outDir: resolve("dist/renderer"), emptyOutDir: true }
  }
});
