import { utcDate } from "../normalize/dates";
import { parseInt0 } from "../normalize/specs";
import { cleanLine } from "../normalize/text";
import { SheetAccessor } from "../workbook-reader";

export interface ParsedTimelineBar {
  picRaw: string;
  laneRow: number;
  barLabel: string;
  startDate: Date;
  endDate: Date;
  isMerged: boolean;
  sourceCellRef: string;
}

export interface OngoingTimelineParseResult {
  bars: ParsedTimelineBar[];
  axisStart: Date | null;
  axisEnd: Date | null;
  dateColumnCount: number;
  warnings: string[];
}

const INDONESIAN_MONTHS: Record<string, number> = {
  januari: 1,
  februari: 2,
  maret: 3,
  april: 4,
  mei: 5,
  juni: 6,
  juli: 7,
  agustus: 8,
  september: 9,
  oktober: 10,
  november: 11,
  desember: 12,
};

/**
 * Parses sheet "Ongoing Timeline" (168-column manual Gantt matrix).
 * Handles:
 *  - Month rollover BEFORE merged month header boundary (cols Q3/R3 = 1–2 Aug under "Juli" merge!)
 *  - Vertical merge forward-fill on col A (PIC swimlanes A4:A7, A8:A10, A11:A12, A13:A15)
 *  - Horizontal merge bars (BP4:CH4, etc.) → exact (startDate, endDate)
 */
export function parseOngoingTimelineSheet(
  sheet: SheetAccessor,
  defaultYear = 2026,
): OngoingTimelineParseResult {
  const warnings: string[] = [];
  const colDates = new Map<number, Date>();

  let currentYear = defaultYear;
  let currentMonth: number | null = null;
  let prevDay: number | null = null;

  for (let c = 2; c <= sheet.maxCol; c++) {
    // Only inspect explicit anchor cell on row 2 (NOT mergedVal — because B2:R2 overshoots into Aug 1–2!)
    const monthHeader = cleanLine(sheet.val(2, c));
    const headerMonth = monthHeader ? INDONESIAN_MONTHS[monthHeader.toLowerCase()] : undefined;

    const dayNum = parseInt0(sheet.val(3, c));
    if (dayNum === null) continue;

    if (currentMonth === null) {
      currentMonth = headerMonth ?? 7;
    } else if (prevDay !== null && dayNum < prevDay) {
      // Day number rolled over (e.g. 31 -> 1 at Q3)
      currentMonth += 1;
      if (currentMonth > 12) {
        currentMonth = 1;
        currentYear += 1;
      }
    } else if (headerMonth !== undefined && headerMonth !== currentMonth) {
      currentMonth = headerMonth;
    }

    const dt = utcDate(currentYear, currentMonth, dayNum);
    if (dt) {
      colDates.set(c, dt);
    } else {
      warnings.push(`${sheet.ref(3, c)}: Invalid calendar day ${currentYear}-${currentMonth}-${dayNum}`);
    }
    prevDay = dayNum;
  }

  const bars: ParsedTimelineBar[] = [];
  let currentPic: string | null = null;

  for (let r = 4; r <= sheet.maxRow; r++) {
    const picCell = cleanLine(sheet.val(r, 1));
    if (picCell) currentPic = picCell;
    if (!currentPic) continue;

    for (let c = 2; c <= sheet.maxCol; c++) {
      const label = cleanLine(sheet.val(r, c));
      if (!label) continue;

      const span = sheet.mergeAt(r, c);
      const endCol = span ? span.endCol : c;
      const startDate = colDates.get(c);
      const endDate = colDates.get(endCol) ?? startDate;
      if (!startDate || !endDate) {
        warnings.push(`${sheet.ref(r, c)}: Bar "${label}" lies outside date axis`);
        continue;
      }

      bars.push({
        picRaw: currentPic,
        laneRow: r,
        barLabel: label,
        startDate,
        endDate,
        isMerged: !!span,
        sourceCellRef: sheet.ref(r, c),
      });

      if (span && span.endCol > c) {
        c = span.endCol; // jump past merged range
      }
    }
  }

  const allDates = Array.from(colDates.values()).sort((a, b) => a.getTime() - b.getTime());
  return {
    bars,
    axisStart: allDates[0] ?? null,
    axisEnd: allDates[allDates.length - 1] ?? null,
    dateColumnCount: colDates.size,
    warnings,
  };
}
