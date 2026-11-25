import { createHash, randomUUID } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import { readdir, readFile, realpath, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import type { WorkspaceFileEntry, WorkspaceFilePreview, WorkspaceNotebookKernel, WorkspacePreviewAssetKind, WorkspaceNotebookCell, WorkspaceNotebookDocument, WorkspaceNotebookOutput, WorkspaceWatchTarget } from "../../../shared/types";
import { WorkspaceChangeMonitor } from "./WorkspaceChangeMonitor";

const MAX_DIRECTORY_ENTRIES = 1500;
const MAX_TEXT_FILE_BYTES = 5 * 1024 * 1024;
const MAX_DOCUMENT_FILE_BYTES = 128 * 1024 * 1024;
const MAX_PDF_FILE_BYTES = 512 * 1024 * 1024;
const MAX_NOTEBOOK_PREVIEW_BYTES = 32 * 1024 * 1024;
const MAX_NOTEBOOK_EDIT_BYTES = 32 * 1024 * 1024;
const MAX_NOTEBOOK_CELLS = 250;
const MAX_NOTEBOOK_SOURCE_CHARS = 1_500_000;
const MAX_NOTEBOOK_OUTPUT_CHARS = 500_000;
const MAX_NOTEBOOK_IMAGE_CHARS = 8 * 1024 * 1024;
const MAX_NOTEBOOK_OUTPUTS_PER_CELL = 16;
const MAX_MARKDOWN_IMAGE_BYTES = 20 * 1024 * 1024;
const MARKDOWN_IMAGE_MIME_TYPES: Record<string, string> = {
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".avif": "image/avif", ".bmp": "image/bmp", ".tif": "image/tiff", ".tiff": "image/tiff", ".svg": "image/svg+xml"
};
const PREVIEW_TOKEN_TTL_MS = 15 * 60 * 1000;
const MAX_PREVIEW_TOKENS = 128;

function runCaptured(command: string, args: string[], timeoutMs = 6000): Promise<{ stdout: string; stderr: string; stdoutBytes: Buffer }> {
  return new Promise((resolve, reject) => {
    let child: ChildProcess;
    try {
      child = spawn(command, args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    } catch (error) {
      reject(error);
      return;
    }
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    let bytes = 0;
    let settled = false;
    const finish = (error?: Error, result?: { stdout: string; stderr: string; stdoutBytes: Buffer }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(result!);
    };
    const append = (target: Buffer[], chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > 4 * 1024 * 1024) {
        child.kill();
        finish(new Error("Kernel discovery output exceeded the size limit."));
        return;
      }
      target.push(chunk);
    };
    const timer = setTimeout(() => {
      child.kill();
      finish(new Error("Kernel discovery timed out."));
    }, timeoutMs);
    child.stdout?.on("data", (chunk: Buffer) => append(stdout, chunk));
    child.stderr?.on("data", (chunk: Buffer) => append(stderr, chunk));
    child.once("error", (error) => finish(error));
    child.once("close", (code) => {
      const stdoutBytes = Buffer.concat(stdout);
      const output = stdoutBytes.toString("utf8");
      const errors = Buffer.concat(stderr).toString("utf8");
      if (code !== 0) finish(new Error(errors.trim() || `Kernel discovery exited with code ${code ?? "unknown"}.`));
      else finish(undefined, { stdout: output, stderr: errors, stdoutBytes });
    });
  });
}

function parseKernelSpecs(output: string, source: "local" | "wsl", distribution?: string): WorkspaceNotebookKernel[] {
  const start = output.indexOf("{");
  const end = output.lastIndexOf("}");
  if (start < 0 || end <= start) return [];
  let parsed: unknown;
  try { parsed = JSON.parse(output.slice(start, end + 1)); } catch { return []; }
  const root = notebookRecord(parsed);
  const specs = notebookRecord(root?.kernelspecs);
  if (!specs) return [];
  return Object.entries(specs).flatMap(([name, value]) => {
    const spec = notebookRecord(notebookRecord(value)?.spec);
    if (!spec || typeof spec.display_name !== "string" || typeof spec.language !== "string") return [];
    const safeName = /^[A-Za-z0-9_.-]{1,128}$/.test(name) ? name : "";
    if (!safeName) return [];
    return [{
      id: `${source}:${distribution ?? "local"}:${safeName}`,
      name: safeName,
      displayName: spec.display_name.slice(0, 160),
      language: spec.language.slice(0, 80),
      source,
      ...(distribution ? { distribution } : {})
    }];
  });
}

function decodeWslList(buffer: Buffer): string {
  const utf8 = buffer.toString("utf8");
  const evenNulls = buffer.filter((_, index) => index % 2 === 0 && buffer[index] === 0).length;
  const oddNulls = buffer.filter((_, index) => index % 2 === 1 && buffer[index] === 0).length;
  const looksUtf16Le = (buffer[0] === 0xff && buffer[1] === 0xfe) || oddNulls > evenNulls && oddNulls > buffer.length / 8;
  const text = looksUtf16Le ? buffer.toString("utf16le") : utf8;
  return text.replace(/^\uFEFF/, "").replace(/\0/g, "");
}

const TEXT_EXTENSIONS = new Set([
  // CodeMirror language-data's bundled legacy modes and dedicated languages.
  // Keep this server-side list aligned so every highlighted source file is
  // also routed to the editor instead of being offered as an unsupported file.
  ".txt", ".text", ".log", ".md", ".mdx", ".markdown", ".mkd", ".rst", ".adoc", ".asciidoc", ".org", ".textile", ".tex", ".latex", ".ltx", ".sty", ".cls", ".bib", ".bibtex", ".typ", ".typst",
  ".json", ".jsonc", ".json5", ".jsonl", ".ndjson", ".map", ".xml", ".xsd", ".xsl", ".xslt", ".xquery", ".toml", ".ini", ".cfg", ".conf", ".properties", ".env", ".yaml", ".yml", ".hcl", ".tf", ".tfvars", ".nix",
  ".html", ".htm", ".xhtml", ".css", ".scss", ".sass", ".less", ".styl", ".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx", ".mts", ".cts", ".vue", ".svelte", ".astro", ".graphql", ".gql",
  ".py", ".pyi", ".pyx", ".pxd", ".pxi", ".pyw", ".rs", ".go", ".mod", ".sum", ".java", ".kt", ".kts", ".scala", ".sc", ".groovy", ".gvy", ".gradle", ".clj", ".cljs", ".cljc", ".cljx", ".edn", ".dart", ".swift", ".m", ".mm", ".h", ".c", ".ino", ".cc", ".cpp", ".cxx", ".hh", ".hpp", ".hxx", ".cs", ".fs", ".fsi", ".fsx", ".php", ".php3", ".php4", ".php5", ".php7", ".phtml", ".rb", ".rake", ".gemspec", ".r", ".rmd", ".jl", ".lua", ".pl", ".pm", ".hs", ".lhs", ".elm", ".ex", ".exs", ".erl", ".hrl", ".ml", ".mli", ".mll", ".mly", ".re", ".rei", ".cl", ".lisp", ".el", ".scm", ".ss", ".rkt", ".purs", ".v", ".sv", ".svh", ".vhd", ".vhdl", ".f", ".for", ".f77", ".f90", ".f95", ".f03", ".f08", ".adb", ".ads", ".pas", ".pp", ".cob", ".cpy", ".cbl", ".asm", ".s", ".wat", ".wast", ".proto", ".prisma", ".sql", ".psql", ".sh", ".bash", ".ksh", ".zsh", ".fish", ".ps1", ".psm1", ".psd1", ".bat", ".cmd", ".awk", ".sed", ".mk", ".cmake", ".cmake.in", ".bazel", ".bzl", ".diff", ".patch", ".csv", ".tsv", ".psv",
  // Additional widely-used languages and configuration formats. Files that
  // have no grammar still open safely as plain text when they use these types.
  ".apl", ".asc", ".asn", ".asn1", ".bf", ".c++", ".++", ".cql", ".coffee", ".cr", ".cyp", ".cypher", ".d", ".dtd", ".dylan", ".dyl", ".e", ".ecl", ".factor", ".feature", ".forth", ".fth", ".fun", ".gss", ".handlebars", ".hbs", ".hx", ".hxml", ".j2", ".jade", ".jinja", ".jinja2", ".jsonld", ".liquid", ".ls", ".mbox", ".mo", ".mps", ".mrc", ".msc", ".mscgen", ".mscin", ".msgenny", ".nq", ".nsh", ".nsi", ".nt", ".nut", ".oz", ".pig", ".pls", ".pro", ".pug", ".q", ".rq", ".sas", ".sieve", ".sig", ".siv", ".smackspec", ".sml", ".sparql", ".spec", ".st", ".tcl", ".ttcn", ".ttcn3", ".ttcnpp", ".ttl", ".vb", ".vbs", ".vtl", ".webidl", ".wl", ".wls", ".xq", ".xqm", ".xquery", ".xqy", ".xu", ".xy", ".ys", ".z80",
  // Common ecosystems without a bundled CodeMirror grammar remain editable.
  ".sol", ".vy", ".move", ".cairo", ".nim", ".zig", ".zon", ".bicep", ".cue", ".dhall", ".pkl", ".rego", ".ron", ".thrift", ".graphqls", ".wgsl", ".glsl", ".vert", ".frag", ".geom", ".tesc", ".tese", ".comp", ".hlsl", ".shader", ".gd", ".gdnative", ".gdshader", ".rhai", ".lean", ".idr", ".agda", ".bqn", ".j", ".qnt", ".wat", ".wast", ".cu", ".cuh", ".metal", ".sln", ".csproj", ".vbproj", ".fsproj", ".vcxproj", ".props", ".targets", ".xaml", ".resx", ".lock", ".in", ".build", ".1", ".2", ".3", ".4", ".5", ".6", ".7", ".8", ".9", ".++"
]);

const MIME_TYPES: Record<string, { kind: WorkspacePreviewAssetKind; mimeType: string }> = {
  ".pdf": { kind: "document", mimeType: "application/pdf" },
  ".png": { kind: "image", mimeType: "image/png" },
  ".jpg": { kind: "image", mimeType: "image/jpeg" },
  ".jpeg": { kind: "image", mimeType: "image/jpeg" },
  ".webp": { kind: "image", mimeType: "image/webp" },
  ".gif": { kind: "image", mimeType: "image/gif" },
  ".avif": { kind: "image", mimeType: "image/avif" },
  ".bmp": { kind: "image", mimeType: "image/bmp" },
  ".tif": { kind: "document", mimeType: "image/tiff" },
  ".tiff": { kind: "document", mimeType: "image/tiff" },
  ".svg": { kind: "document", mimeType: "image/svg+xml" },
  ".mp4": { kind: "video", mimeType: "video/mp4" },
  ".webm": { kind: "video", mimeType: "video/webm" },
  ".ogv": { kind: "video", mimeType: "video/ogg" },
  ".mov": { kind: "video", mimeType: "video/quicktime" },
  ".m4v": { kind: "video", mimeType: "video/x-m4v" },
  ".mkv": { kind: "video", mimeType: "video/x-matroska" },
  ".avi": { kind: "video", mimeType: "video/x-msvideo" },
  ".wmv": { kind: "video", mimeType: "video/x-ms-wmv" },
  ".mpg": { kind: "video", mimeType: "video/mpeg" },
  ".mpeg": { kind: "video", mimeType: "video/mpeg" },
  ".mp3": { kind: "audio", mimeType: "audio/mpeg" },
  ".wav": { kind: "audio", mimeType: "audio/wav" },
  ".m4a": { kind: "audio", mimeType: "audio/mp4" },
  ".aac": { kind: "audio", mimeType: "audio/aac" },
  ".ogg": { kind: "audio", mimeType: "audio/ogg" },
  ".opus": { kind: "audio", mimeType: "audio/ogg; codecs=opus" },
  ".flac": { kind: "audio", mimeType: "audio/flac" },
  ".aif": { kind: "audio", mimeType: "audio/aiff" },
  ".aiff": { kind: "audio", mimeType: "audio/aiff" },
  ".mid": { kind: "audio", mimeType: "audio/midi" },
  ".midi": { kind: "audio", mimeType: "audio/midi" },
  ".wma": { kind: "audio", mimeType: "audio/x-ms-wma" },
  ".oga": { kind: "audio", mimeType: "audio/ogg" },
  ".doc": { kind: "document", mimeType: "application/msword" },
  ".docx": { kind: "document", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" },
  ".docm": { kind: "document", mimeType: "application/vnd.ms-word.document.macroEnabled.12" },
  ".ppt": { kind: "document", mimeType: "application/vnd.ms-powerpoint" },
  ".pptx": { kind: "document", mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation" },
  ".pptm": { kind: "document", mimeType: "application/vnd.ms-powerpoint.presentation.macroEnabled.12" },
  ".ppsx": { kind: "document", mimeType: "application/vnd.openxmlformats-officedocument.presentationml.slideshow" },
  ".xls": { kind: "document", mimeType: "application/vnd.ms-excel" },
  ".xlsx": { kind: "document", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
  ".xlsm": { kind: "document", mimeType: "application/vnd.ms-excel.sheet.macroEnabled.12" },
  ".csv": { kind: "document", mimeType: "text/csv" },
  ".tsv": { kind: "document", mimeType: "text/tab-separated-values" }
};

interface PreviewToken {
  root: string;
  path: string;
  name: string;
  mimeType: string;
  kind: WorkspacePreviewAssetKind;
  expiresAt: number;
}

export interface WorkspaceFilePreviewTarget {
  path: string;
  name: string;
  mimeType: string;
  kind: WorkspacePreviewAssetKind;
  size: number;
  modifiedAt: number;
}

function isInsideOrEqual(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

function toRelativePath(value: string, allowRoot: boolean): string {
  if (typeof value !== "string" || value.length > 4096 || value.includes("\0") || path.isAbsolute(value) || /^[a-zA-Z]:/.test(value) || value.startsWith("\\\\")) {
    throw new Error("Invalid workspace-relative path.");
  }
  const segments = value.split(/[\\/]/).filter((segment) => segment && segment !== ".");
  if (segments.some((segment) => segment === "..")) throw new Error("The requested path is outside this workspace folder.");
  if (!allowRoot && !segments.length) throw new Error("A file path is required.");
  return segments.join(path.sep);
}

function fileKind(fileName: string): WorkspaceFileEntry["kind"] {
  const extension = path.extname(fileName).toLowerCase();
  if (extension === ".ipynb") return "preview";
  if (MIME_TYPES[extension]) return "preview";
  const lowerName = fileName.toLowerCase();
  if (TEXT_EXTENSIONS.has(extension) || lowerName === ".env" || lowerName.startsWith(".env.") || /^(dockerfile|containerfile)(\..+)?$/.test(lowerName) || [".gitignore", ".gitattributes", ".gitmodules", ".gitconfig", ".dockerignore", ".gcloudignore", ".ignore", ".htaccess", ".flowconfig", ".editorconfig", ".npmrc", ".npmignore", ".nvmrc", ".prettierrc", ".eslintignore", ".browserslistrc", ".babelrc", ".eslintrc", ".stylelintrc", ".yarnrc", ".python-version", ".ruby-version", ".tool-versions", ".watchmanconfig", "dockerfile", "containerfile", "makefile", "gnumakefile", "cmakelists.txt", "justfile", "taskfile", "jenkinsfile", "procfile", "gemfile", "gemfile.lock", "rakefile", "vagrantfile", "license", "license.txt", "copying", "notice", "readme", "readme.txt", "build", "workspace", "buck", "deps", "tiltfile", "earthfile", "brewfile"].includes(lowerName)) return "text";
  return "unsupported";
}

function notebookRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function notebookText(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.filter((part): part is string => typeof part === "string").join("");
  return "";
}

function plainTextFromNotebookHtml(value: unknown): string {
  return notebookText(value)
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<br\s*\/?\s*>|<\/(?:p|div|tr|th|td|li|h[1-6]|pre|section|article)\s*>/gi, "\n")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/[\t ]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function boundedNotebookText(value: unknown, budget: { remaining: number; truncated: boolean }): string {
  const text = notebookText(value);
  if (text.length <= budget.remaining) {
    budget.remaining -= text.length;
    return text;
  }
  budget.truncated = true;
  const bounded = text.slice(0, Math.max(0, budget.remaining));
  budget.remaining = 0;
  return bounded;
}

function notebookOutput(value: unknown, textBudget: { remaining: number; truncated: boolean }, imageBudget: { remaining: number; truncated: boolean }): WorkspaceNotebookOutput[] {
  const output = notebookRecord(value);
  if (!output) return [];
  if (output.output_type === "stream") {
    const text = boundedNotebookText(output.text, textBudget);
    return text ? [{ kind: "stream", text, ...(typeof output.name === "string" ? { name: output.name } : {}) }] : [];
  }
  if (output.output_type === "error") {
    const trace = Array.isArray(output.traceback) ? output.traceback.filter((line): line is string => typeof line === "string").join("\n") : "";
    const errorText = [output.ename, output.evalue, trace].filter((part): part is string => typeof part === "string" && part.length > 0).join("\n");
    const text = boundedNotebookText(errorText, textBudget);
    return text ? [{ kind: "error", text }] : [];
  }
  const data = notebookRecord(output.data);
  if (!data) return [];
  for (const mimeType of ["image/png", "image/jpeg", "image/gif", "image/webp"]) {
    const raw = notebookText(data[mimeType]);
    const base64 = raw.replace(/\s+/g, "");
    if (!base64) continue;
    if (base64.length > imageBudget.remaining || !/^[A-Za-z0-9+/]*={0,2}$/.test(base64)) {
      imageBudget.truncated = true;
      continue;
    }
    imageBudget.remaining -= base64.length;
    return [{ kind: "image", mimeType, dataUrl: `data:${mimeType};base64,${base64}` }];
  }
  if (typeof data["text/markdown"] === "string" || Array.isArray(data["text/markdown"])) {
    const text = boundedNotebookText(data["text/markdown"], textBudget);
    return text ? [{ kind: "markdown", text }] : [];
  }
  const plainText = data["text/plain"] ?? (data["text/html"] === undefined ? "" : plainTextFromNotebookHtml(data["text/html"]));
  const text = boundedNotebookText(plainText, textBudget);
  return text ? [{ kind: "text", text }] : [];
}

function notebookPreview(value: unknown): WorkspaceNotebookDocument {
  const root = notebookRecord(value);
  if (!root || !Array.isArray(root.cells)) throw new Error("This notebook file is not valid Jupyter notebook JSON.");
  const metadata = notebookRecord(root.metadata);
  const kernel = notebookRecord(metadata?.kernelspec);
  const languageInfo = notebookRecord(metadata?.language_info);
  const language = [languageInfo?.name, kernel?.language].find((item) => typeof item === "string" && /^[A-Za-z0-9_+.-]{1,40}$/.test(item)) as string | undefined;
  const sourceBudget = { remaining: MAX_NOTEBOOK_SOURCE_CHARS, truncated: root.cells.length > MAX_NOTEBOOK_CELLS };
  const outputBudget = { remaining: MAX_NOTEBOOK_OUTPUT_CHARS, truncated: false };
  const imageBudget = { remaining: MAX_NOTEBOOK_IMAGE_CHARS, truncated: false };
  const cells: WorkspaceNotebookCell[] = root.cells.slice(0, MAX_NOTEBOOK_CELLS).map((value) => {
    const cell = notebookRecord(value) ?? {};
    const cellType = cell.cell_type;
    const kind: WorkspaceNotebookCell["kind"] = cellType === "markdown" || cellType === "code" ? cellType : "raw";
    const source = boundedNotebookText(cell.source, sourceBudget);
    const executionCount = typeof cell.execution_count === "number" && Number.isFinite(cell.execution_count)
      ? cell.execution_count
      : typeof cell.execution_count === "string" ? cell.execution_count : null;
    const rawOutputs = Array.isArray(cell.outputs) ? cell.outputs : [];
    if (rawOutputs.length > MAX_NOTEBOOK_OUTPUTS_PER_CELL) outputBudget.truncated = true;
    const outputs = rawOutputs.slice(0, MAX_NOTEBOOK_OUTPUTS_PER_CELL).flatMap((item) => notebookOutput(item, outputBudget, imageBudget));
    return { kind, source, executionCount, outputs };
  });
  const notebook = { kernelName: typeof kernel?.name === "string" ? kernel.name : "", language: language ?? "", cells, truncated: sourceBudget.truncated || outputBudget.truncated || imageBudget.truncated };
  return notebook;
}

/**
 * File access for the built-in workbench. Renderer requests use a persisted
 * workspace id, a linked-folder index, and a relative path. Absolute paths are
 * kept in the main process and every operation follows symlinks before checking
 * containment again.
 */
export class FileWorkbenchService {
  private readonly previewTokens = new Map<string, PreviewToken>();
  private readonly changes = new WorkspaceChangeMonitor();
  private notebookKernelCache: { expiresAt: number; kernels: WorkspaceNotebookKernel[] } | null = null;
  private notebookKernelScan: Promise<WorkspaceNotebookKernel[]> | null = null;

  constructor(private readonly getFolders: (workspaceId: string) => string[] | null) {}

  async listNotebookKernels(): Promise<WorkspaceNotebookKernel[]> {
    if (this.notebookKernelCache && this.notebookKernelCache.expiresAt > Date.now()) return this.notebookKernelCache.kernels;
    if (this.notebookKernelScan) return this.notebookKernelScan;
    this.notebookKernelScan = this.discoverNotebookKernels();
    try {
      const kernels = await this.notebookKernelScan;
      this.notebookKernelCache = { kernels, expiresAt: Date.now() + 15_000 };
      return kernels;
    } finally {
      this.notebookKernelScan = null;
    }
  }

  async importMarkdownImage(workspaceId: string, folderIndex: number, markdownPath: string, fileName: string, content: Uint8Array): Promise<{ relativePath: string }> {
    const root = await this.rootFor(workspaceId, folderIndex);
    const markdownRelative = toRelativePath(markdownPath, false);
    const markdownFile = await this.resolvePath(root, markdownRelative, true);
    const markdownExtension = path.extname(markdownFile).toLowerCase();
    if (!(await stat(markdownFile)).isFile() || ![".md", ".markdown", ".mkd", ".mdown"].includes(markdownExtension)) throw new Error("Images can only be added to a Markdown file.");
    if (!(content instanceof Uint8Array) || content.byteLength < 1 || content.byteLength > MAX_MARKDOWN_IMAGE_BYTES) throw new Error("Markdown images must be between 1 byte and 20 MB.");
    const extension = path.extname(fileName).toLowerCase();
    if (!MARKDOWN_IMAGE_MIME_TYPES[extension]) throw new Error("Supported Markdown images are PNG, JPEG, WebP, GIF, and AVIF.");
    const directory = path.dirname(markdownFile);
    const destination = path.join(directory, `${path.basename(markdownFile, markdownExtension)}-image-${randomUUID().slice(0, 8)}${extension}`);
    if (!isInsideOrEqual(root, destination)) throw new Error("The image path is outside this workspace folder.");
    await writeFile(destination, content, { flag: "wx" });
    const relativePath = path.relative(directory, destination).split(path.sep).join("/");
    return { relativePath };
  }

  async resolveMarkdownImage(workspaceId: string, folderIndex: number, markdownPath: string, imageSource: string): Promise<string | null> {
    if (!imageSource || imageSource.length > 4096) return null;
    const unwrappedSource = imageSource.trim().replace(/^<([\s\S]*)>$/, "$1");
    const workspaceRootedPath = unwrappedSource.startsWith("/") && !unwrappedSource.startsWith("//");
    if (!unwrappedSource || /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(unwrappedSource) || (path.isAbsolute(unwrappedSource) && !workspaceRootedPath) || /^[a-zA-Z]:/.test(unwrappedSource) || unwrappedSource.startsWith("\\\\")) return null;
    let decodedSource: string;
    try { decodedSource = decodeURIComponent(unwrappedSource.split(/[?#]/, 1)[0]); } catch { return null; }
    if (!decodedSource || decodedSource.includes("\0")) return null;
    const root = await this.rootFor(workspaceId, folderIndex);
    const markdownRelative = toRelativePath(markdownPath, false);
    const markdownFile = await this.resolvePath(root, markdownRelative, true);
    // Markdown commonly uses ../assets/image.png. Allow parent segments only
    // when the final normalized and real path remains under the linked folder.
    const normalizedSource = decodedSource.replace(/[\\/]+/g, path.sep).replace(/^\\+/, "");
    const candidate = path.resolve(workspaceRootedPath ? root : path.dirname(markdownFile), normalizedSource);
    if (!isInsideOrEqual(root, candidate)) return null;
    try {
      const imageFile = await realpath(candidate);
      if (!isInsideOrEqual(root, imageFile) || !(await stat(imageFile)).isFile() || !MARKDOWN_IMAGE_MIME_TYPES[path.extname(imageFile).toLowerCase()]) return null;
      return imageFile;
    } catch { return null; }
  }

  private async discoverNotebookKernels(): Promise<WorkspaceNotebookKernel[]> {
    const kernels: WorkspaceNotebookKernel[] = [];
    kernels.push(...await this.readLocalKernelSpecs());
    const localCommands: Array<[string, string[]]> = [["jupyter", ["kernelspec", "list", "--json"]]];
    if (process.platform === "win32") localCommands.push(["py", ["-m", "jupyter", "kernelspec", "list", "--json"]]);
    localCommands.push(["python", ["-m", "jupyter", "kernelspec", "list", "--json"]], ["python3", ["-m", "jupyter", "kernelspec", "list", "--json"]]);
    const localResults = await Promise.all(localCommands.map(async ([command, args]) => {
      try { return parseKernelSpecs((await runCaptured(command, args)).stdout, "local"); }
      catch { return []; }
    }));
    kernels.push(...localResults.flat());

    if (process.platform === "win32") {
      try {
        const result = await runCaptured("wsl.exe", ["--list", "--quiet"], 4000);
        const distributions = [...new Set(decodeWslList(result.stdoutBytes).split(/\r?\n/).map((value) => value.trim()).filter(Boolean))].slice(0, 12);
        const results = await Promise.all(distributions.map(async (distribution) => {
          try {
            // A login shell loads user-configured Conda and Jupyter paths.
            const command = "jupyter kernelspec list --json 2>/dev/null || python3 -m jupyter kernelspec list --json 2>/dev/null || python -m jupyter kernelspec list --json";
            const output = await runCaptured("wsl.exe", ["-d", distribution, "--", "bash", "-lc", command], 7000);
            return parseKernelSpecs(output.stdout, "wsl", distribution);
          } catch { return []; }
        }));
        kernels.push(...results.flat());
      } catch { /* WSL is optional and is not installed on every device. */ }
    }

    const unique = new Map<string, WorkspaceNotebookKernel>();
    for (const kernel of kernels) unique.set(kernel.id, kernel);
    return [...unique.values()].sort((left, right) => {
      if (left.source !== right.source) return left.source === "local" ? -1 : 1;
      return left.displayName.localeCompare(right.displayName, undefined, { sensitivity: "base" });
    });
  }

  private async readLocalKernelSpecs(): Promise<WorkspaceNotebookKernel[]> {
    const directories = new Set<string>();
    for (const dataDirectory of (process.env.JUPYTER_PATH ?? "").split(path.delimiter).filter(Boolean)) {
      directories.add(path.join(dataDirectory, "kernels"));
    }
    if (process.env.JUPYTER_DATA_DIR) directories.add(path.join(process.env.JUPYTER_DATA_DIR, "kernels"));
    if (process.platform === "win32") {
      const roaming = process.env.APPDATA || path.join(homedir(), "AppData", "Roaming");
      directories.add(path.join(roaming, "jupyter", "kernels"));
      if (process.env.PROGRAMDATA) directories.add(path.join(process.env.PROGRAMDATA, "jupyter", "kernels"));
    } else if (process.platform === "darwin") {
      directories.add(path.join(homedir(), "Library", "Jupyter", "kernels"));
    } else {
      directories.add(path.join(process.env.XDG_DATA_HOME || path.join(homedir(), ".local", "share"), "jupyter", "kernels"));
    }

    const kernels: WorkspaceNotebookKernel[] = [];
    for (const directory of directories) {
      try {
        const entries = await readdir(directory, { withFileTypes: true });
        for (const entry of entries.slice(0, 128)) {
          if (!entry.isDirectory() || !/^[A-Za-z0-9_.-]{1,128}$/.test(entry.name)) continue;
          try {
            const kernelJson = await readFile(path.join(directory, entry.name, "kernel.json"), "utf8");
            if (Buffer.byteLength(kernelJson, "utf8") > 256 * 1024) continue;
            const spec = JSON.parse(kernelJson) as unknown;
            const parsed = parseKernelSpecs(JSON.stringify({ kernelspecs: { [entry.name]: { spec } } }), "local");
            kernels.push(...parsed);
          } catch { /* Ignore incomplete or invalid local kernel definitions. */ }
        }
      } catch { /* Standard Jupyter data directories are optional. */ }
    }
    return kernels;
  }

  async listDirectory(workspaceId: string, folderIndex: number, relativePath = ""): Promise<WorkspaceFileEntry[]> {
    const root = await this.rootFor(workspaceId, folderIndex);
    const relative = toRelativePath(relativePath, true);
    const directory = await this.resolvePath(root, relative, true);
    const directoryStat = await stat(directory);
    if (!directoryStat.isDirectory()) throw new Error("The selected workspace path is not a folder.");
    const entries = await readdir(directory, { withFileTypes: true });
    const result: WorkspaceFileEntry[] = [];
    const listedEntries = entries.slice(0, MAX_DIRECTORY_ENTRIES);
    for (let offset = 0; offset < listedEntries.length; offset += 32) {
      const batch = listedEntries.slice(offset, offset + 32);
      const resolved = await Promise.all(batch.map(async (entry): Promise<WorkspaceFileEntry | null> => {
        const entryRelative = relative ? path.join(relative, entry.name) : entry.name;
        const candidate = path.join(directory, entry.name);
        try {
          const real = await realpath(candidate);
          if (!isInsideOrEqual(root, real)) return null;
          const metadata = await stat(real);
          if (!metadata.isDirectory() && !metadata.isFile()) return null;
          return {
            name: entry.name,
            relativePath: entryRelative.split(path.sep).join("/"),
            kind: metadata.isDirectory() ? "directory" : fileKind(entry.name),
            size: metadata.isFile() ? metadata.size : 0,
            modifiedAt: metadata.mtimeMs
          };
        } catch { return null; }
      }));
      result.push(...resolved.filter((entry): entry is WorkspaceFileEntry => entry !== null));
    }
    return result.sort((left, right) => {
      if (left.kind === "directory" && right.kind !== "directory") return -1;
      if (right.kind === "directory" && left.kind !== "directory") return 1;
      return left.name.localeCompare(right.name, undefined, { numeric: true, sensitivity: "base" });
    });
  }

  async watchWorkspace(workspaceId: string, subscriptionId: string, targets: WorkspaceWatchTarget[], listener: (change: import("../../../shared/types").WorkspaceFileChange) => void): Promise<() => void> {
    const folders = this.getFolders(workspaceId);
    if (!folders?.length) throw new Error("This workspace has no linked folders to monitor.");
    const normalizedTargets = new Map<string, WorkspaceWatchTarget>();
    const roots = new Map<number, Promise<string>>();
    for (let offset = 0; offset < targets.length; offset += 32) {
      const batch = targets.slice(offset, offset + 32);
      const resolved = await Promise.all(batch.map(async (target): Promise<WorkspaceWatchTarget | null> => {
        if (!Number.isInteger(target.folderIndex) || target.folderIndex < 0 || target.folderIndex >= folders.length) return null;
        const rootPromise = roots.get(target.folderIndex) ?? this.rootFor(workspaceId, target.folderIndex);
        roots.set(target.folderIndex, rootPromise);
        try {
          const root = await rootPromise;
          const relative = toRelativePath(target.relativePath, true);
          const directory = await this.resolvePath(root, relative, true);
          if (!(await stat(directory)).isDirectory()) return null;
          return { folderIndex: target.folderIndex, relativePath: path.relative(root, directory).split(path.sep).join("/") };
        } catch { return null; }
      }));
      for (const target of resolved) {
        if (!target) continue;
        const normalizedPath = process.platform === "win32" ? target.relativePath.toLowerCase() : target.relativePath;
        normalizedTargets.set(`${target.folderIndex}:${normalizedPath}`, target);
      }
    }
    if (!normalizedTargets.size) throw new Error("There are no valid workspace directories to monitor.");
    return this.changes.watchWorkspace(subscriptionId, folders, [...normalizedTargets.values()], (change) => listener({ workspaceId, ...change }));
  }

  dispose(): void {
    this.changes.dispose();
    this.previewTokens.clear();
  }

  async readTextFile(workspaceId: string, folderIndex: number, relativePath: string): Promise<{ content: string; modifiedAt: number; revision: string }> {
    const root = await this.rootFor(workspaceId, folderIndex);
    const relative = toRelativePath(relativePath, false);
    const file = await this.resolvePath(root, relative, true);
    const metadata = await stat(file);
    const isNotebook = path.extname(file).toLowerCase() === ".ipynb";
    const maxBytes = isNotebook ? MAX_NOTEBOOK_EDIT_BYTES : MAX_TEXT_FILE_BYTES;
    if (!metadata.isFile() || metadata.size > maxBytes) throw new Error(isNotebook ? "Notebook source files are limited to 32 MB." : "This file is too large to edit in the built-in editor (5 MB maximum).");
    const bytes = await readFile(file);
    if (bytes.includes(0)) throw new Error("This file is binary and cannot be edited as text.");
    let content: string;
    try {
      content = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf && !content.startsWith("\uFEFF")) content = `\uFEFF${content}`;
    } catch {
      throw new Error("This file is not valid UTF-8 text and cannot be edited safely.");
    }
    this.changes.rememberTextFile(file, content);
    return { content, modifiedAt: metadata.mtimeMs, revision: createHash("sha256").update(bytes).digest("hex") };
  }

  async createTextFile(workspaceId: string, folderIndex: number, relativeDirectory: string, fileName: string): Promise<WorkspaceFileEntry> {
    if (typeof fileName !== "string" || fileName.length > 180 || !fileName.trim() || /[\\/:*?"<>|\0]/.test(fileName) || fileName === "." || fileName === "..") {
      throw new Error("Enter a valid file name without path separators.");
    }
    if (fileKind(fileName) !== "text") throw new Error("New files must use a supported text-file extension.");
    const root = await this.rootFor(workspaceId, folderIndex);
    const directoryRelative = toRelativePath(relativeDirectory, true);
    const directory = await this.resolvePath(root, directoryRelative, true);
    if (!(await stat(directory)).isDirectory()) throw new Error("The selected workspace path is not a folder.");
    const file = path.join(directory, fileName.trim());
    if (!isInsideOrEqual(root, file)) throw new Error("The requested path is outside this workspace folder.");
    await writeFile(file, "", { encoding: "utf8", flag: "wx" });
    const metadata = await stat(file);
    const relativePath = path.relative(root, file).split(path.sep).join("/");
    return { name: path.basename(file), relativePath, kind: "text", size: 0, modifiedAt: metadata.mtimeMs };
  }

  async writeTextFile(workspaceId: string, folderIndex: number, relativePath: string, content: string, expectedRevision?: string, overwriteExternal = false): Promise<{ modifiedAt: number; revision: string }> {
    const root = await this.rootFor(workspaceId, folderIndex);
    const relative = toRelativePath(relativePath, false);
    const file = await this.resolvePath(root, relative, true);
    const isNotebook = path.extname(file).toLowerCase() === ".ipynb";
    const maxBytes = isNotebook ? MAX_NOTEBOOK_EDIT_BYTES : MAX_TEXT_FILE_BYTES;
    if (typeof content !== "string" || Buffer.byteLength(content, "utf8") > maxBytes) throw new Error(isNotebook ? "Notebook source files are limited to 32 MB." : "Text files are limited to 5 MB.");
    if (!(await stat(file)).isFile()) throw new Error("Only existing workspace files can be saved from the editor.");
    if (expectedRevision && !overwriteExternal) {
      const currentBytes = await readFile(file);
      const currentRevision = createHash("sha256").update(currentBytes).digest("hex");
      if (currentRevision !== expectedRevision) throw new Error("This file changed outside MicroLink. Review the latest version before saving your edits.");
    }
    if (isNotebook) {
      try {
        const parsed: unknown = JSON.parse(content);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || !Array.isArray((parsed as { cells?: unknown }).cells)) throw new Error("Notebook JSON must contain a cells array.");
      } catch {
        throw new Error("Notebook source must be valid JSON with a cells array before it can be saved.");
      }
    }
    await writeFile(file, content, "utf8");
    const savedBytes = Buffer.from(content, "utf8");
    this.changes.rememberTextFile(file, content);
    return { modifiedAt: (await stat(file)).mtimeMs, revision: createHash("sha256").update(savedBytes).digest("hex") };
  }

  async previewFile(workspaceId: string, folderIndex: number, relativePath: string): Promise<WorkspaceFilePreview> {
    const root = await this.rootFor(workspaceId, folderIndex);
    const relative = toRelativePath(relativePath, false);
    const file = await this.resolvePath(root, relative, true);
    const metadata = await stat(file);
    if (!metadata.isFile()) throw new Error("This file format does not have an in-app preview.");
    if (path.extname(file).toLowerCase() === ".ipynb") {
      if (metadata.size < 1 || metadata.size > MAX_NOTEBOOK_PREVIEW_BYTES) throw new Error("This notebook is empty or exceeds the 32 MB preview limit.");
      const notebook = notebookPreview(JSON.parse(await readFile(file, "utf8")) as unknown);
      return {
        name: path.basename(file),
        mimeType: "application/x-ipynb+json",
        kind: "notebook",
        size: metadata.size,
        modifiedAt: metadata.mtimeMs,
        notebook
      };
    }
    const type = MIME_TYPES[path.extname(file).toLowerCase()];
    if (!type) throw new Error("This file format does not have an in-app preview.");
    const maxSize = type.kind === "document" && type.mimeType === "application/pdf" ? MAX_PDF_FILE_BYTES : type.kind === "document" ? MAX_DOCUMENT_FILE_BYTES : Number.MAX_SAFE_INTEGER;
    if (metadata.size < 1 || metadata.size > maxSize) throw new Error("This file is empty or exceeds the preview size limit.");
    const token = this.issuePreviewToken(root, file, path.basename(file), type.mimeType, type.kind);
    return {
      url: `microlink-file://preview/${token}`,
      name: path.basename(file),
      mimeType: type.mimeType,
      kind: type.kind,
      size: metadata.size,
      modifiedAt: metadata.mtimeMs
    };
  }

  async resolvePreviewToken(token: string): Promise<WorkspaceFilePreviewTarget | null> {
    if (!/^[a-f0-9-]{36}$/i.test(token)) return null;
    const entry = this.previewTokens.get(token);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      this.previewTokens.delete(token);
      return null;
    }
    try {
      const root = await realpath(entry.root);
      const file = await realpath(entry.path);
      if (root !== entry.root || file !== entry.path || !isInsideOrEqual(root, file)) return null;
      const metadata = await stat(file);
      if (!metadata.isFile() || metadata.size < 1) return null;
      const maxSize = entry.kind === "document" && entry.mimeType === "application/pdf" ? MAX_PDF_FILE_BYTES : entry.kind === "document" ? MAX_DOCUMENT_FILE_BYTES : Number.MAX_SAFE_INTEGER;
      if (metadata.size > maxSize) return null;
      // Media elements request byte ranges throughout playback. Keep an active
      // preview token alive while the resource is still being accessed.
      entry.expiresAt = Date.now() + PREVIEW_TOKEN_TTL_MS;
      return { path: file, name: entry.name, mimeType: entry.mimeType, kind: entry.kind, size: metadata.size, modifiedAt: metadata.mtimeMs };
    } catch {
      this.previewTokens.delete(token);
      return null;
    }
  }

  async resolveFileForOpen(workspaceId: string, folderIndex: number, relativePath: string): Promise<string> {
    const root = await this.rootFor(workspaceId, folderIndex);
    const relative = toRelativePath(relativePath, false);
    const file = await this.resolvePath(root, relative, true);
    if (!(await stat(file)).isFile()) throw new Error("The selected workspace path is not a file.");
    return file;
  }

  private async rootFor(workspaceId: string, folderIndex: number): Promise<string> {
    if (typeof workspaceId !== "string" || !workspaceId || workspaceId.length > 120 || !Number.isInteger(folderIndex) || folderIndex < 0 || folderIndex >= 20) {
      throw new Error("Invalid workspace file request.");
    }
    const folders = this.getFolders(workspaceId);
    if (!folders || folderIndex >= folders.length) throw new Error("The selected workspace is not available.");
    if (typeof folders[folderIndex] !== "string" || !folders[folderIndex].trim()) throw new Error("The linked workspace folder is not available.");
    const root = await realpath(path.resolve(folders[folderIndex]));
    if (!(await stat(root)).isDirectory()) throw new Error("The linked workspace folder is no longer available.");
    return root;
  }

  private async resolvePath(root: string, relative: string, mustExist: boolean): Promise<string> {
    const candidate = path.resolve(root, relative);
    if (!isInsideOrEqual(root, candidate)) throw new Error("The requested path is outside this workspace folder.");
    if (mustExist) {
      const actual = await realpath(candidate);
      if (!isInsideOrEqual(root, actual)) throw new Error("The resolved path is outside this workspace folder.");
      return actual;
    }
    return candidate;
  }

  private issuePreviewToken(root: string, file: string, name: string, mimeType: string, kind: WorkspacePreviewAssetKind): string {
    this.pruneTokens();
    const token = randomUUID();
    this.previewTokens.set(token, { root, path: file, name, mimeType, kind, expiresAt: Date.now() + PREVIEW_TOKEN_TTL_MS });
    return token;
  }

  private pruneTokens(): void {
    const now = Date.now();
    for (const [token, entry] of this.previewTokens) if (entry.expiresAt <= now) this.previewTokens.delete(token);
    while (this.previewTokens.size >= MAX_PREVIEW_TOKENS) {
      const oldest = this.previewTokens.keys().next().value;
      if (!oldest) break;
      this.previewTokens.delete(oldest);
    }
  }
}
