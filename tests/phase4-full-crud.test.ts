import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  AuditAction,
  BotStatus,
  ChangeSource,
  Environment,
  LicenseType,
  LifecycleStatus,
  NodeStatus,
  PicRole,
  PicTeam,
  PrismaClient,
  ScheduleFreq,
  ServerRole,
} from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { __setPrismaClientForTests } from "@/lib/prisma";
import {
  createLicenseAction,
  createServerAction,
  createSftpEndpointAction,
  deleteLicenseAction,
  deleteServerAction,
  deleteSftpEndpointAction,
  updateLicenseAction,
  updateServerAction,
  updateSftpEndpointAction,
} from "@/server/actions/infra-actions";
import {
  createPicAction,
  deletePicAction,
  togglePicActiveAction,
  updatePicAction,
} from "@/server/actions/pic-actions";
import {
  createProjectAction,
  deleteProjectAction,
} from "@/server/actions/project-actions";
import {
  deleteRobotAction,
  upsertRobotAction,
} from "@/server/actions/robot-actions";
import { createTaskAction } from "@/server/actions/task-actions";
import { importWorkbookFromFile } from "@/server/excel/importer";
import { utcDate } from "@/server/excel/normalize/dates";
import {
  getActivePicId,
  LOCAL_ADMIN_ACTOR_ID,
} from "@/server/services/active-pic";

const EXCEL_PATH = path.resolve(process.cwd(), "excel/rpa-management.xlsx");

describe("Phase 4 — Full 6-Entity CRUD, Local Admin Audit & Capacity Guards", () => {
  let tmpDir: string;
  let prisma: PrismaClient;
  const refDate = utcDate(2026, 12, 6)!;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "rpa-phase4-crud-"));
    const dbUrl = `file:${path.join(tmpDir, "phase4.db")}`;
    execSync("npx prisma migrate deploy", {
      cwd: process.cwd(),
      env: { ...process.env, DATABASE_URL: dbUrl },
      stdio: "pipe",
    });
    prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    __setPrismaClientForTests(prisma);
    await importWorkbookFromFile(prisma, EXCEL_PATH, { referenceDate: refDate });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("removes the Acting-as switcher from TopNavbar and resolves a consistent Local Admin audit actor", async () => {
    const navbarSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/layout/top-navbar.tsx"),
      "utf8",
    );
    expect(navbarSrc).not.toContain("Acting as:");
    expect(navbarSrc).not.toContain("setActivePicAction");
    expect(navbarSrc).toContain("Local Admin");

    const actor = await getActivePicId();
    expect(actor).toBe(LOCAL_ADMIN_ACTOR_ID);
  });

  it("supports PIC Directory CRUD, soft-deactivation, conditional delete blockers, and Excel re-import preservation", async () => {
    // 1. Create PIC + duplicate email guard
    const created = await createPicAction({
      fullName: "Rizky Pratama",
      email: "Rizky.Pratama@bankbsi.co.id",
      role: PicRole.DEVELOPER,
      team: PicTeam.ASP,
      isActive: true,
    });
    expect(created.ok).toBe(true);
    const picId = created.data!.id;

    const dupEmail = await createPicAction({
      fullName: "Rizky Kedua",
      email: "rizky.pratama@bankbsi.co.id",
      role: PicRole.PMO,
      team: PicTeam.PMO,
    });
    expect(dupEmail.ok).toBe(false);
    expect(dupEmail.error).toContain("already used");

    // 2. Edit PIC & toggle isActive
    const updated = await updatePicAction({
      id: picId,
      fullName: "Rizky Pratama S.Kom",
      email: "rizky.pratama@bankbsi.co.id",
      role: PicRole.RPA_LEAD,
      team: PicTeam.IDG,
    });
    expect(updated.ok).toBe(true);

    const toggled = await togglePicActiveAction({ id: picId, isActive: false });
    expect(toggled.ok).toBe(true);
    const checkInactive = await prisma.pic.findUniqueOrThrow({ where: { id: picId } });
    expect(checkInactive.isActive).toBe(false);
    expect(checkInactive.role).toBe(PicRole.RPA_LEAD);

    // 3. Conditional delete on a seeded PIC with active tasks/projects MUST fail with blocker counts
    const busyPic = await prisma.pic.findFirstOrThrow({
      where: { tasks: { some: {} } },
    });
    const blockedDel = await deletePicAction(busyPic.id);
    expect(blockedDel.ok).toBe(false);
    expect(blockedDel.data?.blockers?.total).toBeGreaterThan(0);
    expect(blockedDel.data?.blockers?.tasks).toBeGreaterThan(0);

    // 4. Edit a seeded PIC and verify Excel re-import does NOT overwrite UI edits
    await updatePicAction({
      id: busyPic.id,
      fullName: `${busyPic.fullName} (Lead Edited)`,
      email: "edited.lead@bankbsi.co.id",
      role: PicRole.RPA_LEAD,
      team: busyPic.team,
    });
    await importWorkbookFromFile(prisma, EXCEL_PATH, { referenceDate: refDate });
    const afterReimport = await prisma.pic.findUniqueOrThrow({ where: { id: busyPic.id } });
    expect(afterReimport.fullName).toContain("(Lead Edited)");
    expect(afterReimport.email).toBe("edited.lead@bankbsi.co.id");
    expect(afterReimport.role).toBe(PicRole.RPA_LEAD);

    // 5. Permanent delete on unreferenced new PIC succeeds + writes SyncAuditLog
    const cleanDel = await deletePicAction(picId);
    expect(cleanDel.ok).toBe(true);
    expect(await prisma.pic.findUnique({ where: { id: picId } })).toBeNull();

    const picAudits = await prisma.syncAuditLog.findMany({
      where: { entityType: "Pic", entityId: picId },
    });
    expect(picAudits.length).toBeGreaterThanOrEqual(3); // CREATE, UPDATEs, DELETE
    expect(picAudits.every((a) => a.changedById === LOCAL_ADMIN_ACTOR_ID)).toBe(true);
    expect(picAudits.every((a) => a.source === ChangeSource.WEB)).toBe(true);
  });

  it("supports ServerNode CRUD, Environment Isolation guard, RAM capacity re-check, and conditional delete", async () => {
    const createdSrv = await createServerAction({
      ipAddress: "10.0.99.101",
      hostname: "RPA-PROD-TEST01",
      displayName: "Prod Test Runner 01",
      role: ServerRole.ROBOT_UNATTENDED,
      environment: Environment.PRODUCTION,
      site: "DC Sentul",
      osVersion: "Windows Server 2022",
      uipathVersion: "2024.10",
      cpuCores: 8,
      ramGb: 16,
      storageGb: 250,
      supportAppsRaw: "Chrome, SAP GUI, Excel",
      status: NodeStatus.ACTIVE,
    });
    expect(createdSrv.ok).toBe(true);
    const srvId = createdSrv.data!.id;

    // Duplicate IP guard
    const dupIp = await createServerAction({
      ipAddress: "10.0.99.101",
      hostname: "RPA-PROD-TEST02",
      displayName: "Duplicate IP Node",
      role: ServerRole.ROBOT_UNATTENDED,
      environment: Environment.PRODUCTION,
    });
    expect(dupIp.ok).toBe(false);

    // Update specs cleanly
    const updatedSrv = await updateServerAction({
      id: srvId,
      ipAddress: "10.0.99.101",
      hostname: "RPA-PROD-TEST01",
      displayName: "Prod Test Runner 01 (Upgraded)",
      role: ServerRole.ROBOT_UNATTENDED,
      environment: Environment.PRODUCTION,
      cpuCores: 16,
      ramGb: 32,
      storageGb: 500,
      status: NodeStatus.ACTIVE,
    });
    expect(updatedSrv.ok).toBe(true);

    // Environment Isolation Guard: server hosting a LIVE project's robot cannot be downgraded to DEVELOPMENT
    const prodServerWithLiveBot = await prisma.serverNode.findFirstOrThrow({
      where: {
        environment: Environment.PRODUCTION,
        robots: { some: { project: { lifecycleStatus: LifecycleStatus.LIVE } } },
      },
    });
    const illegalEnvChange = await updateServerAction({
      id: prodServerWithLiveBot.id,
      ipAddress: prodServerWithLiveBot.ipAddress,
      hostname: prodServerWithLiveBot.hostname,
      displayName: prodServerWithLiveBot.displayName,
      role: prodServerWithLiveBot.role,
      environment: Environment.DEVELOPMENT,
      status: prodServerWithLiveBot.status,
    });
    expect(illegalEnvChange.ok).toBe(false);
    expect(illegalEnvChange.error).toContain("LIVE");

    // Conditional delete: server with bound robots/licenses is blocked
    const blockedSrvDel = await deleteServerAction(prodServerWithLiveBot.id);
    expect(blockedSrvDel.ok).toBe(false);
    expect(blockedSrvDel.data?.blockers?.total).toBeGreaterThan(0);

    // Unreferenced server deletes cleanly
    const cleanSrvDel = await deleteServerAction(srvId);
    expect(cleanSrvDel.ok).toBe(true);
    expect(await prisma.serverNode.findUnique({ where: { id: srvId } })).toBeNull();
  });

  it("supports License CRUD, compliance evaluation, robot impact flagging, and safe unassign-before-delete", async () => {
    const activeServer = await prisma.serverNode.findFirstOrThrow({
      where: { status: NodeStatus.ACTIVE, environment: Environment.PRODUCTION },
    });
    const liveProj = await prisma.project.findFirstOrThrow({
      where: { lifecycleStatus: LifecycleStatus.LIVE },
    });

    const createdLic = await createLicenseAction({
      licenseCode: "LIC-TEST-UNATT-99",
      vendor: "UiPath",
      licenseType: LicenseType.UNATTENDED,
      account: "bot99@bankbsi.co.id",
      serverId: activeServer.id,
      expiryDate: "2028-12-31",
      notes: "Dedicated test license",
    });
    expect(createdLic.ok).toBe(true);
    expect(createdLic.data?.healthStatus).toBe("Healthy");
    const licId = createdLic.data!.id;

    // Bind a temporary robot to this license
    const tempBot = await upsertRobotAction({
      robotName: "Bot Uji Lisensi 99",
      projectId: liveProj.id,
      serverId: activeServer.id,
      licenseId: licId,
      scheduleFrequency: ScheduleFreq.ON_DEMAND,
      activeDays: ["MON"],
      runSlotMinutes: [],
      durationMinutes: 15,
      operationalStatus: BotStatus.PLANNED,
      allowCollisionOverride: true,
    });
    expect(tempBot.ok).toBe(true);
    const tempBotId = tempBot.data!.id;

    // Updating license to an expired date evaluates status as Expired and flags bound robot needsReview = true
    const expiredUpdate = await updateLicenseAction({
      id: licId,
      licenseCode: "LIC-TEST-UNATT-99",
      vendor: "UiPath",
      licenseType: LicenseType.UNATTENDED,
      account: "bot99@bankbsi.co.id",
      serverId: activeServer.id,
      expiryDate: "2024-01-01",
    });
    expect(expiredUpdate.ok).toBe(true);
    expect(expiredUpdate.data?.healthStatus).toBe("Expired");
    expect(expiredUpdate.data?.impactedRobotsCount).toBeGreaterThanOrEqual(1);

    const flaggedRobot = await prisma.robot.findUniqueOrThrow({ where: { id: tempBotId } });
    expect(flaggedRobot.needsReview).toBe(true);

    // Direct delete without unassign is blocked while robot is bound
    const blockedLicDel = await deleteLicenseAction({ id: licId, unassignFirst: false });
    expect(blockedLicDel.ok).toBe(false);
    expect(blockedLicDel.data?.attachedRobots?.some((r) => r.id === tempBotId)).toBe(true);

    // Safe unassignFirst = true detaches robot and deletes license
    const unassignDel = await deleteLicenseAction({ id: licId, unassignFirst: true });
    expect(unassignDel.ok).toBe(true);
    const detachedRobot = await prisma.robot.findUniqueOrThrow({ where: { id: tempBotId } });
    expect(detachedRobot.licenseId).toBeNull();

    await deleteRobotAction(tempBotId);
  });

  it("supports SftpEndpoint CRUD without storing any username or password fields", async () => {
    const createdEp = await createSftpEndpointAction({
      host: "10.0.88.77",
      port: 2222,
      type: "SFTP",
      description: "Partner Reconciliation Dropzone",
    });
    expect(createdEp.ok).toBe(true);
    const epId = createdEp.data!.id;

    const updatedEp = await updateSftpEndpointAction({
      id: epId,
      host: "10.0.88.77",
      port: 2222,
      type: "FTPS",
      description: "Updated FTPS Dropzone",
    });
    expect(updatedEp.ok).toBe(true);

    const persisted = await prisma.sftpEndpoint.findUniqueOrThrow({ where: { id: epId } });
    expect(persisted.type).toBe("FTPS");
    expect(Object.keys(persisted)).not.toContain("username");
    expect(Object.keys(persisted)).not.toContain("password");

    const delEp = await deleteSftpEndpointAction(epId);
    expect(delEp.ok).toBe(true);
    expect(await prisma.sftpEndpoint.findUnique({ where: { id: epId } })).toBeNull();
  });

  it("supports Robot & multi-slot RobotRunSlot CRUD with +5m collision guard, and Project cascade delete", async () => {
    // 1. Create dedicated active server + project + task
    const srvRes = await createServerAction({
      ipAddress: "10.0.99.200",
      hostname: "RPA-PROD-MATRIX99",
      displayName: "Dedicated Collision Test Server",
      role: ServerRole.ROBOT_UNATTENDED,
      environment: Environment.PRODUCTION,
      ramGb: 16,
      status: NodeStatus.ACTIVE,
    });
    expect(srvRes.ok).toBe(true);
    const serverId = srvRes.data!.id;

    const projRes = await createProjectAction({
      projectName: "Proyek Uji Cascade & Multi-Slot Bot",
      businessUnit: "DBO",
      lifecycleStatus: LifecycleStatus.LIVE,
    });
    expect(projRes.ok).toBe(true);
    const projectId = projRes.data!.id;

    const taskRes = await createTaskAction({
      projectId,
      taskTitle: "Task Uji Cascade Delete",
      progressPct: 50,
    });
    expect(taskRes.ok).toBe(true);

    // 2. Create Robot A with 2 slots: 09:00 (540m) & 15:00 (900m), duration 30m -> occupies 09:00..09:35
    const botARes = await upsertRobotAction({
      robotName: "Bot Alpha Multi-Slot",
      projectId,
      serverId,
      scheduleFrequency: ScheduleFreq.DAILY,
      activeDays: ["MON", "TUE", "WED", "THU", "FRI"],
      runSlotMinutes: [540, 900],
      durationMinutes: 30,
      operationalStatus: BotStatus.ACTIVE,
    });
    expect(botARes.ok).toBe(true);
    const botAId = botARes.data!.id;

    const slotsBefore = await prisma.robotRunSlot.findMany({
      where: { robotId: botAId },
      orderBy: { startMinute: "asc" },
    });
    expect(slotsBefore.map((s) => s.startMinute)).toEqual([540, 900]);

    // 3. Unified FIFO allows overlapping start time by shifting sequentially, and ONLY blocks Forced Collisions (> 1,440m / 24:00 WIB)
    const fifoShiftedBot = await upsertRobotAction({
      robotName: "Bot Beta FIFO Queued",
      projectId,
      serverId,
      scheduleFrequency: ScheduleFreq.DAILY,
      activeDays: ["MON"],
      runSlotMinutes: [550], // 09:10 overlaps Bot Alpha (09:00..09:30) -> queued via FIFO at 09:30..09:45
      durationMinutes: 15,
      operationalStatus: BotStatus.ACTIVE,
      allowCollisionOverride: false,
    });
    expect(fifoShiftedBot.ok).toBe(true);
    await deleteRobotAction(fifoShiftedBot.data!.id);

    const forcedCollisionBot = await upsertRobotAction({
      robotName: "Bot Gamma Forced Overflow",
      projectId,
      serverId,
      scheduleFrequency: ScheduleFreq.DAILY,
      activeDays: ["MON"],
      runSlotMinutes: [1425], // 23:45 + 30m = 24:15 (> 1,440m) -> FORCED COLLISION!
      durationMinutes: 30,
      operationalStatus: BotStatus.ACTIVE,
      allowCollisionOverride: false,
    });
    expect(forcedCollisionBot.ok).toBe(false);
    expect(forcedCollisionBot.error).toContain("Forced collision");

    // 4. Update Bot Alpha's multi-slot schedule to 3 slots: 08:00 (480), 13:00 (780), 19:30 (1170)
    const updatedBotA = await upsertRobotAction({
      id: botAId,
      robotName: "Bot Alpha Multi-Slot v2",
      projectId,
      serverId,
      scheduleFrequency: ScheduleFreq.DAILY,
      activeDays: ["MON", "WED", "FRI"],
      runSlotMinutes: [480, 780, 1170],
      durationMinutes: 25,
      operationalStatus: BotStatus.ACTIVE,
      notes: "Updated 3-slot schedule",
    });
    expect(updatedBotA.ok).toBe(true);

    const slotsAfter = await prisma.robotRunSlot.findMany({
      where: { robotId: botAId },
      orderBy: { startMinute: "asc" },
    });
    expect(slotsAfter.map((s) => s.startMinute)).toEqual([480, 780, 1170]);

    // 5. Cascade Delete Project -> removes project, 5 timelines, 1 task, 1 robot + its 3 RobotRunSlots, and logs audit
    const delProj = await deleteProjectAction(projectId);
    expect(delProj.ok).toBe(true);
    expect(delProj.data?.deletedCounts).toEqual({
      timelines: 5,
      tasks: 1,
      robots: 1,
      aliases: 0,
      references: 0,
      interconnections: 0,
    });

    expect(await prisma.project.findUnique({ where: { id: projectId } })).toBeNull();
    expect(await prisma.robot.findUnique({ where: { id: botAId } })).toBeNull();
    expect(await prisma.robotRunSlot.count({ where: { robotId: botAId } })).toBe(0);

    const projDelAudit = await prisma.syncAuditLog.findFirst({
      where: {
        entityType: "Project",
        entityId: projectId,
        action: AuditAction.DELETE,
      },
    });
    expect(projDelAudit).not.toBeNull();
    expect(projDelAudit?.changedById).toBe(LOCAL_ADMIN_ACTOR_ID);

    // Cleanup dedicated server
    const cleanupSrv = await deleteServerAction(serverId);
    expect(cleanupSrv.ok).toBe(true);
  });
});
