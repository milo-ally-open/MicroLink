import { packagePlatform } from "../package/packager.mjs";

packagePlatform("win").catch((error) => {
  console.error("Windows packaging failed:", error instanceof Error ? error.stack || error.message : String(error));
  process.exitCode = 1;
});
