import { BotStatus, LifecycleStatus, Priority } from "@prisma/client";
import { normalizeDate } from "../normalize/dates";
import { parseDurationMinutes } from "../normalize/duration";
import { NormalizedSchedule, normalizeSchedule } from "../normalize/schedule";
import {
  deriveBotStatus,
  parseLifecycleStatus,
  parsePriority,
} from "../normalize/status";
import { cleanLine, cleanText } from "../normalize/text";
import { SheetAccessor } from "../workbook-reader";

export interface ParsedRobotJob {
  serverHeaderRaw: string;
  serverIp: string | null;
  serverHostname: string | null;
  serverSlotName: string | null;
  projectNameRaw: string;
  projectStatus: LifecycleStatus;
  priority: Priority;
  picDevRaw: string | null;
  productOwnerRaw: string | null;
  publishedDate: Date | null;
  durationMinutes: number;
  durationIsDefault: boolean;
  operationalStatus: BotStatus;
  notes: string | null;
  matrixSlots: number[];
  schedule: NormalizedSchedule;
  sourceRowRef: string;
}

export interface ManageRobotParseResult {
  jobs: ParsedRobotJob[];
  serverBlockCount: number;
  warnings: string[];
}

function parseServerBanner(banner: string): {
  slotName: string | null;
  ip: string | null;
  hostname: string | null;
} {
  const ipMatch = banner.match(/\((\d{1,3}(?:\.\d{1,3}){3})\)/);
  const hostMatch = banner.match(/hostname\s*:\s*([^\s(]+)/i);
  const slotMatch = banner.match(/^(RPABOT\d+\s+(?:ATTENDED|UNATTENDED))/i);
  return {
    slotName: slotMatch ? slotMatch[1].toUpperCase() : null,
    ip: ipMatch ? ipMatch[1] : null,
    hostname: hostMatch ? hostMatch[1].trim() : null,
  };
}

/** Extract WIB start minutes from a single cell in Manage Robot's 24h grid (cols L..AI = 12..35). */
function parseMatrixSlotCell(raw: unknown): number[] {
  if (raw === null || raw === undefined || raw === "") return [];
  if (typeof raw === "number") {
    if (raw <= 0) return [];
    // Excel time fraction (0 < raw < 1) -> minutes since 00:00
    if (raw < 1) return [Math.round(raw * 1440) % 1440];
    // Whole/decimal hour typed directly (e.g. 8 -> 08:00)
    if (raw <= 24) return [Math.round(raw * 60) % 1440];
    return [];
  }
  const s = String(raw);
  const out: number[] = [];
  for (const m of s.matchAll(/(\d{1,2})[:.](\d{2})/g)) {
    const h = +m[1];
    const mi = +m[2];
    if (h >= 0 && h <= 23 && mi >= 0 && mi <= 59) {
      out.push(h * 60 + mi);
    }
  }
  return out;
}

export function parseManageRobotSheet(sheet: SheetAccessor): ManageRobotParseResult {
  const jobs: ParsedRobotJob[] = [];
  const warnings: string[] = [];

  let currentBanner: {
    raw: string;
    slotName: string | null;
    ip: string | null;
    hostname: string | null;
  } | null = null;
  let serverBlockCount = 0;

  // Row 3–4 are headers; data starts at row 5
  for (let r = 5; r <= sheet.maxRow; r++) {
    const colA = cleanLine(sheet.val(r, 1));
    if (!colA) continue;

    // Server group banner row (formula TEXTJOIN starting with RPABOT...)
    if (/^RPABOT\d+/i.test(colA) && (colA.includes("Hostname") || /\(\d+\.\d+\.\d+\.\d+\)/.test(colA))) {
      const parsed = parseServerBanner(colA);
      currentBanner = { raw: colA, ...parsed };
      serverBlockCount++;
      continue;
    }

    if (!currentBanner) {
      warnings.push(`${sheet.ref(r, 1)}: Job row "${colA}" appeared before any RPABOT server header`);
      continue;
    }

    const projectStatus = parseLifecycleStatus(sheet.val(r, 2));
    const priority = parsePriority(sheet.val(r, 3));
    const picDevRaw = cleanLine(sheet.val(r, 6));
    const productOwnerRaw = cleanLine(sheet.val(r, 7));
    const publishedDate = normalizeDate(sheet.val(r, 8), true).date;
    const scheduleRaw = sheet.val(r, 9);
    const notes = cleanText(sheet.val(r, 10));

    const durRes = parseDurationMinutes(sheet.val(r, 11));
    // Skill rpa-bot-capacity-guard §2.A: default 30 minutes when empty in Excel
    const durationMinutes = durRes.minutes ?? 30;
    const durationIsDefault = durRes.minutes === null;

    // Collect start times across 24h grid L..AI (cols 12..35)
    const slotSet = new Set<number>();
    for (let c = 12; c <= Math.min(sheet.maxCol, 35); c++) {
      for (const m of parseMatrixSlotCell(sheet.val(r, c))) {
        slotSet.add(m);
      }
    }
    const matrixSlots = Array.from(slotSet).sort((a, b) => a - b);

    const schedule = normalizeSchedule(scheduleRaw, matrixSlots);
    const operationalStatus = deriveBotStatus(projectStatus, notes);

    jobs.push({
      serverHeaderRaw: currentBanner.raw,
      serverIp: currentBanner.ip,
      serverHostname: currentBanner.hostname,
      serverSlotName: currentBanner.slotName,
      projectNameRaw: colA,
      projectStatus,
      priority,
      picDevRaw,
      productOwnerRaw,
      publishedDate,
      durationMinutes,
      durationIsDefault,
      operationalStatus,
      notes,
      matrixSlots,
      schedule,
      sourceRowRef: sheet.ref(r, 1),
    });
  }

  return { jobs, serverBlockCount, warnings };
}
