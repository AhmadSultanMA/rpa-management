/**
 * Date normalization → UTC-midnight Date (ISO-8601 YYYY-MM-DD semantics).
 * Supports Excel serials, DD/MM/YYYY & D-M-YYYY text, YYYY-MM-DD text,
 * DD-MMM-YY text, and flags year-only / placeholder values.
 */

const EXCEL_EPOCH_UTC = Date.UTC(1899, 11, 30);
const DAY_MS = 86_400_000;

export type DateIssue = "YEAR_ONLY" | "UNPARSEABLE" | "TEXT_DATE" | "OUT_OF_RANGE";
export interface DateResult {
  date: Date | null;
  issue?: DateIssue;
  raw?: unknown;
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, mei: 5, jun: 6, jul: 7, aug: 8, agu: 8, agt: 8,
  sep: 9, oct: 10, okt: 10, nov: 11, dec: 12, des: 12,
};

export function utcDate(y: number, m: number, d: number): Date | null {
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return dt;
}

export function excelSerialToDate(serial: number): Date {
  return new Date(EXCEL_EPOCH_UTC + Math.floor(serial) * DAY_MS);
}

export function dateToExcelSerial(date: Date): number {
  return Math.round((date.getTime() - EXCEL_EPOCH_UTC) / DAY_MS);
}

/** Plausible business-date range for this domain (2015–2040). */
const MIN_SERIAL = 42005; // 2015-01-01
const MAX_SERIAL = 51502; // 2040-12-31

/**
 * @param value raw cell value
 * @param isDateCell true when the cell number format is a date format
 */
export function normalizeDate(value: unknown, isDateCell = true): DateResult {
  if (value === null || value === undefined) return { date: null };
  if (value instanceof Date) {
    return { date: utcDate(value.getUTCFullYear(), value.getUTCMonth() + 1, value.getUTCDate()) };
  }
  if (typeof value === "number") {
    if (value === 0) return { date: null };
    // A bare 4-digit year typed as number (e.g. 2023)
    if (Number.isInteger(value) && value >= 1990 && value <= 2100 && !isDateCell) {
      return { date: null, issue: "YEAR_ONLY", raw: value };
    }
    if (value < MIN_SERIAL || value > MAX_SERIAL) {
      if (Number.isInteger(value) && value >= 1990 && value <= 2100) return { date: null, issue: "YEAR_ONLY", raw: value };
      return { date: null, issue: "OUT_OF_RANGE", raw: value };
    }
    return { date: excelSerialToDate(value) };
  }
  const s = String(value).normalize("NFKC").replace(/[\u200B-\u200D\uFEFF]/g, "").trim();
  if (!s || /^[-–—]+$/.test(s) || /^(none|n\/a|tbd|#value!)$/i.test(s)) return { date: null };
  if (/^\d{4}$/.test(s)) return { date: null, issue: "YEAR_ONLY", raw: s };

  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) {
    const d = utcDate(+m[1], +m[2], +m[3]);
    return d ? { date: d, issue: "TEXT_DATE", raw: s } : { date: null, issue: "UNPARSEABLE", raw: s };
  }
  m = s.match(/^(\d{1,2})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{2,4})$/);
  if (m) {
    let y = +m[3];
    if (y < 100) y += 2000;
    const d = utcDate(y, +m[2], +m[1]); // Indonesian convention: DD/MM/YYYY
    return d ? { date: d, issue: "TEXT_DATE", raw: s } : { date: null, issue: "UNPARSEABLE", raw: s };
  }
  m = s.match(/^(\d{1,2})[\s-]([A-Za-z]{3,})[\s-](\d{2,4})$/);
  if (m) {
    const mon = MONTHS[m[2].slice(0, 3).toLowerCase()];
    let y = +m[3];
    if (y < 100) y += 2000;
    const d = mon ? utcDate(y, mon, +m[1]) : null;
    return d ? { date: d, issue: "TEXT_DATE", raw: s } : { date: null, issue: "UNPARSEABLE", raw: s };
  }
  return { date: null, issue: "UNPARSEABLE", raw: s };
}

export function toIsoDate(d: Date | null | undefined): string | null {
  return d ? d.toISOString().slice(0, 10) : null;
}

export function daysBetween(a: Date, b: Date): number {
  return Math.round((b.getTime() - a.getTime()) / DAY_MS);
}

export function todayUtc(now = new Date()): Date {
  // Business timezone is WIB (UTC+7)
  const wib = new Date(now.getTime() + 7 * 3_600_000);
  return new Date(Date.UTC(wib.getUTCFullYear(), wib.getUTCMonth(), wib.getUTCDate()));
}
