import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PhaseType, PrismaClient, TaskStatus } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildFilterQueryString, parseGlobalFilters } from "@/lib/filters";
import { importWorkbookFromFile } from "@/server/excel/importer";
import { utcDate } from "@/server/excel/normalize/dates";
import { recomputeProjectRollup } from "@/server/services/reconciler-service";

const EXCEL_PATH = path.resolve(process.cwd(), "excel/rpa-management.xlsx");

describe("Phase 2 — Global Filters & Reconciler Service", () => {
  it("parses and serializes Global Cross-Filtering query parameters cleanly", () => {
    const filters = parseGlobalFilters({
      q: "  QRIS  ",
      status: "LIVE",
      env: "PRODUCTION",
      unit: "DBO",
      pic: "ALL",
    });
    expect(filters).toEqual({
      q: "QRIS",
      project: undefined,
      pic: undefined,
      env: "PRODUCTION",
      status: "LIVE",
      unit: "DBO",
    });
    expect(buildFilterQueryString(filters)).toBe(
      "?q=QRIS&env=PRODUCTION&status=LIVE&unit=DBO",
    );
  });

  let tmpDir: string;
  let prisma: PrismaClient;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "rpa-phase2-test-"));
    const dbUrl = `file:${path.join(tmpDir, "phase2.db")}`;
    execSync("npx prisma migrate deploy", {
      cwd: process.cwd(),
      env: { ...process.env, DATABASE_URL: dbUrl },
      stdio: "pipe",
    });
    prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    await importWorkbookFromFile(prisma, EXCEL_PATH, {
      referenceDate: utcDate(2026, 12, 6)!,
    });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("rolls up task progress to SDLC phases and flags scheduleWarning when phase end date is pulled earlier", async () => {
    const task = await prisma.toDoTask.findFirstOrThrow({
      where: {
        status: TaskStatus.IN_PROGRESS,
        dueDate: { not: null },
        project: { lifecycleStatus: "DEVELOPMENT" },
      },
      include: { project: { include: { timelines: true } } },
    });

    const devPhase = task.project.timelines.find(
      (t) => t.phase === PhaseType.DEVELOPMENT,
    )!;

    // Pull DEVELOPMENT phase end date 10 days earlier than the active task's dueDate & lock it
    const pulledEnd = new Date(task.dueDate!.getTime() - 10 * 86_400_000);
    await prisma.projectTimeline.update({
      where: { id: devPhase.id },
      data: { endDate: pulledEnd, datesLocked: true },
    });

    await recomputeProjectRollup(prisma, task.projectId);

    const warnedTask = await prisma.toDoTask.findUniqueOrThrow({
      where: { id: task.id },
    });
    expect(warnedTask.scheduleWarning).toBe(true);

    // Completing all tasks on this project clears scheduleWarning and advances progress
    await prisma.toDoTask.updateMany({
      where: { projectId: task.projectId },
      data: { status: TaskStatus.DONE, progressPct: 100 },
    });
    await recomputeProjectRollup(prisma, task.projectId);

    const clearedTask = await prisma.toDoTask.findUniqueOrThrow({
      where: { id: task.id },
    });
    expect(clearedTask.scheduleWarning).toBe(false);

    const refreshedDev = await prisma.projectTimeline.findUniqueOrThrow({
      where: { id: devPhase.id },
    });
    expect(refreshedDev.progressPct).toBe(100);
  });
});
