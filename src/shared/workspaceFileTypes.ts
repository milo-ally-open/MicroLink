import type { WorkspacePreviewAssetKind } from "./contracts/workspace";
export const MARKDOWN_IMAGE_MIME_TYPES: Record<string, string> = {
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".avif": "image/avif", ".bmp": "image/bmp", ".tif": "image/tiff", ".tiff": "image/tiff", ".svg": "image/svg+xml"
};
export const TEXT_EXTENSIONS = new Set([
  // CodeMirror language-data's bundled legacy modes and dedicated languages.
  // This shared list drives both workbench support and renderer file icons.
  // Syntax highlighting remains a separate capability from opening as text.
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
export const MIME_TYPES: Record<string, { kind: WorkspacePreviewAssetKind; mimeType: string }> = {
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
export const SPECIAL_TEXT_FILE_NAMES = new Set([".gitignore", ".gitattributes", ".gitmodules", ".gitconfig", ".dockerignore", ".gcloudignore", ".ignore", ".htaccess", ".flowconfig", ".editorconfig", ".npmrc", ".npmignore", ".nvmrc", ".prettierrc", ".eslintignore", ".browserslistrc", ".babelrc", ".eslintrc", ".stylelintrc", ".yarnrc", ".python-version", ".ruby-version", ".tool-versions", ".watchmanconfig", "dockerfile", "containerfile", "makefile", "gnumakefile", "cmakelists.txt", "justfile", "taskfile", "jenkinsfile", "procfile", "gemfile", "gemfile.lock", "rakefile", "vagrantfile", "license", "license.txt", "copying", "notice", "readme", "readme.txt", "build", "workspace", "buck", "deps", "tiltfile", "earthfile", "brewfile"]);

export function isSpecialWorkspaceTextFileName(fileName: string): boolean {
  const lowerName = fileName.split(/[\\/]/).at(-1)?.toLowerCase() ?? "";
  return lowerName === ".env" || lowerName.startsWith(".env.") || /^(dockerfile|containerfile)(\..+)?$/.test(lowerName) || SPECIAL_TEXT_FILE_NAMES.has(lowerName);
}
