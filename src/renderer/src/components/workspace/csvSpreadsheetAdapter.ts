import type { DocumentAdapter, RenderViewport, SpreadsheetSheetInfo } from "@zrimo/viewer";

interface CsvHandle {
  parsed?: {
    rows?: readonly (readonly string[])[];
  };
}

interface CsvColumnGeometry {
  defaultWidth: number;
  widths: Record<number, number>;
  offsets: number[];
}

const DEFAULT_CSV_COLUMN_WIDTH = 120;
const MAX_CSV_COLUMN_WIDTH = 360;
const MAX_SAMPLED_ROWS = 500;
const MAX_SAMPLED_CELLS = 25_000;
const CELL_HORIZONTAL_PADDING = 12;
const ESTIMATED_CHARACTER_WIDTH = 7.2;

/**
 * Keep CSV rendering, the spreadsheet viewport's selection geometry, and text
 * search coordinates on one bounded content-sized column layout.
 */
export function createContentSizedCsvAdapter(base: DocumentAdapter<unknown>): DocumentAdapter<unknown> {
  const geometryByHandle = new WeakMap<object, CsvColumnGeometry>();
  const geometryFor = (handle: unknown) =>
    handle && typeof handle === "object" ? geometryByHandle.get(handle) : undefined;

  return {
    id: base.id,
    formats: base.formats,
    async open(data, context) {
      const handle = await base.open(data, context);
      const info = await base.getInfo(handle);
      const defaultWidth = info.sheets?.[0]?.defaultColumnWidth ?? DEFAULT_CSV_COLUMN_WIDTH;
      const rows = (handle as CsvHandle).parsed?.rows;
      if (rows?.length && handle && typeof handle === "object") {
        const widths = estimateColumnWidths(rows, defaultWidth);
        const maxColumn = rows.reduce((maximum, row) => Math.max(maximum, row.length), 0);
        const offsets = Array.from({ length: maxColumn + 2 }, () => 0);
        for (let column = 1; column <= maxColumn; column += 1) {
          offsets[column + 1] = offsets[column]! + (widths[column] ?? defaultWidth) - defaultWidth;
        }
        geometryByHandle.set(handle, { defaultWidth, widths, offsets });
      }
      return handle;
    },
    async getInfo(handle) {
      const info = await base.getInfo(handle);
      const geometry = geometryFor(handle);
      if (!geometry || !info.sheets?.length) return info;
      const sheets = info.sheets.map((sheet, index): SpreadsheetSheetInfo => index === 0
        ? { ...sheet, columnWidths: { ...sheet.columnWidths, ...geometry.widths } }
        : sheet);
      return { ...info, sheets };
    },
    render(handle, target, viewport: RenderViewport, signal) {
      const geometry = geometryFor(handle);
      if (!geometry) return base.render(handle, target, viewport, signal);
      return base.render(handle, target, {
        ...viewport,
        columnWidths: { ...geometry.widths, ...viewport.columnWidths },
      }, signal);
    },
    async getTextMap(handle, pageIndex, signal) {
      const runs = await (base.getTextMap?.(handle, pageIndex, signal) ?? Promise.resolve([]));
      const geometry = geometryFor(handle);
      if (!geometry) return runs;
      return runs.map((run) => {
        if (run.column === undefined) return run;
        const width = geometry.widths[run.column] ?? geometry.defaultWidth;
        return {
          ...run,
          x: run.x + (geometry.offsets[run.column] ?? 0),
          width: Math.max(0, run.width + width - geometry.defaultWidth),
        };
      });
    },
    close(handle) {
      if (handle && typeof handle === "object") geometryByHandle.delete(handle);
      return base.close(handle);
    },
    destroy() {
      return base.destroy?.();
    },
  };
}

function estimateColumnWidths(rows: readonly (readonly string[])[], defaultWidth: number): Record<number, number> {
  const maxCharacters: number[] = [];
  let sampledCells = 0;
  const sampledRows = Math.min(rows.length, MAX_SAMPLED_ROWS);
  for (let rowIndex = 0; rowIndex < sampledRows && sampledCells < MAX_SAMPLED_CELLS; rowIndex += 1) {
    const row = rows[rowIndex]!;
    for (let columnIndex = 0; columnIndex < row.length && sampledCells < MAX_SAMPLED_CELLS; columnIndex += 1) {
      const value = row[columnIndex] ?? "";
      maxCharacters[columnIndex + 1] = Math.max(maxCharacters[columnIndex + 1] ?? 0, value.length);
      sampledCells += 1;
    }
  }

  const widths: Record<number, number> = {};
  for (let column = 1; column < maxCharacters.length; column += 1) {
    const estimatedWidth = Math.min(
      MAX_CSV_COLUMN_WIDTH,
      Math.ceil(maxCharacters[column]! * ESTIMATED_CHARACTER_WIDTH + CELL_HORIZONTAL_PADDING),
    );
    if (estimatedWidth > defaultWidth) widths[column] = estimatedWidth;
  }
  return widths;
}
