import crypto from "node:crypto";
import fs from "node:fs";
import * as XLSX from "xlsx";

export interface MergeSpan {
  startRow: number; // 1-based
  startCol: number; // 1-based
  endRow: number;   // 1-based
  endCol: number;   // 1-based
}

export interface SheetAccessor {
  name: string;
  sheet: XLSX.WorkSheet;
  maxRow: number;
  maxCol: number;
  merges: MergeSpan[];
  /** Raw cell object at 1-based (row, col) */
  cell(row: number, col: number): XLSX.CellObject | undefined;
  /** Raw value at 1-based (row, col) */
  val(row: number, col: number): unknown;
  /** Value resolved through merged range (returns top-left value if inside a merge) */
  mergedVal(row: number, col: number): unknown;
  /** Merge span anchored at 1-based (row, col), if any */
  mergeAt(row: number, col: number): MergeSpan | undefined;
  /** Whether cell number format looks like a date format */
  isDateFormatted(row: number, col: number): boolean;
  /** Excel coordinate string e.g. "Manage RPA!A12" */
  ref(row: number, col: number): string;
}

export interface LoadedWorkbook {
  fileName: string;
  fileSha256: string;
  modifiedAt: Date | null;
  sheetNames: string[];
  getSheet(name: string): SheetAccessor | null;
  requireSheet(name: string): SheetAccessor;
}

export function colToLetter(col1Based: number): string {
  let n = col1Based;
  let s = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

export function letterToCol(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) {
    n = n * 26 + (ch.charCodeAt(0) - 64);
  }
  return n;
}

function createSheetAccessor(name: string, sheet: XLSX.WorkSheet): SheetAccessor {
  const refStr = sheet["!ref"] ?? "A1:A1";
  const decoded = XLSX.utils.decode_range(refStr);
  const maxRow = decoded.e.r + 1;
  const maxCol = decoded.e.c + 1;

  const merges: MergeSpan[] = (sheet["!merges"] ?? []).map((m) => ({
    startRow: m.s.r + 1,
    startCol: m.s.c + 1,
    endRow: m.e.r + 1,
    endCol: m.e.c + 1,
  }));

  const anchorMap = new Map<string, MergeSpan>();
  const insideMap = new Map<string, MergeSpan>();
  for (const m of merges) {
    anchorMap.set(`${m.startRow}:${m.startCol}`, m);
    for (let r = m.startRow; r <= m.endRow; r++) {
      for (let c = m.startCol; c <= m.endCol; c++) {
        insideMap.set(`${r}:${c}`, m);
      }
    }
  }

  const cell = (row: number, col: number): XLSX.CellObject | undefined => {
    const addr = `${colToLetter(col)}${row}`;
    return sheet[addr] as XLSX.CellObject | undefined;
  };

  const val = (row: number, col: number): unknown => {
    const c = cell(row, col);
    if (!c) return undefined;
    if (c.t === "e") return undefined; // formula error (#VALUE!, #N/A)
    return c.v;
  };

  const mergedVal = (row: number, col: number): unknown => {
    const direct = val(row, col);
    if (direct !== undefined && direct !== null && direct !== "") return direct;
    const span = insideMap.get(`${row}:${col}`);
    if (!span) return direct;
    return val(span.startRow, span.startCol);
  };

  const mergeAt = (row: number, col: number): MergeSpan | undefined =>
    anchorMap.get(`${row}:${col}`);

  const isDateFormatted = (row: number, col: number): boolean => {
    const c = cell(row, col);
    if (!c) return false;
    if (typeof c.z === "string") {
      const stripped = c.z.replace(/\[[^\]]*\]|"[^"]*"/g, "");
      return /[dy]/i.test(stripped);
    }
    return false;
  };

  const ref = (row: number, col: number): string => `${name}!${colToLetter(col)}${row}`;

  return {
    name,
    sheet,
    maxRow,
    maxCol,
    merges,
    cell,
    val,
    mergedVal,
    mergeAt,
    isDateFormatted,
    ref,
  };
}

export function loadWorkbookFromBuffer(buffer: Buffer, fileName = "workbook.xlsx"): LoadedWorkbook {
  const fileSha256 = crypto.createHash("sha256").update(buffer).digest("hex");
  const wb = XLSX.read(buffer, {
    type: "buffer",
    cellFormula: true,
    cellNF: true,
    cellStyles: false,
    cellDates: false, // keep raw Excel serial numbers so normalizeDate handles all cases uniformly
  });

  const modifiedRaw = wb.Props?.ModifiedDate;
  const modifiedAt =
    modifiedRaw instanceof Date && !Number.isNaN(modifiedRaw.getTime()) ? modifiedRaw : null;

  const cache = new Map<string, SheetAccessor>();
  const getSheet = (name: string): SheetAccessor | null => {
    const actual = wb.SheetNames.find((n) => n.trim().toLowerCase() === name.trim().toLowerCase());
    if (!actual) return null;
    if (!cache.has(actual)) {
      cache.set(actual, createSheetAccessor(actual, wb.Sheets[actual]));
    }
    return cache.get(actual)!;
  };

  const requireSheet = (name: string): SheetAccessor => {
    const s = getSheet(name);
    if (!s) {
      throw new Error(`Required sheet "${name}" not found in ${fileName}. Found: ${wb.SheetNames.join(", ")}`);
    }
    return s;
  };

  return {
    fileName,
    fileSha256,
    modifiedAt,
    sheetNames: [...wb.SheetNames],
    getSheet,
    requireSheet,
  };
}

export function loadWorkbookFromFile(filePath: string): LoadedWorkbook {
  const buffer = fs.readFileSync(filePath);
  const fileName = filePath.split(/[/\\]/).pop() ?? "workbook.xlsx";
  return loadWorkbookFromBuffer(buffer, fileName);
}
