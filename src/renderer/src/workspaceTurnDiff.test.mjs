import test from "node:test";
import assert from "node:assert/strict";
import { compareWorkspaceSnapshots } from "./workspaceTurnDiff.ts";

test("turn diff groups additions, edits and deletions by linked folder", () => {
  const before = { workspaceId: "w", files: [
    { folderIndex: 0, path: "keep.md", kind: "text", size: 4, modifiedAt: 1, content: "same" },
    { folderIndex: 0, path: "edit.ts", kind: "text", size: 3, modifiedAt: 1, content: "old" },
    { folderIndex: 1, path: "delete.txt", kind: "text", size: 3, modifiedAt: 1, content: "bye" }
  ] };
  const after = { workspaceId: "w", files: [
    { folderIndex: 0, path: "keep.md", kind: "text", size: 4, modifiedAt: 1, content: "same" },
    { folderIndex: 0, path: "edit.ts", kind: "text", size: 3, modifiedAt: 2, content: "new" },
    { folderIndex: 1, path: "add.txt", kind: "text", size: 3, modifiedAt: 2, content: "yes" }
  ] };

  const changes = compareWorkspaceSnapshots(before, after);
  assert.deepEqual(changes.map(({ folderIndex, path, status }) => ({ folderIndex, path, status })), [
    { folderIndex: 1, path: "add.txt", status: "added" },
    { folderIndex: 1, path: "delete.txt", status: "deleted" },
    { folderIndex: 0, path: "edit.ts", status: "modified" }
  ]);
  const edit = changes.find((file) => file.path === "edit.ts");
  assert.match(edit.patch, /-old/);
  assert.match(edit.patch, /\+new/);
  assert.deepEqual([edit.additions, edit.deletions], [1, 1]);
});

test("unreadable or oversized files still appear in the changed-file summary", () => {
  const changes = compareWorkspaceSnapshots(
    { workspaceId: "w", files: [] },
    { workspaceId: "w", files: [{ folderIndex: 0, path: "image.png", kind: "preview", size: 100, modifiedAt: 2 }] }
  );
  assert.equal(changes.length, 1);
  assert.equal(changes[0].status, "added");
  assert.equal(changes[0].patch, undefined);
});
