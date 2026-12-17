import fs from "node:fs";
import path from "node:path";
import {
  BotStatus,
  LifecycleStatus,
  PhaseType,
  PicRole,
  PicTeam,
  PrismaClient,
  Priority,
  ScheduleFreq,
  TaskStatus,
} from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resolvePrismaClient } from "@/lib/prisma";
import { setupPostgresTestDb, TEST_ADMIN_USER } from "./helpers/postgres-test-db";
import {
  getDashboardData,
  getFleetReportsData,
  getProjectDetailData,
  getProjectsData,
} from "@/server/services/queries";
import {
  CORE_ASP_PICS,
  getScheduleSlotTone,
  IDG_LABEL,
  isDevelopedByIdg,
} from "@/lib/tokens";
import {
  generateFleetScheduleWorkbook,
  generateFleetUtilizationWorkbook,
} from "@/server/export/fleet-reports";
import {
  buildUsecaseReviewRows,
  chunkUsecasePages,
  generateUsecaseReviewWorkbook,
} from "@/server/export/usecase-review";
import * as XLSX from "xlsx";
import { createPicAction } from "@/server/actions/pic-actions";
import {
  createProjectAction,
  createProjectInterconnectionAction,
  createProjectReferenceAction,
  deleteProjectInterconnectionAction,
  deleteProjectReferenceAction,
  updateProjectAction,
  updateProjectInterconnectionAction,
  updateProjectReferenceAction,
} from "@/server/actions/project-actions";
import { parseLegacyInterconnections } from "@/server/excel/normalize/interconnections";
import {
  createTaskAction,
  updateTaskAction,
} from "@/server/actions/task-actions";
import {
  buildServerBotTimeline,
  MINUTES_PER_DAY,
  TimelineJobInput,
} from "@/server/domain/capacity-guard/robot-timeline";
import { importWorkbookFromFile } from "@/server/excel/importer";
import { utcDate } from "@/server/excel/normalize/dates";

const EXCEL_PATH = path.resolve(process.cwd(), "excel/rpa-management.xlsx");

describe("Phase 5 — 1 Project/1 PIC Auto-Sync & Unified FIFO 24h Robot Timeline", () => {
  let cleanupDb: (() => Promise<void>) | undefined;
  let prisma: PrismaClient;
  const refDate = utcDate(2026, 12, 6)!;

  beforeAll(async () => {
    const handle = await setupPostgresTestDb("phase5", {
      bindGlobalClient: true,
      bindAdminSession: true,
    });
    prisma = handle.prisma;
    cleanupDb = handle.cleanup;
    await importWorkbookFromFile(prisma, EXCEL_PATH, { referenceDate: refDate });
  });

  afterAll(async () => {
    await cleanupDb?.();
  });

  it("enforces 1 Project — 1 PIC — Many Tasks, auto-syncs Task -> PIC Timeline, and computes progress from status without slider", async () => {
    const picA = await createPicAction({
      fullName: "PIC Satu Proyek",
      role: PicRole.DEVELOPER,
      team: PicTeam.ASP,
    });
    const picB = await createPicAction({
      fullName: "PIC Pengganti Proyek",
      role: PicRole.DEVELOPER,
      team: PicTeam.ASP,
    });
    expect(picA.ok && picB.ok).toBe(true);

    const proj = await createProjectAction({
      projectName: "Proyek Single PIC Sync",
      businessUnit: "CTG",
      lifecycleStatus: LifecycleStatus.DEVELOPMENT,
      priority: Priority.HIGH,
      leadPicId: picA.data!.id,
    });
    expect(proj.ok).toBe(true);
    const projectId = proj.data!.id;

    // Create task without specifying picId or dates -> inherits project's 1 PIC and auto-syncs DEV timeline
    const t1 = await createTaskAction({
      projectId,
      picId: picB.data!.id, // should be overridden by project.leadPicId!
      taskTitle: "Build Queue Dispatcher",
      status: TaskStatus.IN_PROGRESS,
    });
    expect(t1.ok).toBe(true);

    const dbTask = await prisma.toDoTask.findUniqueOrThrow({
      where: { id: t1.data!.id },
    });
    expect(dbTask.picId).toBe(picA.data!.id);
    expect(dbTask.progressPct).toBe(50); // IN_PROGRESS -> 50% without slider
    expect(dbTask.startDate).not.toBeNull();
    expect(dbTask.dueDate).not.toBeNull();

    // PIC Timeline phase DEVELOPMENT is automatically populated & rolled up
    const devTimeline = await prisma.projectTimeline.findUniqueOrThrow({
      where: {
        projectId_phase: { projectId, phase: PhaseType.DEVELOPMENT },
      },
    });
    expect(devTimeline.picId).toBe(picA.data!.id);
    expect(devTimeline.progressPct).toBe(50);
    expect(devTimeline.startDate).not.toBeNull();

    // Completing task via status updates progressPct to 100% automatically
    await updateTaskAction({ id: dbTask.id, status: TaskStatus.DONE });
    const doneTask = await prisma.toDoTask.findUniqueOrThrow({ where: { id: dbTask.id } });
    expect(doneTask.progressPct).toBe(100);

    // Changing Project's single PIC aligns all tasks & timelines to picB
    await updateProjectAction({ id: projectId, leadPicId: picB.data!.id });
    const alignedTask = await prisma.toDoTask.findUniqueOrThrow({ where: { id: dbTask.id } });
    const alignedTimeline = await prisma.projectTimeline.findUniqueOrThrow({
      where: {
        projectId_phase: { projectId, phase: PhaseType.DEVELOPMENT },
      },
    });
    expect(alignedTask.picId).toBe(picB.data!.id);
    expect(alignedTimeline.picId).toBe(picB.data!.id);
  });

  it("orders jobs by start -> project priority, shifts overlaps via FIFO, marks PLANNED grey, FORCED_COLLISION red, and maps 24h free slots", () => {
    const serverMeta = {
      serverKey: "10.0.1.240",
      serverId: "srv-1",
      serverIp: "10.0.1.240",
      serverHostname: "RPA-PROD-01",
      serverDisplayName: "Prod Unattended #1",
    };

    const jobs: TimelineJobInput[] = [
      {
        id: "job-low",
        robotName: "Low Priority Bot",
        projectId: "p-low",
        projectCode: "PRJ-003",
        projectName: "Low Proj",
        projectPriority: Priority.LOW,
        serverId: "srv-1",
        serverIp: "10.0.1.240",
        serverHostname: "RPA-PROD-01",
        operationalStatus: BotStatus.ACTIVE,
        scheduleFrequency: ScheduleFreq.DAILY,
        activeDays: ["ALL"],
        durationMinutes: 30,
        runSlots: [480], // 08:00
      },
      {
        id: "job-crit",
        robotName: "Critical Priority Bot",
        projectId: "p-crit",
        projectCode: "PRJ-001",
        projectName: "Crit Proj",
        projectPriority: Priority.CRITICAL,
        serverId: "srv-1",
        serverIp: "10.0.1.240",
        serverHostname: "RPA-PROD-01",
        operationalStatus: BotStatus.ACTIVE,
        scheduleFrequency: ScheduleFreq.DAILY,
        activeDays: ["ALL"],
        durationMinutes: 45,
        runSlots: [480], // same 08:00 start -> wins priority tie-breaker!
      },
      {
        id: "job-planned",
        robotName: "Planned Medium Bot",
        projectId: "p-plan",
        projectCode: "PRJ-002",
        projectName: "Planned Proj",
        projectPriority: Priority.MEDIUM,
        serverId: "srv-1",
        serverIp: "10.0.1.240",
        serverHostname: "RPA-PROD-01",
        operationalStatus: BotStatus.PLANNED,
        scheduleFrequency: ScheduleFreq.DAILY,
        activeDays: ["ALL"],
        durationMinutes: 25,
        runSlots: [480], // same 08:00 start -> placed 2nd (after CRITICAL, before LOW) with PLANNED visualState
      },
      {
        id: "job-overflow",
        robotName: "Late Night Overflow Bot",
        projectId: "p-over",
        projectCode: "PRJ-004",
        projectName: "Overflow Proj",
        projectPriority: Priority.HIGH,
        serverId: "srv-1",
        serverIp: "10.0.1.240",
        serverHostname: "RPA-PROD-01",
        operationalStatus: BotStatus.ACTIVE,
        scheduleFrequency: ScheduleFreq.DAILY,
        activeDays: ["ALL"],
        durationMinutes: 30,
        runSlots: [1425], // 23:45 -> ends 24:15 (> 1440) -> FORCED_COLLISION!
      },
    ];

    const tl = buildServerBotTimeline(serverMeta, jobs, { includePlanned: true });
    expect(tl.blocks).toHaveLength(4);

    // Order at 08:00 (480): CRITICAL (480..525), PLANNED MEDIUM (525..550), LOW (550..580)
    expect(tl.blocks[0].jobId).toBe("job-crit");
    expect(tl.blocks[0].effectiveStart).toBe(480);
    expect(tl.blocks[0].effectiveEnd).toBe(525);
    expect(tl.blocks[0].visualState).toBe("ACTIVE");

    expect(tl.blocks[1].jobId).toBe("job-planned");
    expect(tl.blocks[1].effectiveStart).toBe(525);
    expect(tl.blocks[1].effectiveEnd).toBe(550);
    expect(tl.blocks[1].isFifoShifted).toBe(true);
    expect(tl.blocks[1].visualState).toBe("PLANNED");

    expect(tl.blocks[2].jobId).toBe("job-low");
    expect(tl.blocks[2].effectiveStart).toBe(550);
    expect(tl.blocks[2].effectiveEnd).toBe(580);
    expect(tl.blocks[2].isFifoShifted).toBe(true);
    expect(tl.blocks[2].visualState).toBe("ACTIVE");

    // 23:45 + 30m = 1455 > 1440 -> FORCED_COLLISION
    expect(tl.blocks[3].jobId).toBe("job-overflow");
    expect(tl.blocks[3].isForcedCollision).toBe(true);
    expect(tl.blocks[3].visualState).toBe("FORCED_COLLISION");
    expect(tl.forcedCollisions).toHaveLength(1);

    // 24h accounting: used + free === 1440
    // Occupied intervals in [0..1440]: [480..580] (100m) + [1425..1440] (15m) = 115m used, 1325m free
    expect(tl.usedMinutes).toBe(115);
    expect(tl.freeMinutes).toBe(MINUTES_PER_DAY - 115);
    expect(tl.freeSlots).toEqual([
      { startMin: 0, endMin: 480, durationMinutes: 480 },
      { startMin: 580, endMin: 1425, durationMinutes: 845 },
    ]);

    // windowEndMin defines trigger-start window (e.g. 9 - 11 AM -> 11:00 start), not execution-finish cutoff
    const sukukTl = buildServerBotTimeline(
      {
        serverKey: "10.0.24.63",
        serverId: "srv-63",
        serverIp: "10.0.24.63",
        serverHostname: "VWA01RPA02",
        serverDisplayName: "RPABOT2",
      },
      [
        {
          id: "job-sukuk",
          robotName: "Otomasi Distribusi Kupon Sukuk via Magic",
          projectId: "p-sukuk",
          projectCode: "PRJ-SUKUK",
          projectName: "Distribusi Kupon Sukuk",
          projectPriority: Priority.MEDIUM,
          serverId: "srv-63",
          serverIp: "10.0.24.63",
          serverHostname: "VWA01RPA02",
          operationalStatus: BotStatus.ACTIVE,
          scheduleFrequency: ScheduleFreq.MONTHLY,
          activeDays: ["ALL"],
          windowStartMin: 540,
          windowEndMin: 660,
          durationMinutes: 15,
          runSlots: [540, 660],
        },
        {
          id: "job-self-overlap",
          robotName: "Self Overrun Job",
          projectId: "p-self",
          projectCode: "PRJ-SELF",
          projectName: "Self Overrun",
          projectPriority: Priority.LOW,
          serverId: "srv-63",
          serverIp: "10.0.24.63",
          serverHostname: "VWA01RPA02",
          operationalStatus: BotStatus.ACTIVE,
          scheduleFrequency: ScheduleFreq.DAILY,
          activeDays: ["ALL"],
          durationMinutes: 45,
          runSlots: [720, 750], // 12:00..12:45 overruns 12:30 next run
        },
      ],
    );
    const sukukBlocks = sukukTl.blocks.filter((b) => b.jobId === "job-sukuk");
    expect(sukukBlocks).toHaveLength(2);
    expect(sukukBlocks[1].effectiveStart).toBe(660);
    expect(sukukBlocks[1].effectiveEnd).toBe(675);
    expect(sukukBlocks[1].isForcedCollision).toBe(false);
    expect(sukukBlocks[1].visualState).toBe("ACTIVE");

    const selfOverlapFirst = sukukTl.blocks.find(
      (b) => b.jobId === "job-self-overlap" && b.requestedStart === 720,
    )!;
    expect(selfOverlapFirst.isForcedCollision).toBe(true);
    expect(selfOverlapFirst.visualState).toBe("FORCED_COLLISION");
  });

  it("removes Tasks, Timeline, and Robots from Sidebar NAV_ITEMS and supports picUserName + ProjectReference CRUD with SyncAuditLog", async () => {
    const sidebarSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/layout/sidebar.tsx"),
      "utf8",
    );
    expect(sidebarSrc).not.toContain('href: "/tasks"');
    expect(sidebarSrc).not.toContain('href: "/timeline"');
    expect(sidebarSrc).not.toContain('href: "/robots"');
    expect(sidebarSrc).toContain('href: "/infrastructure"');

    const proj = await createProjectAction({
      projectName: "Proyek Multi Folder Reference",
      businessUnit: "DBO",
      productOwnerUnit: "Digital Banking",
      picUserName: "Bapak Andi Pratama",
      picUserContact: "andi.pratama@bankbsi.co.id",
      crName: "CR-2026-099",
      crDate: "2026-12-01",
      packageVersion: "2.1.0",
      progressNote: "Initial kickoff",
      references: [
        { folderName: "BRD & FSD", folderUrl: "https://drive.google.com/brd" },
        { folderName: "UAT Evidence", folderUrl: "https://drive.google.com/uat" },
      ],
    });
    expect(proj.ok).toBe(true);
    const projectId = proj.data!.id;

    const createdProj = await prisma.project.findUniqueOrThrow({
      where: { id: projectId },
      include: { references: true },
    });
    expect(createdProj.picUserName).toBe("Bapak Andi Pratama");
    expect(createdProj.references).toHaveLength(2);

    // Add 3rd reference, update 1st, delete 2nd
    const addRef = await createProjectReferenceAction({
      projectId,
      folderName: "Production Runbook",
      folderUrl: "https://drive.google.com/runbook",
    });
    expect(addRef.ok).toBe(true);

    const refToEdit = createdProj.references[0];
    const updRef = await updateProjectReferenceAction({
      id: refToEdit.id,
      folderName: "BRD & FSD Final",
      folderUrl: "https://drive.google.com/brd-final",
    });
    expect(updRef.ok).toBe(true);

    const delRef = await deleteProjectReferenceAction(createdProj.references[1].id);
    expect(delRef.ok).toBe(true);

    const remainingRefs = await prisma.projectReference.findMany({
      where: { projectId },
      orderBy: { sortOrder: "asc" },
    });
    expect(remainingRefs).toHaveLength(2);
    expect(remainingRefs.map((r) => r.folderName)).toContain("BRD & FSD Final");
    expect(remainingRefs.map((r) => r.folderName)).toContain("Production Runbook");

    // Verify SyncAuditLog recorded ProjectReference mutations under Local Admin
    const refAudits = await prisma.syncAuditLog.findMany({
      where: { entityType: "ProjectReference" },
    });
    expect(refAudits.length).toBeGreaterThanOrEqual(3);
    expect(refAudits.every((a) => a.changedById === TEST_ADMIN_USER.id)).toBe(true);

    // Regression: getProjectsData & getProjectDetailData succeed and stale pre-migration Prisma singleton is replaced
    const listData = await getProjectsData({});
    expect(listData.projects.some((p) => p.id === projectId)).toBe(true);

    const detailData = await getProjectDetailData(projectId);
    expect(detailData?.project.picUserName).toBe("Bapak Andi Pratama");
    expect(detailData?.project.references).toHaveLength(2);

    let disconnected = false;
    const staleClient = {
      projectReference: {},
      $disconnect: async () => {
        disconnected = true;
      },
    } as unknown as PrismaClient;
    const freshClient = resolvePrismaClient(staleClient, "old-stamp", "new-stamp");
    expect(disconnected).toBe(true);
    expect("projectReference" in freshClient).toBe(true);
    await freshClient.$disconnect();
  });

  it("parses legacy interconnections safely and supports Business Impact (Before/After) + ProjectInterconnection CRUD with SyncAuditLog", async () => {
    // 1. Legacy parser unit assertions
    expect(parseLegacyInterconnections("SMTP EmailFTP (10.0.17.45)")).toEqual([
      { connectionName: "SMTP Email", ipAddress: null },
      { connectionName: "FTP", ipAddress: "10.0.17.45" },
    ]);
    expect(
      parseLegacyInterconnections(
        "Teams Web, Web OCR, SFTP\nSFTP 10.0.1.243 Port 6969\nBPN (https://htel.atrbpn.go.id)",
      ),
    ).toEqual([
      { connectionName: "Teams Web", ipAddress: null },
      { connectionName: "Web OCR", ipAddress: null },
      { connectionName: "SFTP", ipAddress: null },
      { connectionName: "SFTP", ipAddress: "10.0.1.243:6969" },
      { connectionName: "BPN", ipAddress: "https://htel.atrbpn.go.id" },
    ]);

    // 2. Create project with Business Impact + multi-interconnections
    const created = await createProjectAction({
      projectName: "Proyek Business Impact & Multi Interconnection",
      businessUnit: "OPS",
      costEfficiencyBefore: "Manual overtime 40 jam/bulan",
      costEfficiencyAfter: "Hemat biaya lembur 80%",
      productivityBefore: "Proses 20 transaksi/hari",
      productivityAfter: "Proses 180 transaksi/hari",
      processBefore: "Input manual multi-sheet",
      processAfter: "Otomatisasi end-to-end RPA",
      qualityRiskBefore: "Human error 4.5%",
      qualityRiskAfter: "Error rate < 0.2% dengan audit log",
      interconnections: [
        { connectionName: "SMTP Email", ipAddress: null },
        { connectionName: "FTP", ipAddress: "10.0.17.45" },
      ],
    });
    expect(created.ok).toBe(true);
    const projectId = created.data!.id;

    // 3. Update Business Impact via Overview action
    const updated = await updateProjectAction({
      id: projectId,
      costEfficiencyAfter: "Hemat biaya lembur 85% setelah optimasi",
    });
    expect(updated.ok).toBe(true);

    // 4. Add, update, and delete ProjectInterconnection items
    const addConn = await createProjectInterconnectionAction({
      projectId,
      connectionName: "SFTP Prod",
      ipAddress: "10.0.1.243:6969",
    });
    expect(addConn.ok).toBe(true);

    const detailBefore = await getProjectDetailData(projectId);
    expect(detailBefore?.project.costEfficiencyAfter).toBe(
      "Hemat biaya lembur 85% setelah optimasi",
    );
    expect(detailBefore?.project.interconnections).toHaveLength(3);

    const updConn = await updateProjectInterconnectionAction({
      id: addConn.data!.id,
      connectionName: "SFTP Prod Primary",
      ipAddress: "10.0.1.244:6969",
    });
    expect(updConn.ok).toBe(true);

    const delConn = await deleteProjectInterconnectionAction(
      detailBefore!.project.interconnections[0].id,
    );
    expect(delConn.ok).toBe(true);

    const detailAfter = await getProjectDetailData(projectId);
    expect(detailAfter?.project.interconnections).toHaveLength(2);
    expect(
      detailAfter?.project.interconnections.map((c) => c.connectionName),
    ).toEqual(["FTP", "SFTP Prod Primary"]);
    expect(detailAfter?.project.interconnection).toContain("10.0.1.244:6969");

    // 5. Verify SyncAuditLog recorded ProjectInterconnection mutations under Local Admin
    const connAudits = await prisma.syncAuditLog.findMany({
      where: { entityType: "ProjectInterconnection" },
    });
    expect(connAudits.length).toBeGreaterThanOrEqual(3);
    expect(connAudits.every((a) => a.changedById === TEST_ADMIN_USER.id)).toBe(
      true,
    );
  });

  it("builds PLAN RPA 2027 dashboard summary for 4 main PICs and Usecase Review (max 4/page PDF + Excel export)", async () => {
    const dash = await getDashboardData({});
    expect(dash.planRpaSummary.totalCount).toBeGreaterThan(0);
    expect(dash.planRpaSummary.unitBreakdown.length).toBeGreaterThan(0);
    expect(dash.planRpaSummary.topUseCases.length).toBeGreaterThan(0);

    const allowedCoreSet = new Set<string>(CORE_ASP_PICS);
    expect(
      dash.workloadByPic.every((w) => allowedCoreSet.has(w.fullName)),
    ).toBe(true);

    // Chunking rule: max 4 usecases per PDF page
    const samplePages = chunkUsecasePages([1, 2, 3, 4, 5, 6, 7, 8, 9], 4);
    expect(samplePages.map((p) => p.length)).toEqual([4, 4, 1]);

    // Build review rows from filtered query and generate Excel workbook
    const reviewRows = await buildUsecaseReviewRows(prisma, {
      filters: { unit: "OPS" },
    });
    expect(reviewRows.length).toBeGreaterThanOrEqual(1);
    const impactRow = reviewRows.find(
      (r) => r.projectName === "Proyek Business Impact & Multi Interconnection",
    );
    expect(impactRow).toBeDefined();
    expect(impactRow!.businessImpact.costEfficiencyAfter).toContain("85%");
    expect(impactRow!.timelineLines.length).toBeGreaterThanOrEqual(1);

    const xlsxBuf = generateUsecaseReviewWorkbook(reviewRows);
    const wb = XLSX.read(xlsxBuf, { type: "buffer" });
    expect(wb.SheetNames).toContain("Usecase Review");
    const parsed = XLSX.utils.sheet_to_json<Record<string, unknown>>(
      wb.Sheets["Usecase Review"],
    );
    expect(parsed.length).toBe(reviewRows.length);
    expect(Object.keys(parsed[0])).toEqual(
      expect.arrayContaining([
        "Usecase / Project",
        "Robot",
        "Deskripsi Robot",
        "Status",
        "Cost Efficiency (Before)",
        "Cost Efficiency (After)",
        "Productivity (Before)",
        "Productivity (After)",
        "Process (Before)",
        "Process (After)",
        "Quality Risk (Before)",
        "Quality Risk (After)",
        "Timeline Robot",
      ]),
    );

    // Fleet Reports (/reports): KPIs, 24h utilization per server, and Excel exports
    const sidebarSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/layout/sidebar.tsx"),
      "utf8",
    );
    expect(sidebarSrc).toContain('href: "/reports"');

    const fleetReports = await getFleetReportsData({});
    expect(fleetReports.kpis.robotsInInventory).toBe(
      fleetReports.kpis.unattendedCount + fleetReports.kpis.attendedCount,
    );
    expect(
      fleetReports.kpis.projectsWithActiveSchedule +
        fleetReports.kpis.projectsNoActiveSchedule,
    ).toBe(fleetReports.kpis.totalProjectsEvaluated);
    expect(fleetReports.servers.length).toBeGreaterThan(0);
    for (const srv of fleetReports.servers) {
      expect(srv.usedMinutes + srv.freeMinutes).toBe(MINUTES_PER_DAY);
    }

    const utilWb = XLSX.read(generateFleetUtilizationWorkbook(fleetReports), {
      type: "buffer",
    });
    expect(utilWb.SheetNames).toEqual(["Summary KPI", "Utilisasi RPA"]);

    const schedWb = XLSX.read(generateFleetScheduleWorkbook(fleetReports), {
      type: "buffer",
    });
    expect(schedWb.SheetNames).toEqual(["Robot Automation Schedule"]);
  });

  it("evaluates isDevelopedByIdg single-condition indicator accurately across valid names and empty placeholders", () => {
    expect(IDG_LABEL).toBe("Developed by IDG");
    expect(isDevelopedByIdg("Budi Santoso")).toBe(true);
    expect(isDevelopedByIdg("  Budi Santoso  ")).toBe(true);
    expect(isDevelopedByIdg(null)).toBe(false);
    expect(isDevelopedByIdg(undefined)).toBe(false);
    expect(isDevelopedByIdg("")).toBe(false);
    expect(isDevelopedByIdg("   ")).toBe(false);
    expect(isDevelopedByIdg("-")).toBe(false);
    expect(isDevelopedByIdg("—")).toBe(false);
    expect(isDevelopedByIdg("–")).toBe(false);
    expect(isDevelopedByIdg("N/A")).toBe(false);
    expect(isDevelopedByIdg("na")).toBe(false);
    expect(isDevelopedByIdg("None")).toBe(false);
    expect(isDevelopedByIdg("null")).toBe(false);
  });

  it("maps schedule slot colors with lifecycleStatus priority before robot operationalStatus", () => {
    // 1. DEVELOPMENT + PLANNED -> Biru
    expect(getScheduleSlotTone("DEVELOPMENT", "PLANNED").tone).toBe("blue");
    // 2. SIT_UAT + PLANNED (plus pre-live phases) -> Kuning/Amber
    expect(getScheduleSlotTone("SIT_UAT", "PLANNED").tone).toBe("amber");
    expect(getScheduleSlotTone("RCB", "PLANNED").tone).toBe("amber");
    expect(getScheduleSlotTone("DEPLOYMENT", "PLANNED").tone).toBe("amber");
    expect(getScheduleSlotTone("TMP", "PLANNED").tone).toBe("amber");
    expect(getScheduleSlotTone("PTR", "PLANNED").tone).toBe("amber");
    // 3. LIVE + ACTIVE -> Hijau
    expect(getScheduleSlotTone("LIVE", "ACTIVE").tone).toBe("emerald");
    // 4. NOT_STARTED + PLANNED -> Abu-abu
    expect(getScheduleSlotTone("NOT_STARTED", "PLANNED").tone).toBe("slate");
    expect(getScheduleSlotTone("NOT_STARTED", "ACTIVE").tone).toBe("slate");
    // 5. ON_HOLD + INACTIVE -> Merah lembut
    expect(getScheduleSlotTone("ON_HOLD", "INACTIVE").tone).toBe("rose");
    // Additional Priority 2 checks
    expect(getScheduleSlotTone("FS_MEETING", "ERROR").tone).toBe("rose");
    expect(getScheduleSlotTone("WAITING_CR", "MAINTENANCE").tone).toBe("amber");
  });
});
