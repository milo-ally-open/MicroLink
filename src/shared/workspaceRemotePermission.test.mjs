import assert from "node:assert/strict";
import test from "node:test";
import { isRemoteWorkspacePathReadOnly, remoteFolderPermissionKey } from "./workspaceRemotePermission.ts";

test("remote read-only scopes are bound to one connection and path subtree", () => {
  const root = remoteFolderPermissionKey("host id/1", "/srv/project/./data");
  assert.equal(root, "vibestudio-ssh://host%20id%2F1/srv/project/data");
  assert.equal(isRemoteWorkspacePathReadOnly([root], "host id/1", "/srv/project/data/results.csv"), true);
  assert.equal(isRemoteWorkspacePathReadOnly([root], "host id/2", "/srv/project/data/results.csv"), false);
  assert.equal(isRemoteWorkspacePathReadOnly([root], "host id/1", "/srv/project/database/secrets"), false);
  assert.equal(isRemoteWorkspacePathReadOnly([root], "host id/1", "/srv/project/data/../../etc/passwd"), false);
});
