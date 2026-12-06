import { memo, useEffect, useRef, useState, type CSSProperties } from "react";
import type { DocumentAdapter, RenderViewport, SpreadsheetSheetInfo, ViewerApi, ViewerClient } from "@zrimo/viewer";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import rehypeHighlight from "rehype-highlight";
import type { WorkspaceFilePreview, WorkspaceNotebookDocument, WorkspaceNotebookOutput } from "@shared/contracts/workspace";
import { useI18n } from "../../i18n";
import { safeUrlTransform } from "../MarkdownMedia";
import { createContentSizedCsvAdapter } from "./csvSpreadsheetAdapter";
import "katex/dist/katex.min.css";
import "highlight.js/styles/github-dark.css";
import "@zrimo/viewer/styles.css";

interface Props {
  preview: WorkspaceFilePreview;
  zoomPercent: number;
  onZoomPercentChange: (zoomPercent: number) => void;
}

interface SpreadsheetGeometrySource {
  defaultColWidth?: number;
  defaultFontFamily?: string;
  defaultFontSize?: number;
  colWidths?: Record<number, number>;
  colHidden?: Record<number, boolean>;
}

interface SpreadsheetOfficeHandle {
  kind?: string;
  worksheets?: readonly SpreadsheetGeometrySource[];
  sheets?: readonly SpreadsheetSheetInfo[];
}

function measureMaximumDigitWidth(fontFamily?: string, fontSize?: number): number {
  if (!fontFamily || !fontSize) return 8;
  const context = typeof OffscreenCanvas !== "undefined"
    ? new OffscreenCanvas(1, 1).getContext("2d")
    : document.createElement("canvas").getContext("2d");
  if (!context) return 8;
  const escapedFamily = fontFamily.replace(/["\\]/g, "\\$&");
  context.font = `${fontSize * (4 / 3)}px "${escapedFamily}", Calibri, Carlito, Cambria, Caladea, Arial, sans-serif`;
  let maximumWidth = 0;
  for (const digit of "0123456789") maximumWidth = Math.max(maximumWidth, context.measureText(digit).width);
  return Math.round(maximumWidth) || 8;
}

function columnWidthToPixels(width: number, maximumDigitWidth: number): number {
  const safeWidth = Math.max(0, Number.isFinite(width) ? width : 0);
  return Math.max(0, Math.trunc(((256 * safeWidth + Math.trunc(128 / maximumDigitWidth)) / 256) * maximumDigitWidth));
}

function createFontAwareOfficeAdapter(base: DocumentAdapter<unknown>): DocumentAdapter<unknown> {
  const asOfficeHandle = (handle: unknown) => handle as SpreadsheetOfficeHandle;

  return {
    id: base.id,
    formats: base.formats,
    async open(data, context) {
      const handle = await base.open(data, context);
      const officeHandle = asOfficeHandle(handle);
      if (officeHandle.kind !== "spreadsheet" || !officeHandle.worksheets || !officeHandle.sheets) return handle;

      const digitWidths = officeHandle.worksheets.map((sheet) => measureMaximumDigitWidth(sheet.defaultFontFamily, sheet.defaultFontSize));
      const rendererWorksheets = officeHandle.worksheets.map((source, sheetIndex) => {
        const digitWidth = digitWidths[sheetIndex] ?? 8;
        return {
          ...source,
          defaultColWidth: columnWidthToPixels(source.defaultColWidth ?? 8.43, digitWidth) / 8,
          colWidths: Object.fromEntries(Object.entries(source.colWidths ?? {}).map(([index, width]) => [
            index,
            source.colHidden?.[Number(index)] ? 0 : columnWidthToPixels(width, digitWidth) / 8,
          ])),
        };
      });
      const correctedSheets = officeHandle.sheets.map((sheetInfo, sheetIndex) => {
        const source = officeHandle.worksheets?.[sheetIndex];
        const digitWidth = digitWidths[sheetIndex] ?? 8;
        if (!source) return sheetInfo;
        const defaultColumnWidth = columnWidthToPixels(source.defaultColWidth ?? 8.43, digitWidth);
        const columnWidths = Object.fromEntries(Object.entries(source.colWidths ?? {}).map(([index, width]) => [
          index,
          source.colHidden?.[Number(index)] ? 0 : columnWidthToPixels(width, digitWidth),
        ]));
        for (const [index, hidden] of Object.entries(source.colHidden ?? {})) {
          if (hidden) columnWidths[index] = 0;
        }
        return {
          ...sheetInfo,
          defaultColumnWidth,
          columnWidths,
        };
      });
      // The spreadsheet viewport positions selection from `sheets`, while
      // the canvas renderer reads widths from its worksheet snapshot using an
      // 8 px digit-width assumption. Normalize both snapshots to pixel-equivalent
      // widths so selection and rendered cell boundaries stay aligned.
      Object.assign(officeHandle, { worksheets: rendererWorksheets, sheets: correctedSheets });
      return handle;
    },
    getInfo(handle) {
      return base.getInfo(handle);
    },
    render(handle, target, viewport: RenderViewport, signal) {
      return base.render(handle, target, viewport, signal);
    },
    getTextMap(handle, pageIndex, signal) {
      return base.getTextMap?.(handle, pageIndex, signal) ?? Promise.resolve([]);
    },
    close(handle) {
      return base.close(handle);
    },
    destroy() {
      return base.destroy?.();
    },
  };
}

export function WorkspaceFilePreview({ preview, zoomPercent, onZoomPercentChange }: Props) {
  const { language, t } = useI18n();
  const documentUrl = "url" in preview ? preview.url : null;
  const documentHostRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<ViewerApi | null>(null);
  const zoomPercentRef = useRef(zoomPercent);
  const [error, setError] = useState<"document" | "media" | null>(null);
  zoomPercentRef.current = zoomPercent;

  useEffect(() => {
    setError(null);
    if (preview.kind !== "document" || !documentUrl) return;
    const container = documentHostRef.current;
    if (!container) return;
    let disposed = false;
    let client: ViewerClient | null = null;
    let viewer: ViewerApi | null = null;
    let unsubscribeZoom: (() => void) | null = null;
    void (async () => {
      const { ViewerClient, createOfficeAdapter, createPdfAdapter, createImageAdapter, createCsvAdapter, createSvgAdapter } = await import("@zrimo/viewer");
      if (disposed) return;
      const officeAdapter = createFontAwareOfficeAdapter(createOfficeAdapter() as unknown as DocumentAdapter<unknown>);
      const csvAdapter = createContentSizedCsvAdapter(createCsvAdapter() as unknown as DocumentAdapter<unknown>);
      client = ViewerClient.create({
        assetBaseUrl: new URL("./zrimo/", window.location.href),
        adapters: [officeAdapter, createPdfAdapter(), createImageAdapter(), csvAdapter, createSvgAdapter()],
        limits: {
          maxInputBytes: 512 * 1024 * 1024,
          maxExpandedOfficeBytes: 256 * 1024 * 1024,
          maxOperationMs: 120_000,
          // Avoid competing page/sheet renders on memory-constrained machines.
          maxConcurrentRenders: 1
        }
      });
      viewer = client.createViewer({
        container,
        ui: true,
        fit: "none",
        initialZoom: Math.max(30, Math.min(250, zoomPercentRef.current)) / 100,
        layout: "continuous",
        locale: "en",
        translations: {
          previous: t("viewerPrevious"), next: t("viewerNext"), page: t("viewerPage"), of: t("viewerOf"),
          zoomIn: t("viewerZoomIn"), zoomOut: t("viewerZoomOut"), fitWidth: t("viewerFitWidth"), fitPage: t("viewerFitPage"),
          search: t("viewerSearch"), searchPlaceholder: t("viewerSearchPlaceholder"), matches: t("viewerMatches"),
          thumbnails: t("viewerThumbnails"), fullscreen: t("viewerFullscreen"), exitFullscreen: t("viewerExitFullscreen"),
          download: t("viewerDownload"), sheets: t("viewerSheets"), selectedRange: t("viewerSelectedRange"),
          loading: t("viewerLoading"), close: t("viewerClose"), noMatches: t("viewerNoMatches")
        }
      });
      if (disposed) {
        await viewer.destroy().catch(() => undefined);
        await client.destroy().catch(() => undefined);
        return;
      }
      viewerRef.current = viewer;
      unsubscribeZoom = viewer.on("zoomchange", ({ zoom }) => onZoomPercentChange(Math.round(zoom * 100)));
      await viewer.load(documentUrl, { fileName: preview.name, contentType: preview.mimeType });
    })().catch(() => {
      if (!disposed) setError("document");
    });
    return () => {
      disposed = true;
      unsubscribeZoom?.();
      if (viewerRef.current === viewer) viewerRef.current = null;
      void (async () => {
        await viewer?.destroy().catch(() => undefined);
        await client?.destroy().catch(() => undefined);
      })();
    };
  }, [documentUrl, preview.name, preview.mimeType, preview.kind, language, t, onZoomPercentChange]);

  useEffect(() => {
    const viewer = viewerRef.current;
    if (viewer && Math.round(viewer.state.zoom * 100) !== zoomPercent) {
      viewer.setZoom(Math.max(30, Math.min(250, zoomPercent)) / 100);
    }
  }, [zoomPercent]);

  if (error && preview.kind !== "document") return <div className="workspace-preview-error">{t(error === "media" ? "workbenchMediaUnsupported" : "workbenchPreviewFailed")}</div>;
  const zoomStyle = { zoom: zoomPercent / 100 } as CSSProperties;
  if (preview.kind === "notebook") return <NotebookPreview notebook={preview.notebook} zoomStyle={zoomStyle} />;
  if (preview.kind === "image") return <div className="workspace-image-stage"><img className="workspace-image-preview" style={zoomStyle} src={preview.url} alt={preview.name} onError={() => setError("document")} /></div>;
  if (preview.kind === "video") return <div className="workspace-media-stage"><video controls preload="metadata" style={zoomStyle} src={preview.url} onError={() => setError("media")}>{t("workbenchMediaUnsupported")}</video></div>;
  if (preview.kind === "audio") return <div className="workspace-audio-stage"><audio controls preload="metadata" src={preview.url} onError={() => setError("media")}>{t("workbenchMediaUnsupported")}</audio></div>;
  return <div className="workspace-document-stage">
    <div className="workspace-document-host" ref={documentHostRef} />
    {error === "document" && <div className="workspace-preview-error workspace-document-error">{t("workbenchPreviewFailed")}</div>}
  </div>;
}

function fencedCode(source: string, language: string): string {
  const longestFence = Math.max(0, ...(source.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(Math.max(3, longestFence + 1));
  const safeLanguage = /^[A-Za-z0-9_+.-]{1,40}$/.test(language) ? language.toLowerCase() : "";
  return `${fence}${safeLanguage}\n${source}${source.endsWith("\n") ? "" : "\n"}${fence}`;
}

export const NotebookMarkdown = memo(function NotebookMarkdown({ source, asCode = false, language = "" }: { source: string; asCode?: boolean; language?: string }) {
  return <div className="markdown-body workspace-notebook-markdown">
    <ReactMarkdown
      remarkPlugins={[remarkGfm, remarkMath]}
      rehypePlugins={[[rehypeKatex, { throwOnError: false }], rehypeHighlight]}
      urlTransform={safeUrlTransform}
      components={{
        pre: ({ children }) => <div className="code-block workspace-notebook-code"><pre>{children}</pre></div>,
        img: ({ src, alt }) => <img className="workspace-notebook-markdown-image" src={src} alt={alt ?? ""} loading="lazy" />
      }}
    >{asCode ? fencedCode(source, language) : source}</ReactMarkdown>
  </div>;
});

export const NotebookOutput = memo(function NotebookOutput({ output }: { output: WorkspaceNotebookOutput }) {
  const { t } = useI18n();
  if (output.kind === "image") return <div className="workspace-notebook-output-image"><img src={output.dataUrl} alt={t("workbenchNotebookImageOutput")} loading="lazy" /></div>;
  if (output.kind === "markdown") return <NotebookMarkdown source={output.text} />;
  return <pre className={`workspace-notebook-output-text${output.kind === "error" ? " is-error" : ""}`}>
    {output.kind === "stream" && output.name ? `${output.name === "stderr" ? t("workbenchNotebookStderr") : output.name === "stdout" ? t("workbenchNotebookStdout") : output.name}\n` : ""}{output.text}
  </pre>;
});

function NotebookPreview({ notebook, zoomStyle }: { notebook: WorkspaceNotebookDocument; zoomStyle: CSSProperties }) {
  const { t } = useI18n();
  const language = notebook.language || "";
  return <div className="workspace-notebook-stage"><div className="workspace-notebook-zoom-content" style={zoomStyle}>
    {(notebook.kernelName || language) && <div className="workspace-notebook-kernel">{notebook.kernelName && <><span>{t("workbenchNotebookKernel")}:</span><code>{notebook.kernelName}</code></>}{language && <span>{language}</span>}</div>}
    {!notebook.cells.length && <div className="workspace-notebook-empty">{t("workbenchNotebookEmpty")}</div>}
    {notebook.cells.map((cell, index) => <article className="workspace-notebook-cell" key={`cell-${index}`}>
      <header className="workspace-notebook-cell-header">
        <span>{cell.kind === "markdown" ? t("workbenchNotebookMarkdownCell") : cell.kind === "code" ? t("workbenchNotebookCodeCell") : t("workbenchNotebookRawCell")}</span>
        {cell.kind === "code" && <code>{cell.executionCount === null ? "In [ ]" : `In [${cell.executionCount}]`}</code>}
      </header>
      {cell.kind === "markdown" ? <NotebookMarkdown source={cell.source} /> : cell.kind === "code" ? <NotebookMarkdown source={cell.source} asCode language={language} /> : <pre className="workspace-notebook-raw">{cell.source}</pre>}
      {cell.outputs.length > 0 && <section className="workspace-notebook-outputs" aria-label={t("workbenchNotebookOutputs")}>
        <div className="workspace-notebook-output-label">{t("workbenchNotebookOutputs")}</div>
        {cell.outputs.map((output, outputIndex) => <NotebookOutput key={`output-${index}-${outputIndex}`} output={output} />)}
      </section>}
    </article>)}
    {notebook.truncated && <div className="workspace-notebook-truncated">{t("workbenchNotebookTruncated")}</div>}
  </div></div>;
}
