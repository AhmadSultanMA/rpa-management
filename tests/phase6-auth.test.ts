import {
  BotStatus,
  Environment,
  LifecycleStatus,
  NodeStatus,
  PicRole,
  PicTeam,
  PrismaClient,
  Priority,
  ScheduleFreq,
  ServerRole,
  TaskStatus,
  UserRole,
} from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  __setSessionUserForTests,
  hashPassword,
  SessionUser,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from "@/lib/auth";
import {
  ACCESS_DENIED_ADMIN_ONLY,
  ACCESS_DENIED_MANAGER_ONLY,
  ACCESS_DENIED_PROJECT_OWNER,
  canCreateOrDeleteProject,
  canEditProject,
  canManageInfraMaster,
  canMutateRobots,
  canReassignProjectPic,
  getAllowedNavHrefs,
  getDefaultHomeRoute,
  isRouteAllowedForRole,
} from "@/lib/rbac";
import {
  createServerAction,
  createSftpEndpointAction,
  deleteSftpEndpointAction,
} from "@/server/actions/infra-actions";
import { createPicAction } from "@/server/actions/pic-actions";
import {
  createProjectAction,
  createProjectInterconnectionAction,
  deleteProjectAction,
  updateProjectAction,
} from "@/server/actions/project-actions";
import {
  deleteRobotAction,
  upsertRobotAction,
} from "@/server/actions/robot-actions";
import { updatePhaseWeightsAction } from "@/server/actions/sync-actions";
import {
  createTaskAction,
  updateTaskAction,
} from "@/server/actions/task-actions";
import { getSyncAndSettingsData } from "@/server/services/queries";
import { setupPostgresTestDb } from "./helpers/postgres-test-db";

describe("Phase 6 — Auth Helpers (bcrypt & jose JWT session)", () => {
  it("hashes and verifies passwords correctly with bcryptjs", async () => {
    const hash = await hashPassword("BsiRpa@2026!");
    expect(hash).not.toBe("BsiRpa@2026!");
    expect(await verifyPassword("BsiRpa@2026!", hash)).toBe(true);
    expect(await verifyPassword("wrong-password", hash)).toBe(false);
  });

  it("signs and verifies JWT session tokens and rejects tampered tokens", async () => {
    const user: SessionUser = {
      id: "usr-faiq",
      username: "faiq",
      fullName: "Muhammad Faiq Ardyanto Putro",
      role: UserRole.ADMIN,
      picId: "pic-faiq",
    };

    const token = await signSessionToken(user);
    const decoded = await verifySessionToken(token);
    expect(decoded).toEqual(user);

    const tampered = `${token.slice(0, -4)}xxxx`;
    expect(await verifySessionToken(tampered)).toBeNull();
    expect(await verifySessionToken(null)).toBeNull();
  });
});

describe("Phase 6 Batch 2 — Role-Based Access Control (RBAC), PIC Ownership & SyncAuditLog Attribution", () => {
  it("enforces exact sidebar menus, default redirect targets, and route guards for ADMIN, OFFICER, and REVIEWER", () => {
    // 1. ADMIN: all 6 menus + full route access
    expect([...getAllowedNavHrefs(UserRole.ADMIN)]).toEqual([
      "/",
      "/projects",
      "/infrastructure",
      "/reports",
      "/sync",
      "/settings",
    ]);
    expect(getDefaultHomeRoute(UserRole.ADMIN)).toBe("/");
    for (const route of [
      "/",
      "/projects",
      "/projects/p1",
      "/infrastructure",
      "/reports",
      "/sync",
      "/settings",
      "/api/export/workbook",
    ]) {
      expect(isRouteAllowedForRole(UserRole.ADMIN, route)).toBe(true);
    }

    // 2. OFFICER: ONLY 2 menus (Manage Usecase /projects & Manage Robots /infrastructure), redirects others to /projects
    expect([...getAllowedNavHrefs(UserRole.OFFICER)]).toEqual([
      "/projects",
      "/infrastructure",
    ]);
    expect(getDefaultHomeRoute(UserRole.OFFICER)).toBe("/projects");
    expect(isRouteAllowedForRole(UserRole.OFFICER, "/projects")).toBe(true);
    expect(isRouteAllowedForRole(UserRole.OFFICER, "/projects/proj-1")).toBe(true);
    expect(isRouteAllowedForRole(UserRole.OFFICER, "/infrastructure")).toBe(true);
    expect(
      isRouteAllowedForRole(UserRole.OFFICER, "/reports/print/usecase-review"),
    ).toBe(true);
    expect(
      isRouteAllowedForRole(UserRole.OFFICER, "/api/export/usecase-review"),
    ).toBe(true);
    for (const blocked of [
      "/",
      "/reports",
      "/reports/print/fleet-utilization",
      "/api/export/workbook",
      "/sync",
      "/settings",
      "/tasks",
      "/timeline",
    ]) {
      expect(isRouteAllowedForRole(UserRole.OFFICER, blocked)).toBe(false);
    }

    // 3. REVIEWER: ONLY 4 menus (/, /projects, /infrastructure, /reports) + export routes, redirects /sync & /settings to /
    expect([...getAllowedNavHrefs(UserRole.REVIEWER)]).toEqual([
      "/",
      "/projects",
      "/infrastructure",
      "/reports",
    ]);
    expect(getDefaultHomeRoute(UserRole.REVIEWER)).toBe("/");
    for (const allowed of [
      "/",
      "/projects",
      "/projects/proj-1",
      "/infrastructure",
      "/reports",
      "/reports/print/usecase-review",
      "/reports/print/fleet-utilization",
      "/reports/print/fleet-schedule",
      "/api/export/workbook",
      "/api/export/usecase-review",
      "/api/export/fleet-schedule",
    ]) {
      expect(isRouteAllowedForRole(UserRole.REVIEWER, allowed)).toBe(true);
    }
    for (const blocked of ["/sync", "/settings", "/tasks", "/timeline", "/robots"]) {
      expect(isRouteAllowedForRole(UserRole.REVIEWER, blocked)).toBe(false);
    }

    // 4. UI predicates
    const admin: SessionUser = {
      id: "u-admin",
      username: "faiq",
      fullName: "Faiq",
      role: UserRole.ADMIN,
      picId: "pic-faiq",
    };
    const officer: SessionUser = {
      id: "u-andhini",
      username: "andhini",
      fullName: "Andhini",
      role: UserRole.OFFICER,
      picId: "pic-andhini",
    };
    const reviewer: SessionUser = {
      id: "u-hendra",
      username: "hendra",
      fullName: "Hendra",
      role: UserRole.REVIEWER,
      picId: null,
    };

    expect(canCreateOrDeleteProject(admin)).toBe(true);
    expect(canCreateOrDeleteProject(officer)).toBe(false);
    expect(canCreateOrDeleteProject(reviewer)).toBe(true);

    expect(canReassignProjectPic(admin)).toBe(true);
    expect(canReassignProjectPic(officer)).toBe(false);
    expect(canReassignProjectPic(reviewer)).toBe(true);

    expect(canEditProject(officer, "pic-andhini")).toBe(true);
    expect(canEditProject(officer, "pic-faisal")).toBe(false);
    expect(canEditProject(officer, null)).toBe(false);
    expect(canEditProject(reviewer, "pic-andhini")).toBe(true);
    expect(canEditProject(reviewer, null)).toBe(true);
    expect(canEditProject(admin, null)).toBe(true);

    expect(canMutateRobots(admin)).toBe(true);
    expect(canMutateRobots(officer)).toBe(true);
    expect(canMutateRobots(reviewer)).toBe(true);

    expect(canManageInfraMaster(admin)).toBe(true);
    expect(canManageInfraMaster(officer)).toBe(false);
    expect(canManageInfraMaster(reviewer)).toBe(true);
  });

  let cleanupDb: (() => Promise<void>) | undefined;
  let prisma: PrismaClient;

  let userFaiq: SessionUser;
  let userAndhini: SessionUser;
  let userFaisal: SessionUser;
  let userHendra: SessionUser;

  let projAndhiniId: string;
  let projFaisalId: string;
  let projUnassignedId: string;
  let prodServerId: string;

  beforeAll(async () => {
    const handle = await setupPostgresTestDb("phase6_rbac", {
      bindGlobalClient: true,
    });
    prisma = handle.prisma;
    cleanupDb = handle.cleanup;

    const pwHash = await hashPassword("BsiRpa@2026!");
    const picFaiq = await prisma.pic.create({
      data: {
        sourceKey: "pic:faiq",
        fullName: "Muhammad Faiq Ardyanto Putro",
        role: PicRole.RPA_LEAD,
        team: PicTeam.ASP,
      },
    });
    const picAndhini = await prisma.pic.create({
      data: {
        sourceKey: "pic:andhini",
        fullName: "Andhini Widyasari Putri",
        role: PicRole.DEVELOPER,
        team: PicTeam.ASP,
      },
    });
    const picFaisal = await prisma.pic.create({
      data: {
        sourceKey: "pic:faisal",
        fullName: "Faisal Abraham",
        role: PicRole.DEVELOPER,
        team: PicTeam.ASP,
      },
    });

    const dbFaiq = await prisma.user.create({
      data: {
        username: "faiq",
        fullName: picFaiq.fullName,
        passwordHash: pwHash,
        role: UserRole.ADMIN,
        picId: picFaiq.id,
      },
    });
    const dbAndhini = await prisma.user.create({
      data: {
        username: "andhini",
        fullName: picAndhini.fullName,
        passwordHash: pwHash,
        role: UserRole.OFFICER,
        picId: picAndhini.id,
      },
    });
    const dbFaisal = await prisma.user.create({
      data: {
        username: "faisal",
        fullName: picFaisal.fullName,
        passwordHash: pwHash,
        role: UserRole.OFFICER,
        picId: picFaisal.id,
      },
    });
    const dbHendra = await prisma.user.create({
      data: {
        username: "hendra",
        fullName: "Hendra",
        passwordHash: pwHash,
        role: UserRole.REVIEWER,
        picId: null,
      },
    });

    userFaiq = {
      id: dbFaiq.id,
      username: dbFaiq.username,
      fullName: dbFaiq.fullName,
      role: dbFaiq.role,
      picId: dbFaiq.picId,
    };
    userAndhini = {
      id: dbAndhini.id,
      username: dbAndhini.username,
      fullName: dbAndhini.fullName,
      role: dbAndhini.role,
      picId: dbAndhini.picId,
    };
    userFaisal = {
      id: dbFaisal.id,
      username: dbFaisal.username,
      fullName: dbFaisal.fullName,
      role: dbFaisal.role,
      picId: dbFaisal.picId,
    };
    userHendra = {
      id: dbHendra.id,
      username: dbHendra.username,
      fullName: dbHendra.fullName,
      role: dbHendra.role,
      picId: dbHendra.picId,
    };

    // Seed initial projects & server as ADMIN (Faiq)
    __setSessionUserForTests(userFaiq);
    const pAndhini = await createProjectAction({
      projectName: "Otomasi Rekonsiliasi Andhini",
      businessUnit: "DBO",
      lifecycleStatus: LifecycleStatus.DEVELOPMENT,
      priority: Priority.HIGH,
      leadPicId: picAndhini.id,
    });
    const pFaisal = await createProjectAction({
      projectName: "Otomasi Settlement Faisal",
      businessUnit: "CTG",
      lifecycleStatus: LifecycleStatus.DEVELOPMENT,
      priority: Priority.MEDIUM,
      leadPicId: picFaisal.id,
    });
    const pUnassigned = await createProjectAction({
      projectName: "Otomasi Unassigned Backlog",
      businessUnit: "FCG",
      lifecycleStatus: LifecycleStatus.NOT_STARTED,
      priority: Priority.LOW,
      leadPicId: null,
    });
    const srv = await createServerAction({
      ipAddress: "10.0.88.10",
      hostname: "RPABOT-RBAC01",
      displayName: "RPABOT-RBAC01",
      role: ServerRole.ROBOT_UNATTENDED,
      environment: Environment.PRODUCTION,
      status: NodeStatus.ACTIVE,
      ramGb: 16,
      cpuCores: 4,
    });

    expect(pAndhini.ok && pFaisal.ok && pUnassigned.ok && srv.ok).toBe(true);
    projAndhiniId = pAndhini.data!.id;
    projFaisalId = pFaisal.data!.id;
    projUnassignedId = pUnassigned.data!.id;
    prodServerId = srv.data!.id;
  });

  afterAll(async () => {
    __setSessionUserForTests(undefined);
    await cleanupDb?.();
  });

  it("allows REVIEWER (Hendra) full CRUD on Usecase/Tasks/Robots/Infra with SyncAuditLog attribution, while blocking ADMIN-only Settings & Sync actions", async () => {
    __setSessionUserForTests(userHendra);

    // 1. Full CRUD on Manage Usecase (unrestricted by leadPicId)
    const createProj = await createProjectAction({
      projectName: "Reviewer Created Usecase",
      businessUnit: "DBO",
      costEfficiencyBefore: "Manual 10 jam",
      costEfficiencyAfter: "Otomatis 15 menit",
    });
    expect(createProj.ok).toBe(true);
    const createdProjId = createProj.data!.id;

    // Can edit any existing project regardless of leadPicId
    const editOtherProj = await updateProjectAction({
      id: projAndhiniId,
      description: "Reviewed & updated by Hendra",
    });
    expect(editOtherProj.ok).toBe(true);

    const createTask = await createTaskAction({
      projectId: createdProjId,
      taskTitle: "Reviewer Task on Usecase",
    });
    expect(createTask.ok).toBe(true);

    const createConn = await createProjectInterconnectionAction({
      projectId: createdProjId,
      connectionName: "SFTP Reviewer",
      ipAddress: "10.0.88.55",
    });
    expect(createConn.ok).toBe(true);

    // 2. Full CRUD on Manage Robots & Infrastructure (Server, Robot, SFTP)
    const upsertBot = await upsertRobotAction({
      robotName: "Reviewer Scheduled Bot",
      projectId: createdProjId,
      serverId: prodServerId,
      scheduleFrequency: ScheduleFreq.DAILY,
      activeDays: ["MON"],
      runSlotMinutes: [540],
      durationMinutes: 20,
      operationalStatus: BotStatus.PLANNED,
    });
    expect(upsertBot.ok).toBe(true);

    const delBot = await deleteRobotAction(upsertBot.data!.id);
    expect(delBot.ok).toBe(true);

    const createSftp = await createSftpEndpointAction({
      host: "10.0.88.99",
      port: 22,
      type: "SFTP",
    });
    expect(createSftp.ok).toBe(true);

    const delSftp = await deleteSftpEndpointAction(createSftp.data!.id);
    expect(delSftp.ok).toBe(true);

    const delProj = await deleteProjectAction(createdProjId);
    expect(delProj.ok).toBe(true);

    // 3. Strictly blocked from ADMIN-only Sync & Settings mutations
    const createPic = await createPicAction({
      fullName: "Illegal Reviewer PIC",
      role: PicRole.VIEWER,
      team: PicTeam.OTHER,
    });
    expect(createPic.ok).toBe(false);
    expect(createPic.error).toBe(ACCESS_DENIED_ADMIN_ONLY);

    const saveWeights = await updatePhaseWeightsAction({
      DEVELOPMENT: 40,
      TMP: 10,
      SIT_UAT: 25,
      RCB: 10,
      GO_LIVE: 15,
    });
    expect(saveWeights.ok).toBe(false);
    expect(saveWeights.error).toBe(ACCESS_DENIED_ADMIN_ONLY);

    // 4. Verify SyncAuditLog recorded Hendra's user.id and resolves actorName
    const hendraAudits = await prisma.syncAuditLog.findMany({
      where: { changedById: userHendra.id },
    });
    expect(hendraAudits.length).toBeGreaterThanOrEqual(5);

    __setSessionUserForTests(userFaiq);
    const syncData = await getSyncAndSettingsData();
    expect(syncData.auditLogs.map((a) => a.actorName)).toContain(
      "Hendra (REVIEWER)",
    );
  });

  it("enforces OFFICER PIC ownership on Manage Usecase, permits Manage Robots scheduling, and records logged-in user in SyncAuditLog", async () => {
    __setSessionUserForTests(userAndhini);

    // 1. OFFICER allowed to edit her own assigned project + tasks + interconnections
    const ownEdit = await updateProjectAction({
      id: projAndhiniId,
      description: "Updated by Andhini (PIC Owner)",
      costEfficiencyAfter: "Efisiensi SLA meningkat 75%",
    });
    expect(ownEdit.ok).toBe(true);

    const ownTask = await createTaskAction({
      projectId: projAndhiniId,
      taskTitle: "Develop UiPath Dispatcher",
      status: TaskStatus.IN_PROGRESS,
      startDate: "2026-12-01",
      dueDate: "2026-12-08",
    });
    expect(ownTask.ok).toBe(true);

    const updOwnTask = await updateTaskAction({
      id: ownTask.data!.id,
      status: TaskStatus.DONE,
    });
    expect(updOwnTask.ok).toBe(true);

    const ownConn = await createProjectInterconnectionAction({
      projectId: projAndhiniId,
      connectionName: "SFTP Rekonsiliasi",
      ipAddress: "10.0.17.88",
    });
    expect(ownConn.ok).toBe(true);

    // 2. OFFICER forbidden from changing leadPicId even on her own project
    const hijackPic = await updateProjectAction({
      id: projAndhiniId,
      leadPicId: userFaisal.picId,
    });
    expect(hijackPic.ok).toBe(false);
    expect(hijackPic.error).toBe(ACCESS_DENIED_MANAGER_ONLY);

    // 3. OFFICER forbidden from editing another PIC's project (Faisal) or unassigned project
    const otherPicEdit = await updateProjectAction({
      id: projFaisalId,
      description: "Andhini trying to edit Faisal's project",
    });
    expect(otherPicEdit.ok).toBe(false);
    expect(otherPicEdit.error).toBe(ACCESS_DENIED_PROJECT_OWNER);

    const otherPicTask = await createTaskAction({
      projectId: projFaisalId,
      taskTitle: "Unauthorized task on Faisal project",
    });
    expect(otherPicTask.ok).toBe(false);
    expect(otherPicTask.error).toBe(ACCESS_DENIED_PROJECT_OWNER);

    const unassignedEdit = await updateProjectAction({
      id: projUnassignedId,
      description: "Andhini trying to edit unassigned project",
    });
    expect(unassignedEdit.ok).toBe(false);
    expect(unassignedEdit.error).toBe(ACCESS_DENIED_PROJECT_OWNER);

    // 4. OFFICER forbidden from creating/deleting projects or managing master servers/PICs
    const createProj = await createProjectAction({
      projectName: "Officer New Project Attempt",
    });
    expect(createProj.ok).toBe(false);
    expect(createProj.error).toBe(ACCESS_DENIED_MANAGER_ONLY);

    const delProj = await deleteProjectAction(projAndhiniId);
    expect(delProj.ok).toBe(false);
    expect(delProj.error).toBe(ACCESS_DENIED_MANAGER_ONLY);

    const createSrv = await createServerAction({
      ipAddress: "10.0.88.20",
      hostname: "RPABOT-ILLEGAL",
      displayName: "RPABOT-ILLEGAL",
      role: ServerRole.ROBOT_UNATTENDED,
      environment: Environment.PRODUCTION,
      status: NodeStatus.ACTIVE,
    });
    expect(createSrv.ok).toBe(false);
    expect(createSrv.error).toBe(ACCESS_DENIED_MANAGER_ONLY);

    // 5. OFFICER allowed to register & edit Robot schedules in Manage Robots
    const addBot = await upsertRobotAction({
      robotName: "Bot Rekonsiliasi Harian",
      projectId: projFaisalId, // Manage Robots allows OFFICER to manage any bot schedule
      serverId: prodServerId,
      scheduleFrequency: ScheduleFreq.DAILY,
      activeDays: ["MON", "TUE", "WED", "THU", "FRI"],
      runSlotMinutes: [480, 900],
      durationMinutes: 25,
      operationalStatus: BotStatus.PLANNED,
    });
    expect(addBot.ok).toBe(true);

    const editBot = await upsertRobotAction({
      id: addBot.data!.id,
      robotName: "Bot Rekonsiliasi Harian v2",
      projectId: projFaisalId,
      serverId: prodServerId,
      scheduleFrequency: ScheduleFreq.DAILY,
      activeDays: ["ALL"],
      runSlotMinutes: [510],
      durationMinutes: 30,
      operationalStatus: BotStatus.PLANNED,
    });
    expect(editBot.ok).toBe(true);

    // Destructive robot deletion remains ADMIN / REVIEWER only
    const delBotAsOfficer = await deleteRobotAction(addBot.data!.id);
    expect(delBotAsOfficer.ok).toBe(false);
    expect(delBotAsOfficer.error).toBe(ACCESS_DENIED_MANAGER_ONLY);

    // 6. Verify SyncAuditLog records Andhini's user.id (NOT static LOCAL_ADMIN_ACTOR_ID) & resolves full actorName
    const andhiniAudits = await prisma.syncAuditLog.findMany({
      where: { changedById: userAndhini.id },
    });
    expect(andhiniAudits.length).toBeGreaterThanOrEqual(5);

    __setSessionUserForTests(userFaiq);
    const delBotAsAdmin = await deleteRobotAction(addBot.data!.id);
    expect(delBotAsAdmin.ok).toBe(true);

    const syncData = await getSyncAndSettingsData();
    const actorNames = syncData.auditLogs.map((a) => a.actorName);
    expect(actorNames).toContain("Andhini Widyasari Putri (OFFICER)");
    expect(actorNames).toContain("Muhammad Faiq Ardyanto Putro (ADMIN)");
  });
});
