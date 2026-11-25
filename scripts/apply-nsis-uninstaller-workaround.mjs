import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const expectedBuilderVersion = "26.18.0";
const projectRoot = process.cwd();
const builderPackagePath = path.join(projectRoot, "node_modules", "app-builder-lib", "package.json");
const targetPath = path.join(projectRoot, "node_modules", "app-builder-lib", "out", "targets", "nsis", "NsisTarget.js");

const builderPackage = JSON.parse(await readFile(builderPackagePath, "utf8"));
if (builderPackage.version !== expectedBuilderVersion) {
  throw new Error(`Expected app-builder-lib ${expectedBuilderVersion}, got ${builderPackage.version}. Review this workaround before upgrading electron-builder.`);
}

const source = await readFile(targetPath, "utf8");
const original = `        else {\n            const wineVm = new WineVm_1.WineVmManager((_a = packager.config.toolsets) === null || _a === void 0 ? void 0 : _a.wine);\n            await wineVm.exec(installerPath, [], { env: { __COMPAT_LAYER: "RunAsInvoker" } });\n        }`;
const replacement = `        else {\n            // Use electron-builder's PE reader instead of launching the unsigned temporary setup stub.\n            await nsisUtil_1.UninstallerReader.exec(installerPath, uninstallerPath);\n        }`;

if (source.includes(replacement)) {
  console.log("NSIS uninstaller extraction workaround is already applied.");
} else if (source.includes(original)) {
  await writeFile(targetPath, source.replace(original, replacement), "utf8");
  console.log("Applied NSIS uninstaller extraction workaround for electron-builder 26.18.0.");
} else {
  throw new Error("Could not find the expected electron-builder 26.18.0 NSIS code block; refusing to patch an unknown version.");
}
