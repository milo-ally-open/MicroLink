import { packagePlatform } from "../package/packager.mjs";

packagePlatform("linux").catch((error) => {
  console.error("Linux packaging failed:", error instanceof Error ? error.stack || error.message : String(error));
  process.exitCode = 1;
});
