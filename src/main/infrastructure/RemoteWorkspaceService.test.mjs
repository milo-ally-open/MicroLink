import assert from "node:assert/strict";
import { Readable } from "node:stream";
import test from "node:test";
import { isRemoteEndOfDirectory, isRemoteNotFound, readRemoteBuffer, readRemoteDirectory } from "./remoteWorkspaceIo.ts";

test("recognizes numeric SFTP v3 missing-file and missing-path statuses", () => {
  assert.equal(isRemoteNotFound({ code: 2 }), true);
  assert.equal(isRemoteNotFound({ code: 10 }), true);
  assert.equal(isRemoteNotFound({ code: 4 }), false);
  assert.equal(isRemoteNotFound(new Error("missing")), false);
});

test("treats SFTP end-of-directory as normal and keeps the entries already read", async () => {
  const endOfDirectory = Object.assign(new Error("End of file"), { code: 1 });
  const pages = [
    [{ filename: "Desktop", attrs: { isDirectory: () => true, size: 0, mtime: 1 } }],
    endOfDirectory
  ];
  let closed = false;
  const sftp = {
    opendir: (_path, callback) => callback(null, Buffer.from([1, 2, 3, 4])),
    readdir: (_handle, callback) => {
      const page = pages.shift();
      if (page instanceof Error) callback(page);
      else callback(null, page);
    },
    close: (_handle, callback) => { closed = true; callback(null); }
  };

  const entries = await readRemoteDirectory(sftp, "/home/nvidia", 1500, 1000);
  assert.deepEqual(entries.map((entry) => entry.filename), ["Desktop"]);
  assert.equal(closed, true);
  assert.equal(isRemoteEndOfDirectory(endOfDirectory), true);
  assert.equal(isRemoteEndOfDirectory(Object.assign(new Error("permission denied"), { code: 3 })), false);
});

test("remote reads stay within the caller's byte limit", async () => {
  const sftp = { createReadStream: () => Readable.from([Buffer.from("123"), Buffer.from("456")]) };
  assert.equal((await readRemoteBuffer(sftp, "/file.txt", 6)).toString(), "123456");
  await assert.rejects(readRemoteBuffer(sftp, "/file.txt", 5), /cannot be read by this operation/);
});
