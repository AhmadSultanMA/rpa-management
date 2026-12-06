import {
  LifecycleStatus,
  PhaseStatus,
  PhaseType,
  Priority,
} from "@prisma/client";
import { normalizeDate } from "../normalize/dates";
import { parseDurationMinutes } from "../normalize/duration";
import {
  parseLifecycleStatus,
  parsePhaseStatus,
  parsePriority,
  parseProgressPct,
} from "../normalize/status";
import {
  cleanLine,
  cleanText,
  extractRefCode,
  normKey,
} from "../normalize/text";
import { SheetAccessor } from "../workbook-reader";

export interface ParsedPhaseTimeline {
  phase: PhaseType;
  startDate: Date | null;
  endDate: Date | null;
  progressPct: number;
  phaseStatus: PhaseStatus;
  timelineStatus: string;
  note: string | null;
  isApplicable: boolean;
}

export interface ParsedProject {
  sourceKey: string;
  projectName: string;
  businessUnit: string | null;
  lifecycleStatus: LifecycleStatus;
  priority: Priority;
  description: string | null;
  interconnection: string | null;
  requiredSoftware: string | null;
  productOwnerUnit: string | null;
  picUserContact: string | null;
  picPmoRaw: string | null;
  picPmRaw: string | null;
  picAspRaw: string | null;
  picIdgRaw: string | null;
  crName: string | null;
  crDate: Date | null;
  projectRefCode: string | null;
  projectRefRaw: string | null;
  startDate: Date | null;
  endDate: Date | null;
  targetGoLiveDate: Date | null;
  goLiveDate: Date | null;
  overallProgress: number;
  packageVersion: string | null;
  progressNote: string | null;
  deliverableRobotRaw: string | null;
  deliverableIpRaw: string | null;
  deliverableHostRaw: string | null;
  deliverableScheduleRaw: string | null;
  deliverableDurationMin: number | null;
  phases: ParsedPhaseTimeline[];
  dataQualityFlags: string[];
  sourceRowRef: string;
}

export interface ManageRpaParseResult {
  projects: ParsedProject[];
  warnings: string[];
}

function computeTimelineStatus(
  status: PhaseStatus,
  endDate: Date | null,
  today: Date,
): string {
  if (status === PhaseStatus.DONE) return "Completed";
  if (!endDate) return "On Track";
  const diffDays = Math.round((endDate.getTime() - today.getTime()) / 86_400_000);
  if (diffDays < 0) return "Overdue";
  if (diffDays <= 7) return "Approaching Deadline";
  return "On Track";
}

export function parseManageRpaSheet(
  sheet: SheetAccessor,
  today = new Date(),
): ManageRpaParseResult {
  const projects: ParsedProject[] = [];
  const warnings: string[] = [];
  let currentUnit: string | null = null;

  // Data begins at row 8 (row 6–7 are merged multi-level headers)
  for (let r = 8; r <= sheet.maxRow; r++) {
    const colA = cleanLine(sheet.val(r, 1));
    if (!colA) continue;

    // Forward-fill business unit banner rows
    if (/^unit\s+kerja\s*:/i.test(colA)) {
      currentUnit = colA.split(":").slice(1).join(":").trim() || currentUnit;
      continue;
    }
    if (/^collaboration\s+unit\s+kerja/i.test(colA)) {
      currentUnit = "COLLABORATION UNIT KERJA";
      continue;
    }

    const flags: string[] = [];
    const readDate = (col: number, label: string): Date | null => {
      const res = normalizeDate(sheet.val(r, col), sheet.isDateFormatted(r, col));
      if (res.issue && res.issue !== "TEXT_DATE") {
        flags.push(`${label}:${res.issue}(${String(res.raw)})`);
      }
      return res.date;
    };

    const lifecycleStatus = parseLifecycleStatus(sheet.val(r, 2));
    const priority = parsePriority(sheet.val(r, 3));
    const startDate = readDate(4, "startDate");
    const endDate = readDate(5, "endDate");
    if (startDate && endDate && endDate.getTime() < startDate.getTime()) {
      flags.push(
        `END_BEFORE_START(${startDate.toISOString().slice(0, 10)}>${endDate.toISOString().slice(0, 10)})`,
      );
      warnings.push(`${sheet.ref(r, 5)}: End date precedes start date on "${colA}"`);
    }

    const crDate = readDate(16, "crDate");
    const projectRefRaw = cleanText(sheet.val(r, 17));
    const crName = cleanText(sheet.val(r, 15));
    const projectRefCode = extractRefCode(projectRefRaw) ?? extractRefCode(crName);

    // Phase 1: DEVELOPMENT (cols 18..23: R..W)
    const devStart = readDate(18, "devStart");
    const devEnd = readDate(19, "devEnd");
    if (devStart && devEnd && devEnd.getTime() < devStart.getTime()) {
      flags.push("DEV_END_BEFORE_START");
    }
    const devStatus = parsePhaseStatus(sheet.val(r, 22));
    const devPct =
      devStatus === PhaseStatus.DONE
        ? Math.max(parseProgressPct(sheet.val(r, 21)), 100)
        : parseProgressPct(sheet.val(r, 21));
    const devNote = cleanText(sheet.val(r, 23));

    // Phase 2: TMP (cols 24..26: X..Z)
    const tmpStart = readDate(24, "tmpStart");
    const tmpStatus = parsePhaseStatus(sheet.val(r, 25));
    const tmpNote = cleanText(sheet.val(r, 26));
    const tmpNotApplicable =
      tmpStatus === PhaseStatus.NONE &&
      (!tmpStart &&
        (!!tmpNote && /tidak\s+ada\s+kegiatan|recovery\s+insiden/i.test(tmpNote) ||
          lifecycleStatus === LifecycleStatus.LIVE ||
          lifecycleStatus === LifecycleStatus.RETIRED));

    // Phase 3: SIT_UAT (cols 27..31: AA..AE)
    const sitStart = readDate(27, "sitStart");
    const sitEnd = readDate(28, "sitEnd");
    const sitStatus = parsePhaseStatus(sheet.val(r, 30));
    const sitPct =
      sitStatus === PhaseStatus.DONE
        ? 100
        : parseProgressPct(sheet.val(r, 29));
    const sitNote = cleanText(sheet.val(r, 31));

    // Phase 4: RCB (cols 32..35: AF..AI)
    const rcbStart = readDate(32, "rcbStart");
    const rcbEnd = readDate(33, "rcbEnd");
    const rcbStatus = parsePhaseStatus(sheet.val(r, 34));
    const rcbNote = cleanText(sheet.val(r, 35));
    const rcbPct = rcbStatus === PhaseStatus.DONE ? 100 : rcbStatus === PhaseStatus.ON_PROGRESS ? 50 : 0;

    // Phase 5: GO_LIVE (col 36: AJ)
    const liveDate = readDate(36, "goLiveDate");
    const liveDone = lifecycleStatus === LifecycleStatus.LIVE || lifecycleStatus === LifecycleStatus.RETIRED || !!liveDate;
    const liveStatus = liveDone ? PhaseStatus.DONE : PhaseStatus.NONE;

    const phases: ParsedPhaseTimeline[] = [
      {
        phase: PhaseType.DEVELOPMENT,
        startDate: devStart,
        endDate: devEnd,
        progressPct: devPct,
        phaseStatus: devStatus,
        timelineStatus: computeTimelineStatus(devStatus, devEnd, today),
        note: devNote,
        isApplicable: true,
      },
      {
        phase: PhaseType.TMP,
        startDate: tmpStart,
        endDate: tmpStart,
        progressPct: tmpStatus === PhaseStatus.DONE ? 100 : 0,
        phaseStatus: tmpStatus,
        timelineStatus: computeTimelineStatus(tmpStatus, tmpStart, today),
        note: tmpNote,
        isApplicable: !tmpNotApplicable,
      },
      {
        phase: PhaseType.SIT_UAT,
        startDate: sitStart,
        endDate: sitEnd,
        progressPct: sitPct,
        phaseStatus: sitStatus,
        timelineStatus: computeTimelineStatus(sitStatus, sitEnd, today),
        note: sitNote,
        isApplicable: true,
      },
      {
        phase: PhaseType.RCB,
        startDate: rcbStart,
        endDate: rcbEnd,
        progressPct: rcbPct,
        phaseStatus: rcbStatus,
        timelineStatus: computeTimelineStatus(rcbStatus, rcbEnd, today),
        note: rcbNote,
        isApplicable: !(rcbStatus === PhaseStatus.NONE && rcbNote && /recovery\s+insiden/i.test(rcbNote)),
      },
      {
        phase: PhaseType.GO_LIVE,
        startDate: liveDate,
        endDate: liveDate,
        progressPct: liveDone ? 100 : 0,
        phaseStatus: liveStatus,
        timelineStatus: computeTimelineStatus(liveStatus, liveDate, today),
        note: null,
        isApplicable: true,
      },
    ];

    const overallPctRaw = sheet.val(r, 37);
    const overallProgress =
      overallPctRaw !== undefined && overallPctRaw !== null && overallPctRaw !== ""
        ? parseProgressPct(overallPctRaw)
        : lifecycleStatus === LifecycleStatus.LIVE || lifecycleStatus === LifecycleStatus.RETIRED
          ? 100
          : 0;

    const durRes = parseDurationMinutes(sheet.val(r, 44));

    projects.push({
      sourceKey: normKey(colA),
      projectName: colA,
      businessUnit: currentUnit,
      lifecycleStatus,
      priority,
      description: cleanText(sheet.val(r, 7)),
      interconnection: cleanText(sheet.val(r, 6)),
      requiredSoftware: cleanText(sheet.val(r, 8)),
      productOwnerUnit: cleanLine(sheet.val(r, 13)),
      picUserContact: cleanText(sheet.val(r, 14)),
      picPmoRaw: cleanLine(sheet.val(r, 9)),
      picPmRaw: cleanLine(sheet.val(r, 10)),
      picAspRaw: cleanLine(sheet.val(r, 11)),
      picIdgRaw: cleanLine(sheet.val(r, 12)),
      crName,
      crDate,
      projectRefCode,
      projectRefRaw,
      startDate,
      endDate,
      targetGoLiveDate: liveDate ?? endDate,
      goLiveDate: liveDone ? liveDate : null,
      overallProgress,
      packageVersion: cleanLine(sheet.val(r, 38)),
      progressNote: cleanText(sheet.val(r, 39)),
      deliverableRobotRaw: cleanLine(sheet.val(r, 40)),
      deliverableIpRaw: cleanLine(sheet.val(r, 41)),
      deliverableHostRaw: cleanLine(sheet.val(r, 42)),
      deliverableScheduleRaw: cleanText(sheet.val(r, 43)),
      deliverableDurationMin: durRes.minutes,
      phases,
      dataQualityFlags: flags,
      sourceRowRef: sheet.ref(r, 1),
    });
  }

  return { projects, warnings };
}
