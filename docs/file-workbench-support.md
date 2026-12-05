# 工作区文件类型与图标映射

本清单直接对应 `src/shared/workspaceFileTypes.ts`：主进程据此决定文件是否可编辑或预览，Renderer 使用同一张表显示类型图标。

## 支持范围

- 文本编辑器扩展名：328 种。
- 预览扩展名：46 种；另有 Jupyter Notebook（`.ipynb`）。
- 总计：375 种不同扩展名。CSV 和 TSV 在打开时进入表格预览，不进入纯文本编辑器。
- 精确识别的无扩展名/特殊文件名：50 种；此外支持 `.env.*`、`Dockerfile.*`、`Containerfile.*`。

### 文本编辑器扩展名

包含源码、配置、文档标记、查询语言、构建定义、日志和 man page 后缀；是否有语法高亮与是否可打开是两回事，未提供专用语法时仍以纯文本编辑。

```text
.txt  .text  .log  .md  .mdx  .markdown  .mkd  .rst  .adoc  .asciidoc  .org  .textile
.tex  .latex  .ltx  .sty  .cls  .bib  .bibtex  .typ  .typst  .json  .jsonc  .json5
.jsonl  .ndjson  .map  .xml  .xsd  .xsl  .xslt  .xquery  .toml  .ini  .cfg  .conf
.properties  .env  .yaml  .yml  .hcl  .tf  .tfvars  .nix  .html  .htm  .xhtml  .css
.scss  .sass  .less  .styl  .js  .jsx  .mjs  .cjs  .ts  .tsx  .mts  .cts
.vue  .svelte  .astro  .graphql  .gql  .py  .pyi  .pyx  .pxd  .pxi  .pyw  .rs
.go  .mod  .sum  .java  .kt  .kts  .scala  .sc  .groovy  .gvy  .gradle  .clj
.cljs  .cljc  .cljx  .edn  .dart  .swift  .m  .mm  .h  .c  .ino  .cc
.cpp  .cxx  .hh  .hpp  .hxx  .cs  .fs  .fsi  .fsx  .php  .php3  .php4
.php5  .php7  .phtml  .rb  .rake  .gemspec  .r  .rmd  .jl  .lua  .pl  .pm
.hs  .lhs  .elm  .ex  .exs  .erl  .hrl  .ml  .mli  .mll  .mly  .re
.rei  .cl  .lisp  .el  .scm  .ss  .rkt  .purs  .v  .sv  .svh  .vhd
.vhdl  .f  .for  .f77  .f90  .f95  .f03  .f08  .adb  .ads  .pas  .pp
.cob  .cpy  .cbl  .asm  .s  .wat  .wast  .proto  .prisma  .sql  .psql  .sh
.bash  .ksh  .zsh  .fish  .ps1  .psm1  .psd1  .bat  .cmd  .awk  .sed  .mk
.cmake  .cmake.in  .bazel  .bzl  .diff  .patch  .psv  .apl  .asc  .asn  .asn1  .bf
.c++  .++  .cql  .coffee  .cr  .cyp  .cypher  .d  .dtd  .dylan  .dyl  .e
.ecl  .factor  .feature  .forth  .fth  .fun  .gss  .handlebars  .hbs  .hx  .hxml  .j2
.jade  .jinja  .jinja2  .jsonld  .liquid  .ls  .mbox  .mo  .mps  .mrc  .msc  .mscgen
.mscin  .msgenny  .nq  .nsh  .nsi  .nt  .nut  .oz  .pig  .pls  .pro  .pug
.q  .rq  .sas  .sieve  .sig  .siv  .smackspec  .sml  .sparql  .spec  .st  .tcl
.ttcn  .ttcn3  .ttcnpp  .ttl  .vb  .vbs  .vtl  .webidl  .wl  .wls  .xq  .xqm
.xqy  .xu  .xy  .ys  .z80  .sol  .vy  .move  .cairo  .nim  .zig  .zon
.bicep  .cue  .dhall  .pkl  .rego  .ron  .thrift  .graphqls  .wgsl  .glsl  .vert  .frag
.geom  .tesc  .tese  .comp  .hlsl  .shader  .gd  .gdnative  .gdshader  .rhai  .lean  .idr
.agda  .bqn  .j  .qnt  .cu  .cuh  .metal  .sln  .csproj  .vbproj  .fsproj  .vcxproj
.props  .targets  .xaml  .resx  .lock  .in  .build  .1  .2  .3  .4  .5
.6  .7  .8  .9
```

### 预览扩展名

#### 图像文件

.png、.jpg、.jpeg、.webp、.gif、.avif、.bmp

#### 视频文件

.mp4、.webm、.ogv、.mov、.m4v、.mkv、.avi、.wmv、.mpg、.mpeg

#### 音频文件

.mp3、.wav、.m4a、.aac、.ogg、.opus、.flac、.aif、.aiff、.mid、.midi、.wma、.oga

#### 文档、表格及矢量图预览

.csv、.doc、.docm、.docx、.pdf、.ppsx、.ppt、.pptm、.pptx、.svg、.tif、.tiff、.tsv、.xls、.xlsm、.xlsx

#### Jupyter Notebook

`.ipynb` 使用 Notebook 预览/编辑面板。

### 特殊文件名

精确识别：

```text
.gitignore  .gitattributes  .gitmodules  .gitconfig  .dockerignore  .gcloudignore
.ignore  .htaccess  .flowconfig  .editorconfig  .npmrc  .npmignore
.nvmrc  .prettierrc  .eslintignore  .browserslistrc  .babelrc  .eslintrc
.stylelintrc  .yarnrc  .python-version  .ruby-version  .tool-versions  .watchmanconfig
dockerfile  containerfile  makefile  gnumakefile  cmakelists.txt  justfile
taskfile  jenkinsfile  procfile  gemfile  gemfile.lock  rakefile
vagrantfile  license  license.txt  copying  notice  readme
readme.txt  build  workspace  buck  deps  tiltfile
earthfile  brewfile
```

## 图标解析映射

文件图标使用随应用离线打包的 Seti 字体字形和关联表，不访问网络，也不为每个扩展名单独加载图片。解析顺序如下：

1. Seti 文件名和扩展名关联（包括复合扩展名）。
2. MicroLink 特殊文件名关联（README、LICENSE、Dockerfile、环境配置、Git 配置、构建文件等）。
3. MicroLink 语言/格式族映射，覆盖当前已有的语言和常见文件家族。
4. CodeMirror 语言标识映射，以及预览类型的图像、视频、音频、PDF、Word、Excel 图标族。
5. 其余文件显示主题的通用文件图标。

映射优先使用文件名，再使用最长匹配的复合扩展名，之后匹配单扩展名；例如 `README.md` 会优先显示 README 图标。
图标是透明字形，不再用带缩写的彩色方块。字体颜色来自图标主题，暗色模式通过现有画布反转补偿规则保留图标原色。

## 上游资源与体积

Seti 文件名/扩展名/语言关联表含 238 个扩展关联、101 个文件名关联和 383 个图标定义；字体文件约 37 KB，关联表约 55 KB。MicroLink 的应用族映射补充了工作台支持表中 Seti 未列出的文件类型。
第三方来源和 MIT 许可文本见 `src/renderer/src/assets/file-icons/LICENSES.md`；构建后的应用也会在 `third-party/file-icons-LICENSES.md` 携带一份。
