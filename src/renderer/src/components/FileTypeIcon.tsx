type FileType = { label: string; family: string; title: string };

const TYPES: Record<string, FileType> = {};
const COLORS: Record<string, string> = {
  python: "#3776ab", java: "#a5382a", javascript: "#b79512", typescript: "#3178c6", c: "#525f91", cpp: "#315b9a", csharp: "#68217a", fsharp: "#378bba", rust: "#a65a34", go: "#007d9c", ruby: "#a91401", php: "#6675aa", swift: "#e45b28", kotlin: "#7355b5", dart: "#087ca4", julia: "#9458a6", r: "#276dc3", sql: "#ba792c", html: "#e34f26", css: "#286fbc", json: "#806b21", config: "#72808d", shell: "#4b7852", markdown: "#555f6b", notebook: "#df7924", word: "#185abd", powerpoint: "#c43e1c", spreadsheet: "#107c41", pdf: "#c43b34", image: "#627eac", audio: "#8258a8", video: "#ad4457", archive: "#8b6c32", tex: "#448c6b", generic: "#66717e"
};
const FALLBACK_COLORS = ["#006f9c", "#8a4d8f", "#607d35", "#a14a28", "#42669c", "#886a24", "#42796d", "#88564b", "#6b5ca5", "#53758e"];
function register(extensions: string, label: string, family: string, title: string) {
  for (const extension of extensions.split(" ")) TYPES[extension] = { label, family, title };
}

register("py pyi pyw pyx pxd pxi", "Py", "python", "Python");
register("java", "Java", "java", "Java");
register("js jsx mjs cjs", "JS", "javascript", "JavaScript");
register("ts tsx mts cts", "TS", "typescript", "TypeScript");
register("c h ino", "C", "c", "C / Arduino");
register("cc cpp cxx hpp hh hxx", "C++", "cpp", "C++");
register("cs", "C#", "csharp", "C#");
register("fs fsx", "F#", "fsharp", "F#");
register("rs", "Rs", "rust", "Rust");
register("go mod sum", "Go", "go", "Go");
register("rb rake gemspec", "Rb", "ruby", "Ruby");
register("php", "Php", "php", "PHP");
register("swift", "Sw", "swift", "Swift");
register("kt kts", "Kt", "kotlin", "Kotlin");
register("dart", "Da", "dart", "Dart");
register("jl", "Jl", "julia", "Julia");
register("r rmd", "R", "r", "R");
register("sql", "SQL", "sql", "SQL");
register("html htm xhtml", "5", "html", "HTML");
register("css scss sass less", "#", "css", "Stylesheet");
register("json jsonc json5 jsonl ndjson map jsonld", "{}", "json", "JSON");
register("yaml yml ini cfg conf properties env", "Y", "config", "Configuration");
register("sh bash zsh fish ps1 psm1 bat cmd", ">_", "shell", "Shell script");
register("md mdx markdown mkd mdown rst adoc asciidoc org textile typ typst", "M↓", "markdown", "Markdown");
register("ipynb", "Nb", "notebook", "Jupyter Notebook");
register("doc docx docm odt rtf", "W", "word", "Word document");
register("ppt pptx pptm odp", "P", "powerpoint", "PowerPoint presentation");
register("xls xlsx xlsm xlsb ods csv tsv", "X", "spreadsheet", "Spreadsheet");
register("pdf", "PDF", "pdf", "PDF");
register("png jpg jpeg gif webp avif bmp tif tiff svg", "▧", "image", "Image");
register("mp3 wav ogg flac m4a aac", "♫", "audio", "Audio");
register("mp4 webm mov mkv avi", "▶", "video", "Video");
register("zip 7z rar tar gz bz2 xz", "ZIP", "archive", "Archive");
register("tex bib", "TeX", "tex", "TeX document");
register("scala sc", "Sc", "scala", "Scala");
register("groovy gvy gradle", "Gr", "groovy", "Groovy");
register("clj cljs cljc cljx edn", "Clj", "clojure", "Clojure");
register("ex exs", "Ex", "elixir", "Elixir");
register("erl hrl", "Er", "erlang", "Erlang");
register("hs lhs", "Hs", "haskell", "Haskell");
register("ml mli mll mly re rei", "ML", "ocaml", "OCaml");
register("lisp el scm ss rkt cl", "λ", "lisp", "Lisp family");
register("elm", "Elm", "elm", "Elm");
register("purs", "Ps", "purescript", "PureScript");
register("sol", "Sol", "solidity", "Solidity");
register("vy", "Vy", "vyper", "Vyper");
register("move", "Mv", "move", "Move");
register("cairo", "Ca", "cairo", "Cairo");
register("nim", "Nm", "nim", "Nim");
register("zig zon", "Zig", "zig", "Zig");
register("bicep", "Bi", "bicep", "Bicep");
register("cue", "Cue", "cue", "CUE");
register("dhall", "Dh", "dhall", "Dhall");
register("rego", "Re", "rego", "Rego");
register("thrift", "Th", "thrift", "Thrift");
register("wgsl glsl vert frag geom tesc tese comp hlsl shader metal cu cuh", "GPU", "shader", "Shader source");
register("gd gdnative gdshader", "Gd", "godot", "Godot");
register("f for f77 f90 f95 f03 f08", "F", "fortran", "Fortran");
register("adb ads", "Ada", "ada", "Ada");
register("pas pp", "Pas", "pascal", "Pascal");
register("cob cpy cbl", "Cob", "cobol", "COBOL");
register("asm s", "Asm", "assembly", "Assembly");
register("sv svh v vhd vhdl", "HDL", "hdl", "Hardware description language");
register("wat wast", "Wasm", "wasm", "WebAssembly text");
register("proto", "RPC", "proto", "Protocol Buffers");
register("prisma", "Pr", "prisma", "Prisma");
register("graphql gql graphqls", "GQL", "graphql", "GraphQL");
register("vue", "Vue", "vue", "Vue");
register("svelte", "Svelte", "svelte", "Svelte");
register("astro", "Astro", "astro", "Astro");
register("dockerfile", "Docker", "docker", "Dockerfile");
register("mk make cmake bzl bazel", "Build", "build", "Build configuration");
register("diff patch", "Diff", "diff", "Diff");
register("toml", "TOML", "toml", "TOML");
register("xml xsd xsl xslt dtd", "XML", "xml", "XML");
register("env", "ENV", "env", "Environment configuration");
register("lock", "Lock", "lock", "Lock file");
register("pl pm", "Pl", "perl", "Perl");
register("lua", "Lua", "lua", "Lua");
register("m mm", "Obj-C", "objectivec", "Objective-C source");
register("mlab mlx", "MAT", "matlab", "MATLAB");
register("nix", "Nix", "nix", "Nix");
register("hcl tf tfvars", "TF", "terraform", "Terraform");
register("coffee", "Coffee", "coffeescript", "CoffeeScript");
register("cr", "Cr", "crystal", "Crystal");
register("d", "D", "dlang", "D");
register("dylan dyl", "Dy", "dylan", "Dylan");
register("e", "E", "eiffel", "Eiffel");
register("ecl", "ECL", "ecl", "ECL");
register("factor", "Fa", "factor", "Factor");
register("forth fth", "Fth", "forth", "Forth");
register("handlebars hbs", "Hbs", "handlebars", "Handlebars");
register("hx hxml", "Hx", "haxe", "Haxe");
register("jade pug", "Pug", "pug", "Pug");
register("j2 jinja jinja2 liquid vtl", "Tpl", "template", "Template");
register("ls", "Ls", "livescript", "LiveScript");
register("mo", "Mo", "modelica", "Modelica");
register("mps", "MPS", "mps", "MPS");
register("nsh nsi", "NSIS", "nsis", "NSIS");
register("nt nq ttl", "RDF", "rdf", "RDF data");
register("nut", "Sq", "squirrel", "Squirrel");
register("oz", "Oz", "oz", "Oz");
register("pig", "Pig", "pig", "Apache Pig");
register("pls psql", "PL", "plsql", "PL/SQL");
register("q", "Q", "q-lang", "Q language");
register("sas", "SAS", "sas", "SAS");
register("sieve", "Sieve", "sieve", "Sieve");
register("sml", "SML", "sml", "Standard ML");
register("sparql rq", "SPARQL", "sparql", "SPARQL");
register("st", "ST", "smalltalk", "Smalltalk");
register("tcl", "Tcl", "tcl", "Tcl");
register("ttcn ttcn3 ttcnpp", "TTCN", "ttcn", "TTCN");
register("vb vbs", "VB", "vb", "Visual Basic");
register("webidl", "IDL", "webidl", "Web IDL");
register("wl wls", "Wol", "wolfram", "Wolfram Language");
register("xq xqm xquery xqy", "XQ", "xquery", "XQuery");

function getExtension(fileName: string): string {
  const basename = fileName.split(/[\\/]/).at(-1) ?? fileName;
  const dot = basename.lastIndexOf(".");
  return dot >= 0 ? basename.slice(dot + 1).toLowerCase() : "";
}

function getFileType(fileName: string): FileType {
  const basename = fileName.split(/[\\/]/).at(-1)?.toLowerCase() ?? "";
  const special = basename === "dockerfile" || basename.startsWith("dockerfile.") || basename === "containerfile" ? "docker"
    : ["makefile", "gnumakefile", "justfile", "taskfile", "jenkinsfile", "procfile", "earthfile"].includes(basename) ? "build"
      : ["cmakelists.txt"].includes(basename) ? "build"
        : [".gitignore", ".gitattributes", ".gitmodules", ".editorconfig", ".npmrc", ".prettierrc", ".eslintrc", ".env"].includes(basename) ? "config" : "";
  if (special) return { label: special === "docker" ? "Docker" : special === "build" ? "Build" : "Cfg", family: special, title: special === "docker" ? "Dockerfile" : special === "build" ? "Build configuration" : "Configuration" };
  const extension = getExtension(fileName);
  return TYPES[extension] ?? { label: extension ? extension.slice(0, 4).toUpperCase() : "·", family: extension ? `ext-${extension.replace(/[^a-z0-9_-]/gi, "")}` : "generic", title: extension ? `${extension.toUpperCase()} file` : "File" };
}

export function FileTypeIcon({ fileName, className = "", compact = false }: { fileName: string; className?: string; compact?: boolean }) {
  const type = getFileType(fileName);
  const colorHash = [...type.family].reduce((value, character) => (value * 31 + character.charCodeAt(0)) >>> 0, 7);
  const color = COLORS[type.family] ?? FALLBACK_COLORS[colorHash % FALLBACK_COLORS.length];
  return <span className={`file-type-icon file-type-icon--${type.family}${type.label.length > 3 ? " is-wide" : ""}${compact ? " is-compact" : ""}${className ? ` ${className}` : ""}`} style={{ backgroundColor: color }} title={type.title} aria-hidden="true">{type.label}</span>;
}
