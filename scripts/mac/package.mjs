import { packagePlatform } from "../package/packager.mjs";

packagePlatform("mac").catch((error) => {
  console.error("macOS packaging failed:", error instanceof Error ? error.stack || error.message : String(error));
  process.exitCode = 1;
});
