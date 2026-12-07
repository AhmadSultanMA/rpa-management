import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  Environment,
  LifecycleStatus,
  PhaseStatus,
  PhaseType,
  PrismaClient,
  TaskStatus,
} from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  evaluateServerCapacity,
  validateEnvironmentIsolation,
} from "@/server/domain/capacity-guard/capacity";
import { detectScheduleCollisions } from "@/server/domain/capacity-guard/collision";
import { evaluateLicenseExpiry } from "@/server/domain/capacity-guard/license";
import {
  computeRecommendedProjectStatus,
  computeTaskScheduleWarning,
  computeWeightedProjectProgress,
  rollupTasksToSpan,
} from "@/server/domain/sync-reconciler/rollup";
import { classifyDailyLoad } from "@/server/domain/sync-reconciler/workload";
import { importWorkbookFromFile } from "@/server/excel/importer";
import { normalizeDate, toIsoDate, utcDate } from "@/server/excel/normalize/dates";
import { parseDurationMinutes } from "@/server/excel/normalize/duration";
import { DayCode } from "@/server/excel/normalize/schedule";
import { parseDiskTotal, parseGb } from "@/server/excel/normalize/specs";
import { normKey } from "@/server/excel/normalize/text";
import { parseIpRpaSheet } from "@/server/excel/parsers/ip-rpa";
import { parseManageRobotSheet } from "@/server/excel/parsers/manage-robot";
import { parseManageRpaSheet } from "@/server/excel/parsers/manage-rpa";
import { parseOngoingTimelineSheet } from "@/server/excel/parsers/ongoing-timeline";
import { parseSftpListSheet } from "@/server/excel/parsers/sftp-list";
import { parseToDoListSheet } from "@/server/excel/parsers/todo-list";
import { colToLetter, letterToCol, loadWorkbookFromFile } from "@/server/excel/workbook-reader";

const EXCEL_PATH = path.resolve(process.cwd(), "excel/rpa-management.xlsx");

describe("Normalizers", () => {
  it("normalizes mixed date formats, zero-width characters, durations, and storage specs", () => {
    expect(toIsoDate(normalizeDate("17/11/2023", false).date)).toBe("2023-11-17");
    expect(toIsoDate(normalizeDate(45097, true).date)).toBe("2023-06-20");
    expect(normalizeDate("-", false).date).toBeNull();
    expect(normalizeDate(2023, false).issue).toBe("YEAR_ONLY");

    expect(parseDurationMinutes("00.27.43\n").minutes).toBe(28);
    expect(parseDurationMinutes("00.20.00").minutes).toBe(20);
    expect(parseDurationMinutes(0).minutes).toBeNull();

    expect(normKey("Proses Otomasi Incoming SKN Kredit\u200B")).toBe(
      normKey("Proses Otomasi Incoming SKN Kredit"),
    );

    expect(parseGb("149,5 GB")).toBe(149.5);
    expect(parseDiskTotal("C:79,3 GB, D:50 GB")).toBe(129.3);
  });
});

describe("Excel Workbook Parsers (real source fixture)", () => {
  const wb = loadWorkbookFromFile(EXCEL_PATH);

  it("parses Manage RPA: 61 projects, 12 business units, exact lifecycle distribution", () => {
    const res = parseManageRpaSheet(wb.requireSheet("Manage RPA"), utcDate(2026, 12, 6)!);
    expect(res.projects).toHaveLength(61);

    const units = new Set(res.projects.map((p) => p.businessUnit));
    expect(units.size).toBe(12);

    const byStatus: Record<string, number> = {};
    for (const p of res.projects) {
      byStatus[p.lifecycleStatus] = (byStatus[p.lifecycleStatus] ?? 0) + 1;
    }
    expect(byStatus).toEqual({
      NOT_STARTED: 19,
      RETIRED: 13,
      LIVE: 13,
      SIT_UAT: 8,
      DEVELOPMENT: 6,
      ON_HOLD: 2,
    });
  });

  it("parses To Do List RPA: 35 rows, 5 re-baselined (rescuing row 24's '-' baseline), 2 still missing dates", () => {
    const res = parseToDoListSheet(wb.requireSheet("To Do List RPA"));
    expect(res.rawRowCount).toBe(35);
    expect(res.rebaselinedRowCount).toBe(5);
    expect(res.items.length).toBe(38); // 3 rows co-assigned to "Andhini / Faisal"

    // Row 24 had "-" in baseline dates but valid New Timeline dates; only rows 36 & 37 lack effective dates
    const missingDateRows = new Set(
      res.items.filter((i) => i.dataIssues.includes("MISSING_DATES")).map((i) => i.rowNumber),
    );
    expect(Array.from(missingDateRows)).toEqual([36, 37]);
  });

  it("parses Ongoing Timeline: 35 merged bars and handles Q3/R3 month rollover into August", () => {
    const sheet = wb.requireSheet("Ongoing Timeline");
    expect(colToLetter(17)).toBe("Q");
    expect(letterToCol("FM")).toBe(169);

    const res = parseOngoingTimelineSheet(sheet, 2026);
    expect(res.bars).toHaveLength(35);
    expect(res.dateColumnCount).toBe(168);
    expect(toIsoDate(res.axisStart)).toBe("2026-07-17");
    expect(toIsoDate(res.axisEnd)).toBe("2026-12-31");

    // Buka Tutup Layanan SKN RTGS spans B11:S11 -> 2026-07-17 .. 2026-08-03 (proving Q3=Aug 1, R3=Aug 2, S3=Aug 3)
    const sknBar = res.bars.find((b) => b.barLabel.includes("Buka Tutup Layanan SKN"));
    expect(toIsoDate(sknBar?.startDate)).toBe("2026-07-17");
    expect(toIsoDate(sknBar?.endDate)).toBe("2026-08-03");
  });

  it("parses IP RPA, Manage Robot, and SFTP List without leaking SFTP credentials", () => {
    const ipRes = parseIpRpaSheet(wb.requireSheet("IP RPA"));
    expect(ipRes.servers).toHaveLength(41); // 28 robot + 4 orch/db + 9 studio

    const m365 = ipRes.licenses.filter((l) => l.vendor === "Microsoft 365");
    expect(m365).toHaveLength(13);
    expect(m365.every((l) => toIsoDate(l.expiryDate) === "2025-06-10")).toBe(true);

    const uipath = ipRes.licenses.filter((l) => l.vendor === "UiPath");
    expect(uipath.every((l) => l.expiryDate === null)).toBe(true);

    const robotRes = parseManageRobotSheet(wb.requireSheet("Manage Robot"));
    expect(robotRes.serverBlockCount).toBe(27);
    expect(robotRes.jobs).toHaveLength(44);

    const sftp = parseSftpListSheet(wb.getSheet("SFTP List"));
    expect(sftp).toHaveLength(9);
    for (const ep of sftp) {
      expect(Object.keys(ep)).not.toContain("username");
      expect(Object.keys(ep)).not.toContain("password");
    }
  });
});

describe("Capacity Guard & Sync Reconciler Domain Logic", () => {
  it("evaluates unified FIFO robot timeline across source Manage Robot data with 24h free-slot accounting", () => {
    const wb = loadWorkbookFromFile(EXCEL_PATH);
    const robotRes = parseManageRobotSheet(wb.requireSheet("Manage Robot"));
    const schedulable = robotRes.jobs.map((j, idx) => ({
      id: `job-${idx}`,
      robotName: j.projectNameRaw,
      serverId: null,
      serverIp: j.serverIp,
      serverHostname: j.serverHostname,
      operationalStatus: j.operationalStatus,
      scheduleFrequency: j.schedule.frequency,
      activeDays: j.schedule.activeDays as DayCode[],
      monthDays: j.schedule.monthDays,
      intervalMinutes: j.schedule.intervalMinutes,
      windowStartMin: j.schedule.windowStartMin,
      windowEndMin: j.schedule.windowEndMin,
      durationMinutes: j.durationMinutes,
      runSlots: j.schedule.runSlots,
    }));

    // Under unified FIFO, start overlaps shift sequentially and ONLY 24h (>1,440m) or self-overrun collisions are flagged
    expect(detectScheduleCollisions(schedulable, "LIVE").length).toBe(271);
    expect(detectScheduleCollisions(schedulable, "WHAT_IF").length).toBe(295);
  });

  it("evaluates license expiry boundaries, server capacity, and environment isolation", () => {
    const ref = utcDate(2026, 12, 6)!;
    expect(evaluateLicenseExpiry(null, ref).status).toBe("Unknown");
    expect(evaluateLicenseExpiry(utcDate(2027, 1, 6), ref).status).toBe("Healthy"); // +31d
    expect(evaluateLicenseExpiry(utcDate(2027, 1, 5), ref).status).toBe("Warning (H-30)"); // +30d
    expect(evaluateLicenseExpiry(utcDate(2026, 12, 14), ref).status).toBe("Warning (H-30)"); // +8d
    expect(evaluateLicenseExpiry(utcDate(2026, 12, 13), ref).status).toBe("Critical (H-7)"); // +7d
    expect(evaluateLicenseExpiry(utcDate(2026, 12, 7), ref).status).toBe("Critical (H-7)"); // +1d
    expect(evaluateLicenseExpiry(utcDate(2026, 12, 6), ref).status).toBe("Expired"); // 0d

    expect(evaluateServerCapacity(16, 6, 300).level).toBe("Over Capacity");
    expect(evaluateServerCapacity(24, 5, 200).level).toBe("High Load");
    expect(
      validateEnvironmentIsolation(LifecycleStatus.LIVE, Environment.DEVELOPMENT).valid,
    ).toBe(false);
    expect(
      validateEnvironmentIsolation(LifecycleStatus.LIVE, Environment.PRODUCTION).valid,
    ).toBe(true);
  });

  it("computes reconciler roll-up, weight normalization without TMP, schedule warnings, and workload", () => {
    const span = rollupTasksToSpan([
      {
        id: "1",
        startDate: utcDate(2026, 10, 1),
        dueDate: utcDate(2026, 10, 10),
        progressPct: 100,
        status: TaskStatus.DONE,
        stage: LifecycleStatus.SIT_UAT,
      },
      {
        id: "2",
        startDate: utcDate(2026, 9, 20),
        dueDate: utcDate(2026, 10, 5),
        progressPct: 50,
        status: TaskStatus.IN_PROGRESS,
        stage: LifecycleStatus.DEVELOPMENT,
      },
    ]);
    expect(toIsoDate(span.startDate)).toBe("2026-09-20");
    expect(toIsoDate(span.endDate)).toBe("2026-10-10");
    expect(span.progressPct).toBe(75);

    expect(
      computeTaskScheduleWarning(
        { dueDate: utcDate(2026, 10, 15), status: TaskStatus.IN_PROGRESS },
        utcDate(2026, 10, 10),
      ),
    ).toBe(true);

    // TMP not applicable -> remaining weights 40 + 30 + 15 + 10 = 95 normalized to 100%
    const phases = [
      {
        phase: PhaseType.DEVELOPMENT,
        startDate: null,
        endDate: null,
        progressPct: 100,
        phaseStatus: PhaseStatus.DONE,
        isApplicable: true,
        datesLocked: false,
      },
      {
        phase: PhaseType.TMP,
        startDate: null,
        endDate: null,
        progressPct: 0,
        phaseStatus: PhaseStatus.NONE,
        isApplicable: false,
        datesLocked: false,
      },
      {
        phase: PhaseType.SIT_UAT,
        startDate: null,
        endDate: null,
        progressPct: 100,
        phaseStatus: PhaseStatus.DONE,
        isApplicable: true,
        datesLocked: false,
      },
      {
        phase: PhaseType.RCB,
        startDate: null,
        endDate: null,
        progressPct: 100,
        phaseStatus: PhaseStatus.DONE,
        isApplicable: true,
        datesLocked: false,
      },
      {
        phase: PhaseType.GO_LIVE,
        startDate: null,
        endDate: null,
        progressPct: 0,
        phaseStatus: PhaseStatus.NONE,
        isApplicable: true,
        datesLocked: false,
      },
    ];
    expect(computeWeightedProjectProgress(phases)).toBe(Math.round((85 / 95) * 100));
    expect(computeRecommendedProjectStatus(LifecycleStatus.SIT_UAT, phases, [])).toBe(
      LifecycleStatus.LIVE,
    );

    expect(classifyDailyLoad(2, 1)).toBe("Normal");
    expect(classifyDailyLoad(3, 0)).toBe("High Load");
    expect(classifyDailyLoad(2, 2)).toBe("Overload");
    expect(classifyDailyLoad(4, 0)).toBe("Overload");
  });
});

describe("Idempotent SQLite Importer + ConflictReview Guard", () => {
  let tmpDir: string;
  let prisma: PrismaClient;

  beforeAll(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "rpa-mgmt-test-"));
    const dbFile = path.join(tmpDir, "test.db");
    const dbUrl = `file:${dbFile}`;
    execSync("npx prisma migrate deploy", {
      cwd: process.cwd(),
      env: { ...process.env, DATABASE_URL: dbUrl },
      stdio: "pipe",
    });
    prisma = new PrismaClient({
      datasources: { db: { url: dbUrl } },
    });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("imports cleanly, produces 0 creates & 0 updates on second run, and queues ConflictReview on manualWebOverride", async () => {
    const first = await importWorkbookFromFile(prisma, EXCEL_PATH, {
      referenceDate: utcDate(2026, 12, 6)!,
    });
    expect(first.mode).toBe("INITIAL");
    expect(first.report.parsedCounts.manageRpaProjects).toBe(61);
    expect(first.report.parsedCounts.timelineFallbackTasks).toBe(6);
    expect(first.stats.projects.created).toBe(71);
    expect(first.stats.tasks.created).toBe(44);
    expect(first.stats.robots.created).toBe(44);

    // Second import — strict idempotency: 0 created AND 0 updated across all 8 tables
    const second = await importWorkbookFromFile(prisma, EXCEL_PATH, {
      referenceDate: utcDate(2026, 12, 6)!,
    });
    expect(second.mode).toBe("REIMPORT");
    expect(second.report.sameHashAsPrevious).toBe(true);
    for (const [, counter] of Object.entries(second.stats)) {
      expect(counter.created).toBe(0);
      expect(counter.updated).toBe(0);
    }

    // Simulate a manual web edit protected by manualWebOverride = true
    const sampleTask = await prisma.toDoTask.findFirstOrThrow({
      where: { progressPct: { lt: 100 } },
    });
    await prisma.toDoTask.update({
      where: { id: sampleTask.id },
      data: { progressPct: 77, manualWebOverride: true },
    });

    const third = await importWorkbookFromFile(prisma, EXCEL_PATH, {
      referenceDate: utcDate(2026, 12, 6)!,
    });
    expect(third.stats.tasks.conflicts).toBe(1);

    const persisted = await prisma.toDoTask.findUniqueOrThrow({
      where: { id: sampleTask.id },
    });
    expect(persisted.progressPct).toBe(77); // Web edit preserved!

    const conflict = await prisma.conflictReview.findFirst({
      where: { entityType: "ToDoTask", entityId: sampleTask.id },
    });
    expect(conflict?.state).toBe("PENDING");
  });
});
