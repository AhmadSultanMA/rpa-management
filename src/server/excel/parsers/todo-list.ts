import {
  LifecycleStatus,
  Priority,
  TaskStatus,
} from "@prisma/client";
import { normalizeDate } from "../normalize/dates";
import { parseInt0 } from "../normalize/specs";
import {
  deriveTaskStatus,
  parseLifecycleStatus,
  parsePriority,
  parseProgressPct,
} from "../normalize/status";
import {
  cleanLine,
  cleanText,
  extractRefCode,
  splitPeople,
  toBool,
} from "../normalize/text";
import { SheetAccessor } from "../workbook-reader";

export interface ParsedToDoItem {
  rowNumber: number;
  taskTitle: string;
  priority: Priority;
  complexity: string | null;
  businessGroup: string | null;
  productOwnerRaw: string | null;
  /** Effective assigned developer name (one item per co-assigned PIC) */
  effectivePicRaw: string | null;
  effectivePicTeamHint: "ASP" | "IDG" | null;
  /** Baseline PIC before re-baseline, when different */
  baselinePicRaw: string | null;
  startDate: Date | null;
  dueDate: Date | null;
  manDays: number | null;
  baselineStart: Date | null;
  baselineEnd: Date | null;
  isRebaselined: boolean;
  stage: LifecycleStatus | null;
  status: TaskStatus;
  progressPct: number;
  lastActivityDate: Date | null;
  lastActivity: string | null;
  crNumber: string | null;
  projectRefCode: string | null;
  checklist: {
    stepByStep: boolean;
    flowManual: boolean;
    flowRobot: boolean;
    impactAnalysis: boolean;
  };
  dataIssues: string[];
  sourceRowRef: string;
}

export interface ToDoParseResult {
  /** Expanded task items (co-assigned "Andhini / Faisal" split into 2 records) */
  items: ParsedToDoItem[];
  /** Number of source rows in sheet To Do List RPA (35) */
  rawRowCount: number;
  rebaselinedRowCount: number;
  warnings: string[];
}

const NON_PERSON_TOKENS = new Set(["idg", "asp", "cr ke idg", "tbd"]);

function filterPersonNames(raw: string | null): string[] {
  if (!raw) return [];
  return splitPeople(raw).filter((p) => !NON_PERSON_TOKENS.has(p.toLowerCase()));
}

export function parseToDoListSheet(sheet: SheetAccessor): ToDoParseResult {
  const items: ParsedToDoItem[] = [];
  const warnings: string[] = [];
  let rawRowCount = 0;
  let rebaselinedRowCount = 0;

  // Rows 1..2 are merged headers; data starts at row 3
  for (let r = 3; r <= sheet.maxRow; r++) {
    const noRaw = sheet.val(r, 1);
    const taskTitle = cleanLine(sheet.val(r, 2));
    if (!taskTitle) continue;
    if (noRaw !== undefined && !Number.isFinite(Number(noRaw))) continue;

    rawRowCount++;
    const issues: string[] = [];

    const priority = parsePriority(sheet.val(r, 3));
    const complexity = cleanLine(sheet.val(r, 4));
    const businessGroup = cleanLine(sheet.val(r, 5));
    const productOwnerRaw = cleanLine(sheet.val(r, 6));

    const idgPicRaw = cleanLine(sheet.val(r, 7));
    const aspPicRaw = cleanLine(sheet.val(r, 8));

    const baseStartRes = normalizeDate(sheet.val(r, 9), sheet.isDateFormatted(r, 9));
    const baseEndRes = normalizeDate(sheet.val(r, 10), sheet.isDateFormatted(r, 10));
    const baseMd = parseInt0(sheet.val(r, 11));

    const newPicRaw = cleanLine(sheet.val(r, 12));
    const newStartRes = normalizeDate(sheet.val(r, 13), sheet.isDateFormatted(r, 13));
    const newEndRes = normalizeDate(sheet.val(r, 14), sheet.isDateFormatted(r, 14));
    const newMd = parseInt0(sheet.val(r, 15));

    const isRebaselined = !!(newStartRes.date || newEndRes.date || newPicRaw);
    if (isRebaselined) rebaselinedRowCount++;

    const effectiveStart = newStartRes.date ?? baseStartRes.date;
    const effectiveEnd = newEndRes.date ?? baseEndRes.date;
    const effectiveMd = newMd ?? baseMd;

    if (!effectiveStart || !effectiveEnd) {
      issues.push("MISSING_DATES");
      warnings.push(`${sheet.ref(r, 9)}: Task "${taskTitle}" has missing start/target dates`);
    }

    const stageRaw = cleanLine(sheet.val(r, 16));
    const stage = stageRaw ? parseLifecycleStatus(stageRaw) : null;
    const progressPct = parseProgressPct(sheet.val(r, 17));
    const lastActivityDate = normalizeDate(sheet.val(r, 18), sheet.isDateFormatted(r, 18)).date;
    const lastActivity = cleanText(sheet.val(r, 19));
    const status = deriveTaskStatus(stage, progressPct, lastActivity);

    const crNumber = cleanLine(sheet.val(r, 20));
    const projectRefCode =
      extractRefCode(sheet.val(r, 21)) ??
      extractRefCode(crNumber) ??
      extractRefCode(lastActivity);

    const checklist = {
      stepByStep: toBool(sheet.val(r, 22)) ?? false,
      flowManual: toBool(sheet.val(r, 23)) ?? false,
      flowRobot: toBool(sheet.val(r, 24)) ?? false,
      impactAnalysis: toBool(sheet.val(r, 25)) ?? false,
    };

    const baselinePeople =
      filterPersonNames(aspPicRaw).length > 0
        ? filterPersonNames(aspPicRaw)
        : filterPersonNames(idgPicRaw);

    let effectivePeople: string[];
    let teamHint: "ASP" | "IDG" | null = null;
    if (newPicRaw && filterPersonNames(newPicRaw).length > 0) {
      effectivePeople = filterPersonNames(newPicRaw);
      teamHint = "ASP";
    } else if (filterPersonNames(aspPicRaw).length > 0) {
      effectivePeople = filterPersonNames(aspPicRaw);
      teamHint = "ASP";
    } else if (filterPersonNames(idgPicRaw).length > 0) {
      effectivePeople = filterPersonNames(idgPicRaw);
      teamHint = "IDG";
    } else {
      effectivePeople = [];
      if (aspPicRaw || idgPicRaw) {
        issues.push(`NON_PERSON_ASSIGNEE(${aspPicRaw ?? idgPicRaw})`);
      } else {
        issues.push("UNASSIGNED_PIC");
      }
    }

    const assignees: Array<string | null> = effectivePeople.length > 0 ? effectivePeople : [null];
    const baselineFirst = baselinePeople[0] ?? null;

    for (const person of assignees) {
      items.push({
        rowNumber: r,
        taskTitle,
        priority,
        complexity,
        businessGroup,
        productOwnerRaw,
        effectivePicRaw: person,
        effectivePicTeamHint: teamHint,
        baselinePicRaw: isRebaselined ? baselineFirst : null,
        startDate: effectiveStart,
        dueDate: effectiveEnd,
        manDays: effectiveMd,
        baselineStart: isRebaselined ? baseStartRes.date : null,
        baselineEnd: isRebaselined ? baseEndRes.date : null,
        isRebaselined,
        stage,
        status,
        progressPct,
        lastActivityDate,
        lastActivity,
        crNumber,
        projectRefCode,
        checklist,
        dataIssues: [...issues],
        sourceRowRef: sheet.ref(r, 2),
      });
    }
  }

  return {
    items,
    rawRowCount,
    rebaselinedRowCount,
    warnings,
  };
}
