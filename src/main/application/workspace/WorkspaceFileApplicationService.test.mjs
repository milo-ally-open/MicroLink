import test from "node:test";
import assert from "node:assert/strict";
import { WorkspaceFileApplicationService } from "./WorkspaceFileApplicationService.ts";

test("workspace file use cases delegate scoped access and compose Electron capabilities", async () => {
  const calls = [];
  let disposed = false;
  const access = {
    listDirectory: async (...args) => { calls.push(["list", ...args]); return []; },
    watchWorkspace: async (...args) => { calls.push(["watch", ...args.slice(0, 3)]); return () => undefined; },
    createTextFile: async (...args) => { calls.push(["create", ...args]); return { name: "note.md" }; },
    readTextFile: async (...args) => { calls.push(["read", ...args]); return { content: "", modifiedAt: 0, revision: "rev" }; },
    writeTextFile: async (...args) => { calls.push(["write", ...args]); return { modifiedAt: 1, revision: "next" }; },
    previewFile: async (...args) => { calls.push(["preview", ...args]); return { kind: "text" }; },
    listNotebookKernels: async () => [],
    importMarkdownImage: async (...args) => { calls.push(["image-import", ...args]); return { relativePath: "image.png" }; },
    resolveMarkdownImage: async (...args) => { calls.push(["image-resolve", ...args]); return "C:/workspace/image.png"; },
    resolveFileForOpen: async (...args) => { calls.push(["open-resolve", ...args]); return "C:/workspace/note.md"; },
    resolvePreviewToken: async (token) => ({ path: token, name: "note.md" }),
    dispose: () => { disposed = true; }
  };
  const service = new WorkspaceFileApplicationService(access, {
    createImagePreviewToken: async (path) => `preview:${path}`,
    openPath: async (path) => { calls.push(["open", path]); return ""; }
  });

  await service.listDirectory("workspace-a", 1, "docs");
  assert.equal((await service.previewMarkdownImage("workspace-a", 1, "docs/readme.md", "./image.png")), "preview:C:/workspace/image.png");
  await service.openFile("workspace-a", 1, "docs/readme.md");
  assert.deepEqual(calls[0], ["list", "workspace-a", 1, "docs"]);
  assert.deepEqual(calls.at(-1), ["open", "C:/workspace/note.md"]);
  service.dispose();
  assert.equal(disposed, true);
});
