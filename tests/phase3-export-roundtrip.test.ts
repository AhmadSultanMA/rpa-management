import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { AuditAction, ChangeSource, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import {
  importWorkbookFromBuffer,
  importWorkbookFromFile,
} from "@/server/excel/importer";
import { utcDate } from "@/server/excel/normalize/dates";
import { isRoundTripWorkbook } from "@/server/excel/roundtrip-importer";
import {
  loadWorkbookFromBuffer,
  loadWorkbookFromFile,
} from "@/server/excel/workbook-reader";
import {
  buildComplianceReportData,
  renderComplianceMarkdown,
} from "@/server/export/compliance-report";
import {
  buildWeeklyDigestData,
  renderWeeklyDigestMarkdown,
} from "@/server/export/weekly-digest";
import { generateFullWorkbookSnapshot } from "@/server/export/workbook-export";
import { recordAuditLog } from "@/server/services/audit";

const EXCEL_PATH = path.resolve(process.cwd(), "excel/rpa-management.xlsx");

describe("Phase 3 — 6-Sheet Round-Trip Export/Import & Executive Reports", () => {
  let tmpDir: string;
  let prisma: PrismaClient;
  const refDate = utcDate(2026, 12, 6)!;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "rpa-phase3-test-"));
    const dbUrl = `file:${path.join(tmpDir, "phase3.db")}`;
    execSync("npx prisma migrate deploy", {
      cwd: process.cwd(),
      env: { ...process.env, DATABASE_URL: dbUrl },
      stdio: "pipe",
    });
    prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    await importWorkbookFromFile(prisma, EXCEL_PATH, { referenceDate: refDate });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("exports 6 sheets with hidden System_Record_ID and re-imports with 0 creates & 0 duplicates", async () => {
    const legacyWb = loadWorkbookFromFile(EXCEL_PATH);
    expect(isRoundTripWorkbook(legacyWb)).toBe(false);

    const snapshotBuf = await generateFullWorkbookSnapshot(prisma, refDate);
    expect(snapshotBuf.byteLength).toBeGreaterThan(5_000);

    const parsedSnap = loadWorkbookFromBuffer(snapshotBuf, "snapshot.xlsx");
    expect(isRoundTripWorkbook(parsedSnap)).toBe(true);
    expect(parsedSnap.sheetNames).toEqual([
      "Manage RPA",
      "Ongoing Timeline",
      "To Do List RPA",
      "Manage Robot",
      "IP RPA",
      "Executive Summary & Alerts",
    ]);

    // Verify hidden System_Record_ID column metadata in exported sheets (cellStyles: true parses <cols>)
    const rawWb = XLSX.read(snapshotBuf, { type: "buffer", cellStyles: true });
    for (const name of [
      "Manage RPA",
      "Ongoing Timeline",
      "To Do List RPA",
      "Manage Robot",
      "IP RPA",
    ]) {
      const cols = rawWb.Sheets[name]["!cols"];
      expect(cols?.[0]?.hidden).toBe(true);
    }

    // Unmodified Round-Trip Re-Import -> 0 created, 0 updated, 0 conflicts
    const rt = await importWorkbookFromBuffer(
      prisma,
      snapshotBuf,
      "snapshot.xlsx",
      { referenceDate: refDate },
    );
    expect(rt.mode).toBe("ROUNDTRIP");
    expect(rt.stats.servers.created).toBe(0);
    expect(rt.stats.servers.updated).toBe(0);
    expect(rt.stats.projects.created).toBe(0);
    expect(rt.stats.projects.updated).toBe(0);
    expect(rt.stats.tasks.created).toBe(0);
    expect(rt.stats.tasks.updated).toBe(0);
    expect(rt.stats.robots.created).toBe(0);
    expect(rt.stats.robots.updated).toBe(0);
  });

  it("applies Excel edits on non-overridden rows and queues ConflictReview on manualWebOverride rows", async () => {
    // Mark first project as manualWebOverride = true
    const protectedProj = await prisma.project.findFirstOrThrow({
      orderBy: { projectCode: "asc" },
    });
    await prisma.project.update({
      where: { id: protectedProj.id },
      data: { manualWebOverride: true },
    });

    const editableTask = await prisma.toDoTask.findFirstOrThrow({
      where: { manualWebOverride: false, progressPct: { lt: 90 } },
    });

    // Export snapshot, then edit both rows in Excel buffer
    const buf = await generateFullWorkbookSnapshot(prisma, refDate);
    const wb = XLSX.read(buf, { type: "buffer" });

    // 1) Change Priority (col F = index 5) on protectedProj in "Manage RPA"
    const wsManage = wb.Sheets["Manage RPA"];
    const manageRange = XLSX.utils.decode_range(wsManage["!ref"]!);
    for (let r = 1; r <= manageRange.e.r; r++) {
      const idCell = wsManage[XLSX.utils.encode_cell({ r, c: 0 })];
      if (idCell?.v === protectedProj.id) {
        wsManage[XLSX.utils.encode_cell({ r, c: 5 })] = {
          t: "s",
          v: protectedProj.priority === "CRITICAL" ? "LOW" : "CRITICAL",
        };
      }
    }

    // 2) Change Progress_Pct (col K = index 10) on editableTask in "To Do List RPA"
    const wsTodo = wb.Sheets["To Do List RPA"];
    const todoRange = XLSX.utils.decode_range(wsTodo["!ref"]!);
    for (let r = 1; r <= todoRange.e.r; r++) {
      const idCell = wsTodo[XLSX.utils.encode_cell({ r, c: 0 })];
      if (idCell?.v === editableTask.id) {
        wsTodo[XLSX.utils.encode_cell({ r, c: 10 })] = { t: "n", v: 88 };
      }
    }

    const editedBuf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
    const res = await importWorkbookFromBuffer(
      prisma,
      Buffer.isBuffer(editedBuf) ? editedBuf : Buffer.from(editedBuf),
      "edited-snapshot.xlsx",
      { referenceDate: refDate },
    );

    expect(res.mode).toBe("ROUNDTRIP");
    expect(res.stats.projects.created).toBe(0);
    expect(res.stats.projects.conflicts).toBe(1);
    expect(res.stats.tasks.created).toBe(0);
    expect(res.stats.tasks.updated).toBe(1);

    // Web priority was protected; task progress was updated to 88%
    const checkProj = await prisma.project.findUniqueOrThrow({
      where: { id: protectedProj.id },
    });
    expect(checkProj.priority).toBe(protectedProj.priority);

    const checkTask = await prisma.toDoTask.findUniqueOrThrow({
      where: { id: editableTask.id },
    });
    expect(checkTask.progressPct).toBe(88);
  });

  it("generates Weekly Digest and Infrastructure & License Compliance reports accurately", async () => {
    const sampleProj = await prisma.project.findFirstOrThrow({
      where: { lifecycleStatus: "SIT_UAT" },
    });
    await recordAuditLog(prisma, {
      entityType: "Project",
      entityId: sampleProj.id,
      action: AuditAction.UPDATE,
      source: ChangeSource.WEB,
      before: { lifecycleStatus: "SIT_UAT" },
      after: { lifecycleStatus: "LIVE" },
    });

    const digest = await buildWeeklyDigestData(prisma, new Date());
    expect(digest.phaseTransitions.length).toBeGreaterThanOrEqual(1);
    const digestMd = renderWeeklyDigestMarkdown(digest);
    expect(digestMd).toContain("Weekly RPA PIC & Project Status Digest");
    expect(digestMd).toContain(sampleProj.projectCode);

    const compliance = await buildComplianceReportData(prisma, refDate);
    expect(compliance.liveCollisionCount).toBe(271);
    expect(compliance.licenseRenewals.expired).toHaveLength(13);
    expect(compliance.licenseRenewals.unknownDates).toHaveLength(39);
    const complianceMd = renderComplianceMarkdown(compliance);
    expect(complianceMd).toContain("Infrastructure & License Compliance Report");
  });
});
