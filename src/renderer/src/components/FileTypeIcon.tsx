import { languages } from "@codemirror/language-data";
import rawIconTheme from "../assets/file-icons/seti-theme.json";
import { isSpecialWorkspaceTextFileName, MIME_TYPES, SPECIAL_TEXT_FILE_NAMES, TEXT_EXTENSIONS } from "../../../shared/workspaceFileTypes";

type IconDefinition = { fontCharacter: string; fontColor?: string };
type IconTheme = {
  file?: string;
  fileExtensions?: Record<string, string>;
  fileNames?: Record<string, string>;
  languageIds?: Record<string, string>;
  iconDefinitions: Record<string, IconDefinition>;
};
type LegacyFileType = { family: string; title: string };
const iconTheme = rawIconTheme as IconTheme;
const legacyFileTypes = new Map<string, LegacyFileType>();
function register(extensions: string, family: string, title: string) {
  for (const extension of extensions.split(" ")) legacyFileTypes.set(extension.toLowerCase(), { family, title });
}
register("py pyi pyw pyx pxd pxi", "python", "Python");
register("java", "java", "Java");
register("js jsx mjs cjs", "javascript", "JavaScript");
register("ts tsx mts cts", "typescript", "TypeScript");
register("c h ino", "c", "C / Arduino");
register("cc cpp cxx hpp hh hxx", "cpp", "C++");
register("cs", "csharp", "C#");
register("fs fsx", "fsharp", "F#");
register("rs", "rust", "Rust");
register("go mod sum", "go", "Go");
register("rb rake gemspec", "ruby", "Ruby");
register("php", "php", "PHP");
register("swift", "swift", "Swift");
register("kt kts", "kotlin", "Kotlin");
register("dart", "dart", "Dart");
register("jl", "julia", "Julia");
register("r rmd", "r", "R");
register("sql", "sql", "SQL");
register("html htm xhtml", "html", "HTML");
register("css scss sass less", "css", "Stylesheet");
register("json jsonc json5 jsonl ndjson map jsonld", "json", "JSON");
register("yaml yml ini cfg conf properties env", "config", "Configuration");
register("sh bash zsh fish ps1 psm1 bat cmd", "shell", "Shell script");
register("md mdx markdown mkd mdown rst adoc asciidoc org textile typ typst", "markdown", "Markdown");
register("ipynb", "notebook", "Jupyter Notebook");
register("doc docx docm odt rtf", "word", "Word document");
register("ppt pptx pptm odp", "powerpoint", "PowerPoint presentation");
register("xls xlsx xlsm xlsb ods csv tsv", "spreadsheet", "Spreadsheet");
register("pdf", "pdf", "PDF");
register("png jpg jpeg gif webp avif bmp tif tiff svg", "image", "Image");
register("mp3 wav ogg flac m4a aac", "audio", "Audio");
register("mp4 webm mov mkv avi", "video", "Video");
register("zip 7z rar tar gz bz2 xz", "archive", "Archive");
register("tex bib", "tex", "TeX document");
register("scala sc", "scala", "Scala");
register("groovy gvy gradle", "groovy", "Groovy");
register("clj cljs cljc cljx edn", "clojure", "Clojure");
register("ex exs", "elixir", "Elixir");
register("erl hrl", "erlang", "Erlang");
register("hs lhs", "haskell", "Haskell");
register("ml mli mll mly re rei", "ocaml", "OCaml");
register("lisp el scm ss rkt cl", "lisp", "Lisp family");
register("elm", "elm", "Elm");
register("purs", "purescript", "PureScript");
register("sol", "solidity", "Solidity");
register("vy", "vyper", "Vyper");
register("move", "move", "Move");
register("cairo", "cairo", "Cairo");
register("nim", "nim", "Nim");
register("zig zon", "zig", "Zig");
register("bicep", "bicep", "Bicep");
register("cue", "cue", "CUE");
register("dhall", "dhall", "Dhall");
register("rego", "rego", "Rego");
register("thrift", "thrift", "Thrift");
register("wgsl glsl vert frag geom tesc tese comp hlsl shader metal cu cuh", "shader", "Shader source");
register("gd gdnative gdshader", "godot", "Godot");
register("f for f77 f90 f95 f03 f08", "fortran", "Fortran");
register("adb ads", "ada", "Ada");
register("pas pp", "pascal", "Pascal");
register("cob cpy cbl", "cobol", "COBOL");
register("asm s", "assembly", "Assembly");
register("sv svh v vhd vhdl", "hdl", "Hardware description language");
register("wat wast", "wasm", "WebAssembly text");
register("proto", "proto", "Protocol Buffers");
register("prisma", "prisma", "Prisma");
register("graphql gql graphqls", "graphql", "GraphQL");
register("vue", "vue", "Vue");
register("svelte", "svelte", "Svelte");
register("astro", "astro", "Astro");
register("dockerfile", "docker", "Dockerfile");
register("mk make cmake bzl bazel", "build", "Build configuration");
register("diff patch", "diff", "Diff");
register("toml", "toml", "TOML");
register("xml xsd xsl xslt dtd", "xml", "XML");
register("env", "env", "Environment configuration");
register("lock", "lock", "Lock file");
register("pl pm", "perl", "Perl");
register("lua", "lua", "Lua");
register("m mm", "objectivec", "Objective-C source");
register("mlab mlx", "matlab", "MATLAB");
register("nix", "nix", "Nix");
register("hcl tf tfvars", "terraform", "Terraform");
register("coffee", "coffeescript", "CoffeeScript");
register("cr", "crystal", "Crystal");
register("d", "dlang", "D");
register("dylan dyl", "dylan", "Dylan");
register("e", "eiffel", "Eiffel");
register("ecl", "ecl", "ECL");
register("factor", "factor", "Factor");
register("forth fth", "forth", "Forth");
register("handlebars hbs", "handlebars", "Handlebars");
register("hx hxml", "haxe", "Haxe");
register("jade pug", "pug", "Pug");
register("j2 jinja jinja2 liquid vtl", "template", "Template");
register("ls", "livescript", "LiveScript");
register("mo", "modelica", "Modelica");
register("mps", "mps", "MPS");
register("nsh nsi", "nsis", "NSIS");
register("nt nq ttl", "rdf", "RDF data");
register("nut", "squirrel", "Squirrel");
register("oz", "oz", "Oz");
register("pig", "pig", "Apache Pig");
register("pls psql", "plsql", "PL/SQL");
register("q", "q-lang", "Q language");
register("sas", "sas", "SAS");
register("sieve", "sieve", "Sieve");
register("sml", "sml", "Standard ML");
register("sparql rq", "sparql", "SPARQL");
register("st", "smalltalk", "Smalltalk");
register("tcl", "tcl", "Tcl");
register("ttcn ttcn3 ttcnpp", "ttcn", "TTCN");
register("vb vbs", "vb", "Visual Basic");
register("webidl", "webidl", "Web IDL");
register("wl wls", "wolfram", "Wolfram Language");
register("xq xqm xquery xqy", "xquery", "XQuery");
const FAMILY_ICON_IDS: Record<string, string> = {
  python: "_python", java: "_java", javascript: "_javascript", typescript: "_typescript", c: "_c", cpp: "_cpp", csharp: "_c-sharp", fsharp: "_f-sharp", rust: "_rust", go: "_go2", ruby: "_ruby", php: "_php", swift: "_swift", kotlin: "_kotlin", dart: "_dart", julia: "_julia", r: "_R", sql: "_db", html: "_html_3", css: "_css", json: "_json", config: "_config", shell: "_shell", markdown: "_markdown", notebook: "_notebook", word: "_word", powerpoint: "_default", spreadsheet: "_xls", pdf: "_pdf", image: "_image", audio: "_audio", video: "_video", archive: "_zip", tex: "_tex_1", scala: "_scala", groovy: "_gradle", clojure: "_clojure", elixir: "_elixir", erlang: "_default", haskell: "_haskell", ocaml: "_ocaml", lisp: "_prolog", elm: "_elm", purescript: "_purescript", solidity: "_ethereum", vyper: "_ethereum", move: "_ethereum", cairo: "_ethereum", nim: "_nim", zig: "_zig", bicep: "_bicep", cue: "_config", dhall: "_config", rego: "_config", thrift: "_config", shader: "_cu", godot: "_godot", fortran: "_default", ada: "_default", pascal: "_default", cobol: "_default", assembly: "_asm", hdl: "_default", wasm: "_wasm", proto: "_default", prisma: "_prisma", graphql: "_graphql", vue: "_vue", svelte: "_svelte", astro: "_html_3", docker: "_docker", build: "_makefile", diff: "_default", toml: "_config", xml: "_xml", env: "_config", lock: "_lock", perl: "_perl", lua: "_lua", objectivec: "_c", matlab: "_R", nix: "_config", terraform: "_terraform", coffeescript: "_coffee", crystal: "_crystal", dlang: "_d", dylan: "_default", eiffel: "_default", ecl: "_default", factor: "_default", forth: "_default", handlebars: "_mustache", haxe: "_haxe", pug: "_jade", template: "_jinja", livescript: "_livescript", modelica: "_default", mps: "_default", nsis: "_windows", rdf: "_default", squirrel: "_default", oz: "_default", pig: "_default", plsql: "_db", "q-lang": "_default", sas: "_R", sieve: "_default", sml: "_ocaml", sparql: "_db", smalltalk: "_default", tcl: "_default", ttcn: "_default", vb: "_windows", webidl: "_default", wolfram: "_default", xquery: "_xml"
};
const languageIconByExtension = new Map<string, string>();
for (const language of languages) {
  const languageKeys = [language.name, ...(language.alias ?? [])].map((key) => key.toLowerCase());
  const iconId = languageKeys.map((key) => iconTheme.languageIds?.[key]).find(Boolean);
  if (!iconId) continue;
  for (const extension of language.extensions ?? []) {
    if (!languageIconByExtension.has(extension.toLowerCase())) languageIconByExtension.set(extension.toLowerCase(), iconId);
  }
}
const themeExtensionKeys = Object.keys(iconTheme.fileExtensions ?? {}).sort((left, right) => right.length - left.length);
const specialTextFileNames = new Set([...SPECIAL_TEXT_FILE_NAMES].map((name) => name.toLowerCase()));

function basenameOf(fileName: string): string {
  return fileName.split(/[\\/]/).at(-1)?.toLowerCase() ?? "";
}

function extensionOf(basename: string): string {
  const dot = basename.lastIndexOf(".");
  return dot >= 0 && dot < basename.length - 1 ? basename.slice(dot + 1) : "";
}

function specialFileIcon(basename: string): string | null {
  if (/^(dockerfile|containerfile)(\..+)?$/.test(basename) || basename === ".dockerignore") return "_docker";
  if (basename === ".env" || basename.startsWith(".env.")) return "_config";
  if (basename.startsWith("readme")) return "_info";
  if (["license", "license.txt", "copying", "notice"].includes(basename)) return "_license";
  if (["makefile", "gnumakefile", "justfile", "taskfile", "jenkinsfile", "procfile", "earthfile", "tiltfile", "brewfile", "buck", "deps", "build", "workspace"].includes(basename)) return "_makefile";
  if (["gemfile", "gemfile.lock", "rakefile", ".ruby-version"].includes(basename)) return "_ruby";
  if ([".babelrc", ".prettierrc"].includes(basename)) return "_babel";
  if ([".eslintrc", ".eslintignore", ".stylelintrc"].includes(basename)) return "_eslint";
  if ([".npmrc", ".npmignore", ".nvmrc"].includes(basename)) return "_npm";
  if ([".gitignore", ".gitattributes", ".gitmodules", ".gitconfig", ".ignore"].includes(basename)) return "_git";
  if (specialTextFileNames.has(basename)) return "_config";
  return null;
}

function themeFileIcon(basename: string): string | null {
  const exact = iconTheme.fileNames?.[basename];
  if (exact) return exact;
  for (const extension of themeExtensionKeys) {
    if (basename === extension || basename.endsWith("." + extension)) {
      const iconId = iconTheme.fileExtensions?.[extension];
      if (iconId) return iconId;
    }
  }
  return null;
}

function previewIcon(fileName: string): string | null {
  const extension = "." + extensionOf(basenameOf(fileName));
  if (extension === ".ipynb") return "_notebook";
  const type = MIME_TYPES[extension];
  if (!type) return null;
  if (type.kind === "image") return "_image";
  if (type.kind === "video") return "_video";
  if (type.kind === "audio") return "_audio";
  if (extension === ".pdf") return "_pdf";
  if ([".doc", ".docx", ".docm"].includes(extension)) return "_word";
  if ([".xls", ".xlsx", ".xlsm"].includes(extension)) return "_xls";
  return "_default";
}

function resolveIconId(fileName: string): string {
  const basename = basenameOf(fileName);
  const exact = themeFileIcon(basename);
  if (exact) return exact;
  const special = specialFileIcon(basename);
  if (special) return special;
  const extension = extensionOf(basename);
  const legacy = legacyFileTypes.get(extension);
  if (legacy) {
    const mapped = FAMILY_ICON_IDS[legacy.family];
    if (mapped) return mapped;
  }
  const languageIcon = languageIconByExtension.get(extension);
  if (languageIcon) return languageIcon;
  const preview = previewIcon(fileName);
  if (preview) return preview;
  if (TEXT_EXTENSIONS.has("." + extension) || isSpecialWorkspaceTextFileName(fileName)) return iconTheme.file ?? "_default";
  return iconTheme.file ?? "_default";
}

function titleFor(fileName: string): string {
  const basename = basenameOf(fileName);
  if (basename === ".ipynb" || basename.endsWith(".ipynb")) return "Jupyter Notebook";
  const exact = iconTheme.fileNames?.[basename];
  if (exact && basename.startsWith("readme")) return "README";
  const special = specialFileIcon(basename);
  if (special) {
    if (special === "_docker") return "Docker configuration";
    if (special === "_info") return "README";
    if (special === "_license") return "License";
    if (special === "_makefile") return "Build configuration";
    if (special === "_ruby") return "Ruby project file";
    return "Configuration file";
  }
  const extension = extensionOf(basename);
  const legacy = legacyFileTypes.get(extension);
  if (legacy) return legacy.title;
  const type = MIME_TYPES["." + extension];
  if (type?.kind === "image") return "Image";
  if (type?.kind === "audio") return "Audio";
  if (type?.kind === "video") return "Video";
  if (type?.kind === "document") return extension === "pdf" ? "PDF document" : "Document";
  return extension ? extension.toUpperCase() + " file" : "File";
}

export function FileTypeIcon({ fileName, className = "", compact = false }: { fileName: string; className?: string; compact?: boolean }) {
  const iconId = resolveIconId(fileName);
  const icon = iconTheme.iconDefinitions[iconId] ?? iconTheme.iconDefinitions[iconTheme.file ?? "_default"];
  const glyph = String.fromCodePoint(Number.parseInt(icon.fontCharacter.replace(/^\\/, ""), 16));
  const classes = ["file-type-icon", compact ? "is-compact" : "", className].filter(Boolean).join(" ");
  const title = titleFor(fileName);
  return <span className={classes} style={{ color: icon.fontColor ?? "#74808b" }} title={title} role="img" aria-label={title}>{glyph}</span>;
}
