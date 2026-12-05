import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Crepe } from "@milkdown/crepe";
import { editorViewCtx } from "@milkdown/kit/core";
import { uploadConfig } from "@milkdown/kit/plugin/upload";
import { X } from "lucide-react";
import { createPortal } from "react-dom";
import type { AppLanguage } from "@shared/contracts/application";
import "@milkdown/crepe/theme/common/style.css";
import "@milkdown/crepe/theme/frame.css";

interface Props {
  fileName: string;
  workspaceId: string;
  folderIndex: number;
  relativePath: string;
  content: string;
  revision: number;
  zoomPercent: number;
  language: AppLanguage;
  onChange: (content: string) => void;
  onError: (message: string) => void;
  t: (key: string) => string;
}

interface ImageInsertRange {
  from: number;
  to: number;
  text: string;
  alt: string;
  left: number;
  top: number;
}

interface ImageSyntaxPopover {
  syntax: string;
  left: number;
  top: number;
  position: number;
  theme: string;
  error?: string;
}

// Milkdown creates its editor asynchronously. React StrictMode mounts effects
// twice in development, so serialize editors that share the same host element
// until the previous instance has finished destroying itself.
const editorHostTails = new WeakMap<HTMLElement, Promise<void>>();

function fileUrlToPath(value: string): string {
  try {
    const url = new URL(value);
    let filePath = decodeURIComponent(url.pathname);
    if (/^\/[a-zA-Z]:\//.test(filePath)) filePath = filePath.slice(1);
    if (url.hostname && url.hostname.toLowerCase() !== "localhost") return `\\\\${url.hostname}${filePath.replace(/\//g, "\\")}`;
    return filePath;
  } catch { return value; }
}

function unescapeMarkdownImagePart(value: string): string {
  return value.replace(/\\([\\`*_{}\[\]()#+\-.!>])/g, "$1");
}

function formatMarkdownImageSyntax(alt: string, src: string): string {
  const safeAlt = alt.replace(/\\/g, "\\\\").replace(/\]/g, "\\]");
  const destination = /[\s<>]/.test(src) ? `<${src}>` : src.replace(/[()]/g, "\\$&");
  return `![${safeAlt}](${destination})`;
}

function parseMarkdownImageSyntax(value: string): { alt: string; src: string } | null {
  const syntax = value.trim();
  if (!syntax.startsWith("![")) return null;

  let altEnd = 2;
  for (; altEnd < syntax.length; altEnd += 1) {
    if (syntax[altEnd] === "\\") { altEnd += 1; continue; }
    if (syntax[altEnd] === "]") break;
  }
  if (syntax[altEnd] !== "]" || syntax[altEnd + 1] !== "(") return null;

  let cursor = altEnd + 2;
  while (/\s/.test(syntax[cursor] ?? "")) cursor += 1;
  let src = "";
  if (syntax[cursor] === "<") {
    const start = ++cursor;
    while (cursor < syntax.length && syntax[cursor] !== ">") {
      if (syntax[cursor] === "\\") cursor += 1;
      cursor += 1;
    }
    if (syntax[cursor] !== ">") return null;
    src = syntax.slice(start, cursor);
    cursor += 1;
    while (/\s/.test(syntax[cursor] ?? "")) cursor += 1;
  } else {
    const start = cursor;
    let nesting = 0;
    while (cursor < syntax.length) {
      const character = syntax[cursor];
      if (character === "\\") { cursor += 2; continue; }
      if (character === "(" ) nesting += 1;
      else if (character === ")") {
        if (nesting === 0) break;
        nesting -= 1;
      }
      cursor += 1;
    }
    src = syntax.slice(start, cursor).trim();
  }

  if (!src || syntax[cursor] !== ")" || cursor !== syntax.length - 1) return null;
  return {
    alt: unescapeMarkdownImagePart(syntax.slice(2, altEnd)),
    src: unescapeMarkdownImagePart(src)
  };
}

/** Typora-style Markdown editing with math, tables, and highlighted code blocks. */
export function MarkdownEditorSurface({ fileName, workspaceId, folderIndex, relativePath, content, revision, zoomPercent, language, onChange, onError, t }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const onChangeRef = useRef(onChange);
  const currentMarkdownRef = useRef(content);
  const editorRef = useRef<Crepe | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const imageInsertRangeRef = useRef<ImageInsertRange | null>(null);
  const onErrorRef = useRef(onError);
  const imagePreviewCacheRef = useRef(new Map<string, Promise<string>>());
  const [failed, setFailed] = useState(false);
  const [imagePrompt, setImagePrompt] = useState<ImageInsertRange | null>(null);
  const [imageSyntax, setImageSyntax] = useState<ImageSyntaxPopover | null>(null);
  onChangeRef.current = onChange;
  onErrorRef.current = onError;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    setFailed(false);
    setImagePrompt(null);
    setImageSyntax(null);
    onErrorRef.current("");
    let disposed = false;
    let initialized = false;
    let editor: Crepe | null = null;
    let created: Promise<unknown> | null = null;
    let imageObserver: MutationObserver | null = null;
    const previousHostLifecycle = editorHostTails.get(host) ?? Promise.resolve();
    let releaseHostLifecycle!: () => void;
    const hostLifecycle = new Promise<void>((resolve) => { releaseHostLifecycle = resolve; });
    const hostTail = previousHostLifecycle.catch(() => undefined).then(() => hostLifecycle);
    editorHostTails.set(host, hostTail);
    let hostLifecycleReleased = false;
    const releaseHostSlot = () => {
      if (hostLifecycleReleased) return;
      hostLifecycleReleased = true;
      releaseHostLifecycle();
      if (editorHostTails.get(host) === hostTail) editorHostTails.delete(host);
    };
    imagePreviewCacheRef.current.clear();
    const proxyImageUrl = (source: string): Promise<string> | string => {
      if (/^(?:https?:|data:image\/|blob:|microlink-image:)/i.test(source)) return source;
      const isFileUrl = /^file:\/\//i.test(source);
      const isAbsolutePath = /^[a-zA-Z]:[\\/]/.test(source) || source.startsWith("\\\\");
      if (isFileUrl || isAbsolutePath) {
        return window.microlink.previewWorkspaceImage(isFileUrl ? fileUrlToPath(source) : source).then((url) => {
          if (url) return url;
          onErrorRef.current(t("workbenchMarkdownImageUnavailable"));
          return "";
        });
      }
      if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(source)) return "";
      const cached = imagePreviewCacheRef.current.get(source);
      if (cached) return cached;
      const pending = window.microlink.previewWorkspaceMarkdownImage(workspaceId, folderIndex, relativePath, source).then((url) => {
        if (url) return url;
        onErrorRef.current(t("workbenchMarkdownImageUnavailable"));
        return "";
      });
      imagePreviewCacheRef.current.set(source, pending);
      return pending;
    };
    const uploadImage = async (file: File): Promise<string> => {
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const result = await window.microlink.importWorkspaceMarkdownImage(workspaceId, folderIndex, relativePath, file.name, bytes);
        imagePreviewCacheRef.current.delete(result.relativePath);
        return result.relativePath;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        onErrorRef.current(message);
        throw error;
      }
    };
    const featureConfigs = {
        // Crepe's virtual cursor intentionally hides the browser caret. Keep
        // the native caret so it remains visible with the app's inverted theme.
        [Crepe.Feature.Cursor]: { virtual: false },
        [Crepe.Feature.Placeholder]: { text: t("workbenchMarkdownPlaceholder"), mode: "block" as const },
        [Crepe.Feature.Toolbar]: {
          boldLabel: t("workbenchMarkdownBold"),
          italicLabel: t("workbenchMarkdownItalic"),
          codeLabel: t("workbenchMarkdownInlineCode"),
          linkLabel: t("workbenchMarkdownLink"),
          strikethroughLabel: t("workbenchMarkdownStrikethrough"),
          latexLabel: t("workbenchMarkdownLatex")
        },
        [Crepe.Feature.LinkTooltip]: {
          editButton: t("workbenchMarkdownEditLink"),
          removeButton: t("workbenchMarkdownRemoveLink"),
          confirmButton: t("workbenchMarkdownConfirmLink"),
          inputPlaceholder: t("workbenchMarkdownLinkPlaceholder")
        },
        [Crepe.Feature.CodeMirror]: {
          // Crepe's basic setup already installs CodeMirror's single
          // autocompletion state field. Do not add a second instance here:
          // duplicate state fields can abort Markdown editor initialization.
          // Language packs are used for tokenization only; this component adds
          // no completion sources, so code blocks remain highlighting-focused.
          searchPlaceholder: t("workbenchMarkdownSearchLanguage"),
          copyText: t("workbenchMarkdownCopyCode"),
          noResultText: t("workbenchMarkdownNoLanguage"),
          previewToggleText: (previewOnlyMode: boolean) => t(previewOnlyMode ? "workbenchMarkdownEditCode" : "workbenchMarkdownHideCode")
        }
      };
    const installEditorHandlers = (instance: Crepe) => {
      instance.editor.config((ctx) => ctx.update(uploadConfig.key, (previous) => ({
        ...previous,
        uploader: async (files, schema) => {
          const imageType = schema.nodes.image;
          if (!imageType) return [];
          const imageFiles = Array.from(files).filter((file) => file.type.startsWith("image/") || /\.(?:png|jpe?g|webp|gif|avif|bmp|tiff?|svg)$/i.test(file.name));
          return Promise.all(imageFiles.map(async (file) => {
            const src = await uploadImage(file);
            const alt = file.name.replace(/\.[^.]+$/, "").trim() || t("workbenchMarkdownImageUpload");
            return imageType.create({ src, alt, title: "" });
          }));
        }
      })));
      instance.on((listener) => listener.markdownUpdated((_ctx, markdown) => {
        currentMarkdownRef.current = markdown;
        if (initialized) onChangeRef.current(markdown);
      }));
    };
    const createEditor = (recovery = false) => {
      const features = {
        [Crepe.Feature.AI]: false,
        [Crepe.Feature.BlockEdit]: false,
        [Crepe.Feature.CodeMirror]: true,
        // Keep normal Markdown image nodes so saved content remains
        // ![description](relative/path.png), including a meaningful alt label.
        [Crepe.Feature.ImageBlock]: false,
        [Crepe.Feature.Latex]: true,
        [Crepe.Feature.LinkTooltip]: !recovery,
        [Crepe.Feature.ListItem]: true,
        [Crepe.Feature.Placeholder]: !recovery,
        [Crepe.Feature.Table]: true,
        [Crepe.Feature.Toolbar]: !recovery,
        [Crepe.Feature.Cursor]: !recovery
      };
      const instance = new Crepe({ root: host, defaultValue: currentMarkdownRef.current, features, featureConfigs });
      installEditorHandlers(instance);
      return instance;
    };
    const proxyImageElement = (image: HTMLImageElement) => {
      const source = image.getAttribute("src")?.trim() ?? "";
      if (!source || /^(?:https?:|data:image\/|blob:|microlink-image:)/i.test(source)) return;
      if (image.dataset.workspaceImageSource === source && image.dataset.workspaceImageResolved === "pending") return;
      image.dataset.workspaceImageSource = source;
      image.dataset.workspaceImageResolved = "pending";
      void Promise.resolve(proxyImageUrl(source)).then((url) => {
        if (disposed || !image.isConnected || image.dataset.workspaceImageSource !== source) return;
        if (!url) {
          image.dataset.workspaceImageResolved = "failed";
          image.removeAttribute("src");
          image.classList.add("workspace-markdown-image-unavailable");
          return;
        }
        image.dataset.workspaceImageResolved = "true";
        image.classList.remove("workspace-markdown-image-unavailable");
        image.addEventListener("error", () => {
          if (disposed || !image.isConnected) return;
          image.dataset.workspaceImageResolved = "failed";
          image.classList.add("workspace-markdown-image-unavailable");
          onErrorRef.current(t("workbenchMarkdownImageUnavailable"));
        }, { once: true });
        image.setAttribute("src", url);
      }).catch(() => {
        if (!disposed && image.isConnected && image.dataset.workspaceImageSource === source) {
          image.dataset.workspaceImageResolved = "failed";
          image.removeAttribute("src");
          image.classList.add("workspace-markdown-image-unavailable");
          onErrorRef.current(t("workbenchMarkdownImageUnavailable"));
        }
      });
    };
    imageObserver = new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === "attributes" && record.target instanceof HTMLImageElement) proxyImageElement(record.target);
        for (const node of record.addedNodes) {
          if (node instanceof HTMLImageElement) proxyImageElement(node);
          if (node instanceof HTMLElement) node.querySelectorAll("img").forEach(proxyImageElement);
        }
      }
    });
    const refreshImagePrompt = () => {
      if (!editor || !initialized || disposed) return;
      const activeEditor = editor;
      // Milkdown's action API is synchronous. A null result is expected when
      // the current selection cannot host an image prompt; normalize it to a
      // promise instead of calling `.then` on that null value.
      void Promise.resolve().then(() => {
        if (disposed) return null;
        return activeEditor.editor.action((ctx) => {
          const view = ctx.get(editorViewCtx);
          const selection = view.state.selection;
          if (!selection.empty || !selection.$from.parent.isTextblock) return null;
          const beforeCursor = selection.$from.parent.textContent.slice(0, selection.$from.parentOffset);
          const match = /!\[([^\]\r\n]*)\]\(\s*$/.exec(beforeCursor);
          if (!match) return null;
          const coordinates = view.coordsAtPos(selection.to);
          const frame = host.getBoundingClientRect();
          const left = Math.max(8, Math.min(coordinates.left - frame.left, frame.width - 230));
          const top = Math.max(8, Math.min(coordinates.bottom - frame.top + 5, frame.height - 42));
          return { from: selection.from - match[0].length, to: selection.to, text: match[0], alt: match[1], left, top };
        });
      }).then((suggestion) => {
        if (disposed) return;
        imageInsertRangeRef.current = suggestion;
        setImagePrompt(suggestion);
        if (suggestion) setImageSyntax(null);
      }).catch(() => undefined);
    };
    const showImageSyntax = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof HTMLImageElement) || !host.contains(target)) return;
      event.preventDefault();
      event.stopPropagation();
      const source = target.dataset.workspaceImageSource || target.getAttribute("src") || "";
      const alt = target.getAttribute("alt") || "";
      const imageRect = target.getBoundingClientRect();
      const popoverWidth = Math.min(560, window.innerWidth - 16);
      const left = Math.max(8, Math.min(imageRect.left, window.innerWidth - popoverWidth - 8));
      const top = Math.max(8, imageRect.top - 46);
      const position = editor?.editor.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        const imageType = view.state.schema.nodes.image;
        let anchor = 0;
        try { anchor = view.posAtDOM(target, 0); } catch { /* Fall back to the nearest matching image node. */ }
        const candidates: Array<{ position: number; score: number }> = [];
        view.state.doc.descendants((node, nodePosition) => {
          if (node.type !== imageType) return;
          const matchesSource = node.attrs.src === source;
          const matchesAlt = node.attrs.alt === alt;
          if (!matchesSource && !matchesAlt) return;
          const score = (matchesSource ? 0 : 100000) + Math.abs(nodePosition - anchor);
          candidates.push({ position: nodePosition, score });
        });
        candidates.sort((leftCandidate, rightCandidate) => leftCandidate.score - rightCandidate.score);
        return candidates[0]?.position ?? null;
      });
      if (position == null) { setImageSyntax(null); return; }
      setImagePrompt(null);
      setImageSyntax({ syntax: formatMarkdownImageSyntax(alt, source), left, top, position, theme: host.closest(".app-shell")?.getAttribute("data-theme") ?? "light" });
    };
    const onImagePointerDown = (event: MouseEvent) => {
      if (event.target instanceof HTMLImageElement && host.contains(event.target)) {
        // Keep the image node intact; clicking it only reveals its source syntax.
        event.preventDefault();
        event.stopPropagation();
      }
    };
    const dismissImageSyntax = () => setImageSyntax(null);
    const onEditorCreated = () => {
      initialized = true;
      onErrorRef.current("");
      host.querySelectorAll("img").forEach(proxyImageElement);
      if (!disposed) refreshImagePrompt();
    };
    const recoverEditor = async (firstError: unknown) => {
      console.warn("[MicroLink] Markdown editor startup failed; retrying with optional UI features disabled.", firstError);
      try {
        const failedEditor = editor;
        await failedEditor?.destroy().catch(() => undefined);
        if (editorRef.current === failedEditor) editorRef.current = null;
        editor = null;
        if (disposed) return;
        host.replaceChildren();
        editor = createEditor(true);
        editorRef.current = editor;
        created = editor.create();
        await created;
        if (!disposed) onEditorCreated();
      } catch (recoveryError) {
        const brokenEditor = editor;
        await brokenEditor?.destroy().catch(() => undefined);
        if (editorRef.current === brokenEditor) editorRef.current = null;
        editor = null;
        host.replaceChildren();
        if (!disposed) {
          const detail = recoveryError instanceof Error ? recoveryError.message : String(recoveryError);
          console.error("[MicroLink] Markdown editor recovery failed.", recoveryError);
          onErrorRef.current(`${t("workbenchMarkdownEditorInitFailed")} (${detail})`);
          setFailed(true);
        }
        releaseHostSlot();
      }
    };
    const startup = previousHostLifecycle.catch(() => undefined).then(async () => {
      if (disposed) return;
      imageObserver?.observe(host, { childList: true, subtree: true, attributes: true, attributeFilter: ["src"] });
      host.addEventListener("input", refreshImagePrompt);
      host.addEventListener("keyup", refreshImagePrompt);
      host.addEventListener("mouseup", refreshImagePrompt);
      host.addEventListener("click", showImageSyntax, true);
      host.addEventListener("mousedown", onImagePointerDown, true);
      window.addEventListener("scroll", dismissImageSyntax, true);
      window.addEventListener("resize", dismissImageSyntax);
      editor = createEditor();
      editorRef.current = editor;
      created = editor.create();
      try {
        await created;
        if (!disposed) onEditorCreated();
      } catch (error) {
        if (!disposed) await recoverEditor(error);
      }
    });
    void startup.catch(async (error: unknown) => {
      const brokenEditor = editor;
      if (editorRef.current === brokenEditor) editorRef.current = null;
      editor = null;
      await brokenEditor?.destroy().catch(() => undefined);
      host.replaceChildren();
      releaseHostSlot();
      if (disposed) return;
      const detail = error instanceof Error ? error.message : String(error);
      console.error("[MicroLink] Markdown editor setup failed.", error);
      onErrorRef.current(`${t("workbenchMarkdownEditorInitFailed")} (${detail})`);
      setFailed(true);
    });
    return () => {
      disposed = true;
      imageObserver?.disconnect();
      host.removeEventListener("input", refreshImagePrompt);
      host.removeEventListener("keyup", refreshImagePrompt);
      host.removeEventListener("mouseup", refreshImagePrompt);
      host.removeEventListener("click", showImageSyntax, true);
      host.removeEventListener("mousedown", onImagePointerDown, true);
      window.removeEventListener("scroll", dismissImageSyntax, true);
      window.removeEventListener("resize", dismissImageSyntax);
      void startup.catch(() => undefined).then(async () => {
        const mountedEditor = editor;
        if (editorRef.current === mountedEditor) editorRef.current = null;
        await mountedEditor?.destroy().catch(() => undefined);
        host.replaceChildren();
        releaseHostSlot();
      });
    };
  }, [fileName, workspaceId, folderIndex, relativePath, revision, language, t]);

  const style = { "--workspace-zoom": zoomPercent / 100 } as CSSProperties;
  const insertImage = async (file: File) => {
    const insertionRange = imageInsertRangeRef.current;
    imageInsertRangeRef.current = null;
    setImagePrompt(null);
    try {
      const source = await window.microlink.importWorkspaceMarkdownImage(workspaceId, folderIndex, relativePath, file.name, new Uint8Array(await file.arrayBuffer()));
      imagePreviewCacheRef.current.delete(source.relativePath);
      await editorRef.current?.editor.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        const imageType = view.state.schema.nodes.image;
        if (!imageType) throw new Error("The Markdown image feature is unavailable.");
        if (insertionRange && view.state.doc.textBetween(insertionRange.from, insertionRange.to) !== insertionRange.text) {
          throw new Error(t("workbenchMarkdownImagePromptExpired"));
        }
        const description = insertionRange?.alt.trim() || file.name.replace(/\.[^.]+$/, "").trim() || t("workbenchMarkdownImageUpload");
        const image = imageType.create({ src: source.relativePath, alt: description, title: "" });
        const transaction = insertionRange
          ? view.state.tr.replaceWith(insertionRange.from, insertionRange.to, image)
          : view.state.tr.replaceSelectionWith(image);
        view.dispatch(transaction.scrollIntoView());
        view.focus();
      });
    } catch (error) {
      onErrorRef.current(error instanceof Error ? error.message : String(error));
    }
  };
  const applyImageSyntax = () => {
    if (!imageSyntax) return;
    const parsed = parseMarkdownImageSyntax(imageSyntax.syntax);
    if (!parsed) {
      setImageSyntax({ ...imageSyntax, error: t("workbenchMarkdownImageSyntaxInvalid") });
      return;
    }
    try {
      const updated = editorRef.current?.editor.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        const imageType = view.state.schema.nodes.image;
        const imageNode = view.state.doc.nodeAt(imageSyntax.position);
        if (!imageNode || imageNode.type !== imageType) return false;
        view.dispatch(view.state.tr.setNodeMarkup(imageSyntax.position, undefined, {
          ...imageNode.attrs,
          src: parsed.src,
          alt: parsed.alt
        }).scrollIntoView());
        view.focus();
        return true;
      });
      if (updated) setImageSyntax(null);
      else setImageSyntax({ ...imageSyntax, error: t("workbenchMarkdownImageNodeMissing") });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      setImageSyntax({ ...imageSyntax, error: detail });
    }
  };
  return failed
    ? <textarea className="workspace-markdown-fallback" aria-label={fileName} value={currentMarkdownRef.current} onChange={(event) => { currentMarkdownRef.current = event.target.value; onChangeRef.current(event.target.value); }} style={style} />
    : <div className="workspace-markdown-editor" aria-label={fileName} style={style}>
      <div className="workspace-markdown-editor-host" ref={hostRef} />
      {imagePrompt && <button
        type="button"
        className="workspace-markdown-image-suggestion"
        style={{ left: imagePrompt.left, top: imagePrompt.top }}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => imageInputRef.current?.click()}
      >{t("workbenchMarkdownImageSuggestion")}</button>}
      {imageSyntax && createPortal(<div className="workspace-markdown-image-syntax" data-theme={imageSyntax.theme} style={{ left: imageSyntax.left, top: imageSyntax.top }}>
        <input
          aria-label={t("workbenchMarkdownImageSyntaxLabel")}
          spellCheck={false}
          value={imageSyntax.syntax}
          onChange={(event) => setImageSyntax((current) => current ? { ...current, syntax: event.target.value, error: undefined } : current)}
          onKeyDown={(event) => {
            if (event.key === "Enter") { event.preventDefault(); applyImageSyntax(); }
            if (event.key === "Escape") setImageSyntax(null);
          }}
        />
        <button type="button" className="is-primary" onClick={applyImageSyntax}>{t("workbenchMarkdownImageApply")}</button>
        <button type="button" aria-label={t("workbenchMarkdownCloseImageSyntax")} title={t("workbenchMarkdownCloseImageSyntax")} onClick={() => setImageSyntax(null)}><X size={13} /></button>
        {imageSyntax.error && <small role="alert">{imageSyntax.error}</small>}
      </div>, document.body)}
      <input ref={imageInputRef} type="file" accept=".png,.jpg,.jpeg,.webp,.gif,.avif,.bmp,.tif,.tiff,.svg" hidden onChange={(event) => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (file) void insertImage(file);
      }} />
    </div>;
}
