import test from "node:test";
import assert from "node:assert/strict";
import { localFilePathFromHref } from "./workspaceFileReference.ts";

test("Markdown drive links with a leading slash normalize to Windows absolute paths", () => {
  assert.equal(localFilePathFromHref("/C:/Users/Administrator/Desktop/RK3588_conversion_models/milo_xlsx_test.xlsx"), "C:/Users/Administrator/Desktop/RK3588_conversion_models/milo_xlsx_test.xlsx");
});

test("file URLs and regular relative workspace links remain supported", () => {
  assert.equal(localFilePathFromHref("file:///C:/workspace/folder%20name/file.xlsx"), "C:/workspace/folder name/file.xlsx");
  assert.equal(localFilePathFromHref("output/report.xlsx"), "output/report.xlsx");
  assert.equal(localFilePathFromHref("https://example.com/file.xlsx"), null);
});
