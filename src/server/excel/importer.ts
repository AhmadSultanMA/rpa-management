import {
  AuditAction,
  ChangeSource,
  ImportMode,
  LifecycleStatus,
  PhaseType,
  PicRole,
  PicTeam,
  Prisma,
  PrismaClient,
  Priority,
  TaskOrigin,
  TaskStatus,
} from "@prisma/client";
import {
  DEFAULT_CAPACITY_TIERS,
} from "../domain/capacity-guard/capacity";
import {
  detectScheduleCollisions,
  SchedulableRobot,
} from "../domain/capacity-guard/collision";
import { DayCode } from "./normalize/schedule";
import {
  computeRecommendedProjectStatus,
  computeWeightedProjectProgress,
  DEFAULT_PHASE_WEIGHTS,
  PhaseRollupInput,
  rollupTasksToSpan,
} from "../domain/sync-reconciler/rollup";
import { computeDiff, recordAuditLog } from "../services/audit";
import { parseLegacyInterconnections } from "./normalize/interconnections";
import { normKey } from "./normalize/text";
import { parseIpRpaSheet } from "./parsers/ip-rpa";
import { parseManageRobotSheet } from "./parsers/manage-robot";
import { parseManageRpaSheet } from "./parsers/manage-rpa";
import { parseOngoingTimelineSheet } from "./parsers/ongoing-timeline";
import { parseSftpListSheet } from "./parsers/sftp-list";
import { parseToDoListSheet } from "./parsers/todo-list";
import { PicResolver } from "./resolve/pic-resolver";
import { ProjectResolver } from "./resolve/project-resolver";
import {
  executeRoundTripImport,
  isRoundTripWorkbook,
} from "./roundtrip-importer";
import {
  LoadedWorkbook,
  loadWorkbookFromBuffer,
  loadWorkbookFromFile,
} from "./workbook-reader";

export interface EntityCountStats {
  created: number;
  updated: number;
  unchanged: number;
  conflicts: number;
}

export interface ImportStats {
  pics: EntityCountStats;
  servers: EntityCountStats;
  licenses: EntityCountStats;
  sftpEndpoints: EntityCountStats;
  projects: EntityCountStats;
  timelines: EntityCountStats;
  tasks: EntityCountStats;
  robots: EntityCountStats;
}

export interface ImportReport {
  fileName: string;
  fileSha256: string;
  sameHashAsPrevious: boolean;
  parsedCounts: {
    manageRpaProjects: number;
    unregisteredProjects: number;
    todoRawRows: number;
    todoExpandedItems: number;
    todoRebaselinedRows: number;
    timelineBars: number;
    timelineFallbackTasks: number;
    manageRobotServerBlocks: number;
    manageRobotJobs: number;
    ipRpaServers: number;
    ipRpaLicenses: number;
    sftpEndpoints: number;
  };
  collisions: {
    liveCount: number;
    whatIfCount: number;
    liveSummaries: string[];
  };
  timelineDrifts: string[];
  unresolvedFuzzyMatches: Array<{
    source: string;
    rawName: string;
    candidateName?: string;
    confidence: number;
  }>;
  newlyDiscoveredPics: string[];
  duplicateRobotProjects: string[];
  warnings: string[];
}

export interface ImportExecutionResult {
  batchId: string | null;
  dryRun: boolean;
  mode: ImportMode;
  stats: ImportStats;
  report: ImportReport;
}

function emptyCounter(): EntityCountStats {
  return { created: 0, updated: 0, unchanged: 0, conflicts: 0 };
}

export interface RunImportOptions {
  dryRun?: boolean;
  mode?: ImportMode;
  actorPicId?: string | null;
  referenceDate?: Date;
}

export async function importWorkbookFromFile(
  prisma: PrismaClient,
  filePath: string,
  options: RunImportOptions = {},
): Promise<ImportExecutionResult> {
  const wb = loadWorkbookFromFile(filePath);
  return executeWorkbookImport(prisma, wb, options);
}

export async function importWorkbookFromBuffer(
  prisma: PrismaClient,
  buffer: Buffer,
  fileName: string,
  options: RunImportOptions = {},
): Promise<ImportExecutionResult> {
  const wb = loadWorkbookFromBuffer(buffer, fileName);
  return executeWorkbookImport(prisma, wb, options);
}

export async function executeWorkbookImport(
  prisma: PrismaClient,
  wb: LoadedWorkbook,
  options: RunImportOptions = {},
): Promise<ImportExecutionResult> {
  if (options.mode === ImportMode.ROUNDTRIP || isRoundTripWorkbook(wb)) {
    return executeRoundTripImport(prisma, wb, options);
  }
  const dryRun = options.dryRun ?? false;
  const now = options.referenceDate ?? new Date();

  // ── 1. Parse all 5 core sheets + SFTP endpoint metadata ──
  const ipRes = parseIpRpaSheet(wb.requireSheet("IP RPA"));
  const sftpEndpoints = parseSftpListSheet(wb.getSheet("SFTP List"));
  const rpaRes = parseManageRpaSheet(wb.requireSheet("Manage RPA"), now);
  const todoRes = parseToDoListSheet(wb.requireSheet("To Do List RPA"));
  const timelineRes = parseOngoingTimelineSheet(wb.requireSheet("Ongoing Timeline"), 2026);
  const robotRes = parseManageRobotSheet(wb.requireSheet("Manage Robot"));

  // ── 2. Entity Resolution (PICs & Projects — seeded from config JSON + DB custom aliases) ──
  const [dbPicsWithAliases, dbProjectsWithAliases] = await Promise.all([
    prisma.pic.findMany({ include: { aliases: true } }),
    prisma.project.findMany({
      where: { aliases: { some: {} } },
      select: { projectName: true, aliases: true },
    }),
  ]);
  const picResolver = new PicResolver(
    dbPicsWithAliases.map((p) => ({
      sourceKey: p.sourceKey,
      fullName: p.fullName,
      email: p.email,
      role: p.role,
      team: p.team,
      aliases: p.aliases.map((a) => a.alias),
    })),
  );
  const projectResolver = new ProjectResolver(
    dbProjectsWithAliases.map((p) => ({
      canonicalProjectName: p.projectName,
      aliases: p.aliases.map((a) => a.alias),
    })),
  );

  // Register PICs across all sheets so every canonical PIC exists before FK writes
  for (const srv of ipRes.servers) {
    if (srv.assignedPersonRaw) {
      picResolver.resolve(srv.assignedPersonRaw, {
        role: PicRole.DEVELOPER,
        team: srv.teamGroup?.toUpperCase() === "ASP" ? PicTeam.ASP : PicTeam.IDG,
      });
    }
  }
  for (const p of rpaRes.projects) {
    if (p.picAspRaw) picResolver.resolve(p.picAspRaw, { role: PicRole.DEVELOPER, team: PicTeam.ASP });
    if (p.picIdgRaw) picResolver.resolve(p.picIdgRaw, { role: PicRole.DEVELOPER, team: PicTeam.IDG });
    if (p.picPmoRaw) picResolver.resolve(p.picPmoRaw, { role: PicRole.PMO, team: PicTeam.PMO });
    if (p.picPmRaw) picResolver.resolve(p.picPmRaw, { role: PicRole.PROJECT_MANAGER, team: PicTeam.IDG });
  }
  for (const t of todoRes.items) {
    if (t.effectivePicRaw) {
      picResolver.resolve(t.effectivePicRaw, {
        role: PicRole.DEVELOPER,
        team: t.effectivePicTeamHint === "IDG" ? PicTeam.IDG : PicTeam.ASP,
      });
    }
    if (t.baselinePicRaw) {
      picResolver.resolve(t.baselinePicRaw, { role: PicRole.DEVELOPER, team: PicTeam.ASP });
    }
  }
  for (const b of timelineRes.bars) {
    picResolver.resolve(b.picRaw, { role: PicRole.DEVELOPER, team: PicTeam.ASP });
  }
  for (const j of robotRes.jobs) {
    if (j.picDevRaw) picResolver.resolve(j.picDevRaw, { role: PicRole.DEVELOPER });
  }

  // Register all 61 master projects from Manage RPA
  for (const p of rpaRes.projects) {
    projectResolver.register({
      sourceKey: p.sourceKey,
      projectName: p.projectName,
      projectRefCode: p.projectRefCode,
    });
  }

  const unresolvedFuzzyMatches: ImportReport["unresolvedFuzzyMatches"] = [];
  const unregisteredProjects = new Map<
    string,
    {
      sourceKey: string;
      projectName: string;
      businessUnit: string | null;
      lifecycleStatus: LifecycleStatus;
      priority: Priority;
      leadPicSourceKey: string | null;
      projectRefCode: string | null;
      sourceRowRef: string;
    }
  >();

  const ensureProjectForItem = (params: {
    rawName: string;
    refCode?: string | null;
    businessUnit?: string | null;
    stage?: LifecycleStatus | null;
    priority?: Priority;
    picSourceKey?: string | null;
    sourceRowRef: string;
    originLabel: string;
  }): string => {
    const res = projectResolver.resolve(params.rawName, params.refCode);
    if (res.target) return res.target.sourceKey;

    if (res.method === "FUZZY_REVIEW") {
      unresolvedFuzzyMatches.push({
        source: params.originLabel,
        rawName: params.rawName,
        candidateName: res.candidateName,
        confidence: res.confidence,
      });
    }

    const canonTitle = projectResolver.canonicalTitleFor(params.rawName);
    const key = normKey(canonTitle);
    if (!unregisteredProjects.has(key)) {
      const entry = {
        sourceKey: key,
        projectName: canonTitle,
        businessUnit: params.businessUnit ?? null,
        lifecycleStatus: params.stage ?? LifecycleStatus.NOT_STARTED,
        priority: params.priority ?? Priority.MEDIUM,
        leadPicSourceKey: params.picSourceKey ?? null,
        projectRefCode: params.refCode ?? null,
        sourceRowRef: params.sourceRowRef,
      };
      unregisteredProjects.set(key, entry);
      projectResolver.register({
        sourceKey: key,
        projectName: canonTitle,
        projectRefCode: params.refCode ?? null,
      });
    }
    return key;
  };

  // Prepare To-Do tasks and map which projectKeys already have To-Do coverage
  interface PreparedTask {
    sourceKey: string;
    projectSourceKey: string;
    picSourceKey: string | null;
    baselinePicSourceKey: string | null;
    taskTitle: string;
    priority: Priority;
    complexity: string | null;
    stage: LifecycleStatus | null;
    status: TaskStatus;
    startDate: Date | null;
    dueDate: Date | null;
    manDays: number | null;
    baselineStart: Date | null;
    baselineEnd: Date | null;
    isRebaselined: boolean;
    progressPct: number;
    lastActivity: string | null;
    lastActivityDate: Date | null;
    businessGroup: string | null;
    productOwner: string | null;
    crNumber: string | null;
    projectRefCode: string | null;
    checklist: Record<string, boolean> | null;
    origin: TaskOrigin;
    sourceRowRef: string;
  }

  const preparedTasks: PreparedTask[] = [];
  const todoTasksByProject = new Map<string, PreparedTask[]>();

  for (const item of todoRes.items) {
    const picSpec = item.effectivePicRaw ? picResolver.resolve(item.effectivePicRaw) : null;
    const basePicSpec = item.baselinePicRaw ? picResolver.resolve(item.baselinePicRaw) : null;
    const projectSourceKey = ensureProjectForItem({
      rawName: item.taskTitle,
      refCode: item.projectRefCode,
      businessUnit: item.businessGroup,
      stage: item.stage,
      priority: item.priority,
      picSourceKey: picSpec?.sourceKey ?? null,
      sourceRowRef: item.sourceRowRef,
      originLabel: `To Do List RPA (${item.sourceRowRef})`,
    });

    const sourceKey = `${projectSourceKey}|${picSpec?.sourceKey ?? "unassigned"}|${normKey(item.taskTitle)}`;
    const task: PreparedTask = {
      sourceKey,
      projectSourceKey,
      picSourceKey: picSpec?.sourceKey ?? null,
      baselinePicSourceKey: basePicSpec?.sourceKey ?? null,
      taskTitle: item.taskTitle,
      priority: item.priority,
      complexity: item.complexity,
      stage: item.stage,
      status: item.status,
      startDate: item.startDate,
      dueDate: item.dueDate,
      manDays: item.manDays,
      baselineStart: item.baselineStart,
      baselineEnd: item.baselineEnd,
      isRebaselined: item.isRebaselined,
      progressPct: item.progressPct,
      lastActivity: item.lastActivity,
      lastActivityDate: item.lastActivityDate,
      businessGroup: item.businessGroup,
      productOwner: item.productOwnerRaw,
      crNumber: item.crNumber,
      projectRefCode: item.projectRefCode,
      checklist: item.checklist,
      origin: TaskOrigin.TODO_SHEET,
      sourceRowRef: item.sourceRowRef,
    };
    preparedTasks.push(task);
    const list = todoTasksByProject.get(projectSourceKey) ?? [];
    list.push(task);
    todoTasksByProject.set(projectSourceKey, list);
  }

  // Fallback parsing for Ongoing Timeline bars (Skill rpa-excel-extract §2.C)
  let timelineFallbackCount = 0;
  const timelineDrifts: string[] = [];

  for (const bar of timelineRes.bars) {
    const picSpec = picResolver.resolve(bar.picRaw, {
      role: PicRole.DEVELOPER,
      team: PicTeam.ASP,
    });
    const res = projectResolver.resolve(bar.barLabel);

    if (res.target && todoTasksByProject.has(res.target.sourceKey)) {
      const linked = todoTasksByProject.get(res.target.sourceKey)!;
      const samePic = linked.find((t) => t.picSourceKey === picSpec?.sourceKey);
      if (!samePic && linked.some((t) => t.isRebaselined)) {
        timelineDrifts.push(
          `${bar.sourceCellRef}: "${bar.barLabel}" still under ${bar.picRaw} (${bar.startDate.toISOString().slice(0, 10)}..${bar.endDate.toISOString().slice(0, 10)}) in Ongoing Timeline, but re-baselined in To Do List RPA`,
        );
      } else if (
        samePic &&
        samePic.startDate &&
        samePic.dueDate &&
        (samePic.startDate.getTime() !== bar.startDate.getTime() ||
          samePic.dueDate.getTime() !== bar.endDate.getTime())
      ) {
        timelineDrifts.push(
          `${bar.sourceCellRef}: Date drift on "${bar.barLabel}" (${bar.picRaw}): Timeline ${bar.startDate.toISOString().slice(0, 10)}..${bar.endDate.toISOString().slice(0, 10)} vs To-Do ${samePic.startDate.toISOString().slice(0, 10)}..${samePic.dueDate.toISOString().slice(0, 10)}`,
        );
      }
      continue;
    }

    // Genuinely missing in To Do List RPA -> create fallback task so no schedule block is lost!
    const projectSourceKey = ensureProjectForItem({
      rawName: bar.barLabel,
      stage: LifecycleStatus.DEVELOPMENT,
      priority: Priority.MEDIUM,
      picSourceKey: picSpec?.sourceKey ?? null,
      sourceRowRef: bar.sourceCellRef,
      originLabel: `Ongoing Timeline (${bar.sourceCellRef})`,
    });

    const sourceKey = `${projectSourceKey}|${picSpec?.sourceKey ?? "unassigned"}|${normKey(bar.barLabel)}`;
    const fallbackTask: PreparedTask = {
      sourceKey,
      projectSourceKey,
      picSourceKey: picSpec?.sourceKey ?? null,
      baselinePicSourceKey: null,
      taskTitle: bar.barLabel,
      priority: Priority.MEDIUM,
      complexity: null,
      stage: LifecycleStatus.DEVELOPMENT,
      status: TaskStatus.TODO,
      startDate: bar.startDate,
      dueDate: bar.endDate,
      manDays: null,
      baselineStart: null,
      baselineEnd: null,
      isRebaselined: false,
      progressPct: 0,
      lastActivity: "Recovered via Ongoing Timeline fallback import",
      lastActivityDate: null,
      businessGroup: null,
      productOwner: null,
      crNumber: null,
      projectRefCode: null,
      checklist: null,
      origin: TaskOrigin.TIMELINE_FALLBACK,
      sourceRowRef: bar.sourceCellRef,
    };
    preparedTasks.push(fallbackTask);
    const list = todoTasksByProject.get(projectSourceKey) ?? [];
    list.push(fallbackTask);
    todoTasksByProject.set(projectSourceKey, list);
    timelineFallbackCount++;
  }

  // Prepare Robot jobs & detect duplicate project mappings + collisions
  const robotProjectTracker = new Map<string, string[]>();
  const schedulableForPreview: SchedulableRobot[] = [];
  const preparedRobots = robotRes.jobs.map((job, idx) => {
    const projectSourceKey = ensureProjectForItem({
      rawName: job.projectNameRaw,
      stage: job.projectStatus,
      priority: job.priority,
      sourceRowRef: job.sourceRowRef,
      originLabel: `Manage Robot (${job.sourceRowRef})`,
    });
    const serverIdent = (job.serverIp ?? job.serverHostname ?? `block-${idx}`).toLowerCase();
    const sourceKey = `${serverIdent}|${projectSourceKey}`;

    const serversForProj = robotProjectTracker.get(projectSourceKey) ?? [];
    serversForProj.push(job.serverIp ?? job.serverHostname ?? "unknown");
    robotProjectTracker.set(projectSourceKey, serversForProj);

    schedulableForPreview.push({
      id: sourceKey,
      robotName: job.projectNameRaw,
      serverId: null,
      serverIp: job.serverIp,
      serverHostname: job.serverHostname,
      operationalStatus: job.operationalStatus,
      scheduleFrequency: job.schedule.frequency,
      activeDays: job.schedule.activeDays as DayCode[],
      monthDays: job.schedule.monthDays,
      intervalMinutes: job.schedule.intervalMinutes,
      windowStartMin: job.schedule.windowStartMin,
      windowEndMin: job.schedule.windowEndMin,
      durationMinutes: job.durationMinutes,
      runSlots: job.schedule.runSlots,
    });

    return {
      sourceKey,
      projectSourceKey,
      job,
    };
  });

  const duplicateRobotProjects: string[] = [];
  for (const [projKey, ips] of robotProjectTracker) {
    if (ips.length > 1) {
      duplicateRobotProjects.push(`${projKey} -> [${ips.join(", ")}]`);
    }
  }

  const liveCollisions = detectScheduleCollisions(schedulableForPreview, "LIVE");
  const whatIfCollisions = detectScheduleCollisions(schedulableForPreview, "WHAT_IF");

  // ── 3. Compare against existing DB state (supports both dry-run & live transactional write) ──
  const lastBatch = await prisma.importBatch.findFirst({
    where: { dryRun: false },
    orderBy: { createdAt: "desc" },
  });
  const existingProjectCount = await prisma.project.count();
  const mode: ImportMode =
    options.mode ?? (existingProjectCount === 0 ? ImportMode.INITIAL : ImportMode.REIMPORT);
  const sameHashAsPrevious = lastBatch?.fileSha256 === wb.fileSha256;

  const stats: ImportStats = {
    pics: emptyCounter(),
    servers: emptyCounter(),
    licenses: emptyCounter(),
    sftpEndpoints: emptyCounter(),
    projects: emptyCounter(),
    timelines: emptyCounter(),
    tasks: emptyCounter(),
    robots: emptyCounter(),
  };

  const report: ImportReport = {
    fileName: wb.fileName,
    fileSha256: wb.fileSha256,
    sameHashAsPrevious,
    parsedCounts: {
      manageRpaProjects: rpaRes.projects.length,
      unregisteredProjects: unregisteredProjects.size,
      todoRawRows: todoRes.rawRowCount,
      todoExpandedItems: todoRes.items.length,
      todoRebaselinedRows: todoRes.rebaselinedRowCount,
      timelineBars: timelineRes.bars.length,
      timelineFallbackTasks: timelineFallbackCount,
      manageRobotServerBlocks: robotRes.serverBlockCount,
      manageRobotJobs: robotRes.jobs.length,
      ipRpaServers: ipRes.servers.length,
      ipRpaLicenses: ipRes.licenses.length,
      sftpEndpoints: sftpEndpoints.length,
    },
    collisions: {
      liveCount: liveCollisions.length,
      whatIfCount: whatIfCollisions.length,
      liveSummaries: liveCollisions.map((c) => c.summary),
    },
    timelineDrifts,
    unresolvedFuzzyMatches,
    newlyDiscoveredPics: picResolver.newlyDiscovered,
    duplicateRobotProjects,
    warnings: [
      ...ipRes.warnings,
      ...rpaRes.warnings,
      ...todoRes.warnings,
      ...timelineRes.warnings,
      ...robotRes.warnings,
    ],
  };

  if (dryRun) {
    // Compute exact dry-run create/update/unchanged/conflict preview without writing
    const [exPics, exServers, exLics, exSftp, exProjects, exTimelines, exTasks, exRobots] =
      await Promise.all([
        prisma.pic.findMany(),
        prisma.serverNode.findMany(),
        prisma.license.findMany(),
        prisma.sftpEndpoint.findMany(),
        prisma.project.findMany(),
        prisma.projectTimeline.findMany({ include: { project: { select: { sourceKey: true } } } }),
        prisma.toDoTask.findMany(),
        prisma.robot.findMany(),
      ]);

    const picMap = new Map(exPics.map((x) => [x.sourceKey, x]));
    for (const spec of picResolver.allSpecs()) {
      const ex = picMap.get(spec.sourceKey);
      if (!ex) stats.pics.created++;
      else stats.pics.unchanged++;
    }

    const srvMap = new Map(exServers.map((x) => [x.sourceKey, x]));
    for (const s of ipRes.servers) {
      if (!srvMap.has(s.sourceKey)) stats.servers.created++;
      else stats.servers.unchanged++;
    }

    const licMap = new Map(exLics.map((x) => [x.licenseCode, x]));
    for (const l of ipRes.licenses) {
      if (!licMap.has(l.licenseCode)) stats.licenses.created++;
      else stats.licenses.unchanged++;
    }

    const sftpMap = new Map(exSftp.map((x) => [x.sourceKey, x]));
    for (const e of sftpEndpoints) {
      if (!sftpMap.has(e.sourceKey)) stats.sftpEndpoints.created++;
      else stats.sftpEndpoints.unchanged++;
    }

    const projMap = new Map(exProjects.map((x) => [x.sourceKey, x]));
    const allProjKeys = [
      ...rpaRes.projects.map((p) => p.sourceKey),
      ...Array.from(unregisteredProjects.keys()),
    ];
    for (const k of allProjKeys) {
      const ex = projMap.get(k);
      if (!ex) stats.projects.created++;
      else if (ex.manualWebOverride) stats.projects.conflicts++;
      else stats.projects.unchanged++;
    }

    const tlSet = new Set(exTimelines.map((t) => `${t.project.sourceKey}:${t.phase}`));
    for (const p of rpaRes.projects) {
      for (const ph of p.phases) {
        if (!tlSet.has(`${p.sourceKey}:${ph.phase}`)) stats.timelines.created++;
        else stats.timelines.unchanged++;
      }
    }
    for (const [upKey] of unregisteredProjects) {
      for (const ph of [PhaseType.DEVELOPMENT, PhaseType.SIT_UAT, PhaseType.GO_LIVE]) {
        if (!tlSet.has(`${upKey}:${ph}`)) stats.timelines.created++;
        else stats.timelines.unchanged++;
      }
    }

    const taskMap = new Map(exTasks.map((x) => [x.sourceKey, x]));
    for (const t of preparedTasks) {
      const ex = taskMap.get(t.sourceKey);
      if (!ex) stats.tasks.created++;
      else if (ex.manualWebOverride) stats.tasks.conflicts++;
      else stats.tasks.unchanged++;
    }

    const robMap = new Map(exRobots.map((x) => [x.sourceKey, x]));
    for (const r of preparedRobots) {
      if (!robMap.has(r.sourceKey)) stats.robots.created++;
      else stats.robots.unchanged++;
    }

    return {
      batchId: null,
      dryRun: true,
      mode,
      stats,
      report,
    };
  }

  // ── 4. Transactional Upsert following Referential Integrity Guard ──
  // Order: pics -> servers -> licenses -> sftpEndpoints -> projects -> timelines -> tasks -> robots
  const batchId = await prisma.$transaction(
    async (tx) => {
      const batch = await tx.importBatch.create({
        data: {
          fileName: wb.fileName,
          fileSha256: wb.fileSha256,
          excelModifiedAt: wb.modifiedAt,
          mode,
          dryRun: false,
          stats: {} as Prisma.InputJsonValue,
          report: {} as Prisma.InputJsonValue,
          actorPicId: options.actorPicId ?? null,
        },
      });

      // Fetch entities manually managed via Web UI so legacy Excel re-import never overwrites them silently
      const webManagedLogs = await tx.syncAuditLog.findMany({
        where: {
          source: ChangeSource.WEB,
          entityType: { in: ["Pic", "ServerNode", "License", "SftpEndpoint", "Robot"] },
        },
        select: { entityType: true, entityId: true },
      });
      const webManagedSet = new Set(
        webManagedLogs.map((l) => `${l.entityType}:${l.entityId}`),
      );

      // 4.1 PICs + PicAlias (preserve all UI-managed PIC fields & active state on re-import)
      const picIdByKey = new Map<string, string>();
      for (const spec of picResolver.allSpecs()) {
        const existing = await tx.pic.findUnique({ where: { sourceKey: spec.sourceKey } });
        let picId: string;
        if (!existing) {
          const created = await tx.pic.create({
            data: {
              sourceKey: spec.sourceKey,
              fullName: spec.fullName,
              email: spec.email,
              role: spec.role,
              team: spec.team,
            },
          });
          picId = created.id;
          stats.pics.created++;
        } else {
          picId = existing.id;
          stats.pics.unchanged++;
        }
        picIdByKey.set(spec.sourceKey, picId);

        for (const alias of spec.aliases) {
          if (!alias) continue;
          await tx.picAlias.upsert({
            where: { alias },
            create: { alias, picId },
            update: {},
          });
        }
      }

      // 4.2 ServerNodes
      const serverIdByHostKey = new Map<string, string>();
      const serverIdByIp = new Map<string, string>();
      for (const s of ipRes.servers) {
        const infraPicSpec = s.assignedPersonRaw ? picResolver.resolve(s.assignedPersonRaw) : null;
        const infraPicId = infraPicSpec ? (picIdByKey.get(infraPicSpec.sourceKey) ?? null) : null;

        const payload = {
          ipAddress: s.ipAddress,
          hostname: s.hostname,
          displayName: s.displayName,
          role: s.role,
          environment: s.environment,
          site: s.site,
          location: s.location,
          osVersion: s.osVersion,
          uipathVersion: s.uipathVersion,
          cpuCores: s.cpuCores,
          ramGb: s.ramGb,
          storageGb: s.storageGb,
          diskRaw: s.diskRaw,
          supportApps: s.supportApps
            ? (s.supportApps as Prisma.InputJsonValue)
            : Prisma.JsonNull,
          levelUser: s.levelUser,
          macAddress: s.macAddress,
          status: s.status,
          notes: s.notes,
          infraPicId,
          sourceRowRef: s.sourceRowRef,
        };

        const existing = await tx.serverNode.findUnique({ where: { sourceKey: s.sourceKey } });
        let serverId: string;
        if (!existing) {
          const created = await tx.serverNode.create({
            data: { sourceKey: s.sourceKey, ...payload },
          });
          serverId = created.id;
          stats.servers.created++;
        } else {
          serverId = existing.id;
          if (webManagedSet.has(`ServerNode:${existing.id}`)) {
            stats.servers.unchanged++;
          } else {
            const diff = computeDiff(
              {
                ipAddress: existing.ipAddress,
                hostname: existing.hostname,
                displayName: existing.displayName,
                role: existing.role,
                environment: existing.environment,
                osVersion: existing.osVersion,
                uipathVersion: existing.uipathVersion,
                cpuCores: existing.cpuCores,
                ramGb: existing.ramGb,
                storageGb: existing.storageGb,
                status: existing.status,
              },
              {
                ipAddress: payload.ipAddress,
                hostname: payload.hostname,
                displayName: payload.displayName,
                role: payload.role,
                environment: payload.environment,
                osVersion: payload.osVersion,
                uipathVersion: payload.uipathVersion,
                cpuCores: payload.cpuCores,
                ramGb: payload.ramGb,
                storageGb: payload.storageGb,
                status: payload.status,
              },
            );
            if (diff) {
              await tx.serverNode.update({ where: { id: existing.id }, data: payload });
              stats.servers.updated++;
            } else {
              stats.servers.unchanged++;
            }
          }
        }
        serverIdByHostKey.set(s.sourceKey, serverId);
        // Prefer robot server when duplicate IPs exist across Studio PCs
        if (!serverIdByIp.has(s.ipAddress) || s.role.startsWith("ROBOT_")) {
          serverIdByIp.set(s.ipAddress, serverId);
        }
      }

      // 4.3 Licenses (preserve UI-edited expiryDate on UiPath licenses when Excel has null!)
      const uipathLicenseByServerId = new Map<string, string>();
      for (const l of ipRes.licenses) {
        const hostKey = l.targetHostname?.toLowerCase() ?? "";
        const serverId =
          (hostKey ? serverIdByHostKey.get(hostKey) : undefined) ??
          (l.targetIp ? serverIdByIp.get(l.targetIp) : undefined) ??
          null;

        const existing = await tx.license.findUnique({ where: { licenseCode: l.licenseCode } });
        let licenseId: string;
        if (!existing) {
          const created = await tx.license.create({
            data: {
              licenseCode: l.licenseCode,
              vendor: l.vendor,
              licenseType: l.licenseType,
              account: l.account,
              startDate: l.startDate,
              expiryDate: l.expiryDate,
              serverId,
              targetHost: l.targetHostname,
              targetIp: l.targetIp,
              notes: l.notes,
            },
          });
          licenseId = created.id;
          stats.licenses.created++;
        } else {
          licenseId = existing.id;
          if (webManagedSet.has(`License:${existing.id}`)) {
            stats.licenses.unchanged++;
          } else {
            // Do NOT wipe out a user-populated UiPath expiryDate with null on re-import
            const effectiveExpiry = l.expiryDate ?? existing.expiryDate;
            const diff = computeDiff(
              {
                account: existing.account,
                startDate: existing.startDate,
                expiryDate: existing.expiryDate,
                serverId: existing.serverId,
              },
              {
                account: l.account,
                startDate: l.startDate,
                expiryDate: effectiveExpiry,
                serverId,
              },
            );
            if (diff) {
              await tx.license.update({
                where: { id: existing.id },
                data: {
                  account: l.account,
                  startDate: l.startDate,
                  expiryDate: effectiveExpiry,
                  serverId,
                  notes: l.notes,
                },
              });
              stats.licenses.updated++;
            } else {
              stats.licenses.unchanged++;
            }
          }
        }
        if (serverId && l.vendor === "UiPath") {
          uipathLicenseByServerId.set(serverId, licenseId);
        }
      }

      // 4.4 SFTP Endpoints (host/port/type/description ONLY — no credentials)
      for (const ep of sftpEndpoints) {
        const existing = await tx.sftpEndpoint.findUnique({ where: { sourceKey: ep.sourceKey } });
        if (!existing) {
          await tx.sftpEndpoint.create({
            data: {
              sourceKey: ep.sourceKey,
              host: ep.host,
              port: ep.port,
              type: ep.type,
              description: ep.description,
            },
          });
          stats.sftpEndpoints.created++;
        } else if (
          !webManagedSet.has(`SftpEndpoint:${existing.id}`) &&
          (existing.type !== ep.type || existing.description !== ep.description)
        ) {
          await tx.sftpEndpoint.update({
            where: { id: existing.id },
            data: { type: ep.type, description: ep.description },
          });
          stats.sftpEndpoints.updated++;
        } else {
          stats.sftpEndpoints.unchanged++;
        }
      }

      // 4.5 Projects + ProjectAlias + 4.6 ProjectTimelines
      const projectIdByKey = new Map<string, string>();
      const timelineIdByProjPhase = new Map<string, string>();

      // Determine next PRJ-xxx sequence number safely
      const existingCodes = await tx.project.findMany({ select: { projectCode: true } });
      let maxSeq = 0;
      for (const { projectCode } of existingCodes) {
        const m = projectCode.match(/^PRJ-(\d+)$/);
        if (m) maxSeq = Math.max(maxSeq, +m[1]);
      }
      const nextProjectCode = () => `PRJ-${String(++maxSeq).padStart(3, "0")}`;

      for (const p of rpaRes.projects) {
        const leadSpec = p.picAspRaw
          ? picResolver.resolve(p.picAspRaw)
          : p.picIdgRaw
            ? picResolver.resolve(p.picIdgRaw)
            : null;
        const existing = await tx.project.findUnique({ where: { sourceKey: p.sourceKey } });
        const leadPicId =
          (leadSpec ? (picIdByKey.get(leadSpec.sourceKey) ?? null) : null) ??
          existing?.leadPicId ??
          null;
        let projectId: string;

        const baseFields = {
          projectName: p.projectName,
          businessUnit: p.businessUnit,
          lifecycleStatus: p.lifecycleStatus,
          priority: p.priority,
          description: p.description,
          interconnection: p.interconnection,
          requiredSoftware: p.requiredSoftware,
          productOwnerUnit: p.productOwnerUnit,
          picUserContact: p.picUserContact,
          picPmoName: p.picPmoRaw,
          picPmName: p.picPmRaw,
          leadPicId,
          picIdgName: p.picIdgRaw,
          crName: p.crName,
          crDate: p.crDate,
          projectRefCode: p.projectRefCode,
          projectRefRaw: p.projectRefRaw,
          startDate: p.startDate,
          endDate: p.endDate,
          targetGoLiveDate: p.targetGoLiveDate,
          goLiveDate: p.goLiveDate,
          overallProgress: p.overallProgress,
          packageVersion: p.packageVersion,
          progressNote: p.progressNote,
          isUnregistered: false,
          dataQualityFlags:
            p.dataQualityFlags.length > 0
              ? (p.dataQualityFlags as Prisma.InputJsonValue)
              : Prisma.JsonNull,
          sourceRowRef: p.sourceRowRef,
          excelUpdatedAt: wb.modifiedAt,
        };

        if (!existing) {
          const parsedInterconns = parseLegacyInterconnections(p.interconnection);
          const created = await tx.project.create({
            data: {
              projectCode: nextProjectCode(),
              sourceKey: p.sourceKey,
              ...baseFields,
              ...(parsedInterconns.length > 0
                ? {
                    interconnections: {
                      create: parsedInterconns.map((ic, idx) => ({
                        connectionName: ic.connectionName,
                        ipAddress: ic.ipAddress,
                        sortOrder: idx,
                      })),
                    },
                  }
                : {}),
            },
          });
          projectId = created.id;
          stats.projects.created++;
        } else {
          projectId = existing.id;
          const comparableBefore = {
            projectName: existing.projectName,
            businessUnit: existing.businessUnit,
            lifecycleStatus: existing.lifecycleStatus,
            priority: existing.priority,
            leadPicId: existing.leadPicId,
            startDate: existing.startDate,
            endDate: existing.endDate,
            targetGoLiveDate: existing.targetGoLiveDate,
            packageVersion: existing.packageVersion,
          };
          const comparableAfter = {
            projectName: baseFields.projectName,
            businessUnit: baseFields.businessUnit,
            lifecycleStatus: baseFields.lifecycleStatus,
            priority: baseFields.priority,
            leadPicId: baseFields.leadPicId,
            startDate: baseFields.startDate,
            endDate: baseFields.endDate,
            targetGoLiveDate: baseFields.targetGoLiveDate,
            packageVersion: baseFields.packageVersion,
          };
          const diff = computeDiff(comparableBefore, comparableAfter);
          if (diff) {
            if (existing.manualWebOverride) {
              await tx.conflictReview.create({
                data: {
                  batchId: batch.id,
                  entityType: "Project",
                  entityId: existing.id,
                  excelValue: comparableAfter as unknown as Prisma.InputJsonValue,
                  webValue: comparableBefore as unknown as Prisma.InputJsonValue,
                },
              });
              stats.projects.conflicts++;
            } else {
              await tx.project.update({ where: { id: existing.id }, data: baseFields });
              stats.projects.updated++;
            }
          } else {
            stats.projects.unchanged++;
          }
        }
        projectIdByKey.set(p.sourceKey, projectId);

        for (const alias of projectResolver.aliasesFor(p.sourceKey)) {
          await tx.projectAlias.upsert({
            where: { alias },
            create: { alias, projectId },
            update: { projectId },
          });
        }

        // Upsert 5 SDLC phases (ProjectTimeline) — pre-apply task span roll-up so re-imports are 0-diff
        const projPreparedTasks = todoTasksByProject.get(p.sourceKey) ?? [];
        const isTerminal =
          p.lifecycleStatus === LifecycleStatus.LIVE ||
          p.lifecycleStatus === LifecycleStatus.RETIRED;

        for (const ph of p.phases) {
          let effStart = ph.startDate;
          let effEnd = ph.endDate;
          let effPct = ph.progressPct;

          if (!isTerminal && projPreparedTasks.length > 0) {
            const relevant =
              ph.phase === PhaseType.DEVELOPMENT
                ? projPreparedTasks.filter((t) => t.stage !== LifecycleStatus.SIT_UAT)
                : ph.phase === PhaseType.SIT_UAT
                  ? projPreparedTasks.filter((t) => t.stage === LifecycleStatus.SIT_UAT)
                  : [];
            if (relevant.length > 0) {
              const span = rollupTasksToSpan(
                relevant.map((t, i) => ({
                  id: String(i),
                  startDate: t.startDate,
                  dueDate: t.dueDate,
                  progressPct: t.progressPct,
                  status: t.status,
                  stage: t.stage,
                })),
              );
              effStart = span.startDate ?? effStart;
              effEnd = span.endDate ?? effEnd;
              effPct = Math.max(effPct, span.progressPct);
            }
          }

          const exTl = await tx.projectTimeline.findUnique({
            where: { projectId_phase: { projectId, phase: ph.phase } },
          });
          if (!exTl) {
            const createdTl = await tx.projectTimeline.create({
              data: {
                projectId,
                phase: ph.phase,
                picId: leadPicId,
                startDate: effStart,
                endDate: effEnd,
                progressPct: effPct,
                phaseStatus: ph.phaseStatus,
                timelineStatus: ph.timelineStatus,
                note: ph.note,
                isApplicable: ph.isApplicable,
              },
            });
            timelineIdByProjPhase.set(`${p.sourceKey}:${ph.phase}`, createdTl.id);
            stats.timelines.created++;
          } else {
            timelineIdByProjPhase.set(`${p.sourceKey}:${ph.phase}`, exTl.id);
            if (!exTl.datesLocked) {
              const tlDiff = computeDiff(
                {
                  startDate: exTl.startDate,
                  endDate: exTl.endDate,
                  progressPct: exTl.progressPct,
                  phaseStatus: exTl.phaseStatus,
                  isApplicable: exTl.isApplicable,
                },
                {
                  startDate: effStart,
                  endDate: effEnd,
                  progressPct: effPct,
                  phaseStatus: ph.phaseStatus,
                  isApplicable: ph.isApplicable,
                },
              );
              if (tlDiff) {
                await tx.projectTimeline.update({
                  where: { id: exTl.id },
                  data: {
                    startDate: effStart,
                    endDate: effEnd,
                    progressPct: effPct,
                    phaseStatus: ph.phaseStatus,
                    timelineStatus: ph.timelineStatus,
                    note: ph.note,
                    isApplicable: ph.isApplicable,
                  },
                });
                stats.timelines.updated++;
              } else {
                stats.timelines.unchanged++;
              }
            } else {
              stats.timelines.unchanged++;
            }
          }
        }
      }

      // Create stub Project records (isUnregistered = true) for To-Do / Timeline items not yet in Manage RPA
      for (const [, up] of unregisteredProjects) {
        const leadPicId = up.leadPicSourceKey
          ? (picIdByKey.get(up.leadPicSourceKey) ?? null)
          : null;
        const existing = await tx.project.findUnique({ where: { sourceKey: up.sourceKey } });
        let projectId: string;
        if (!existing) {
          const created = await tx.project.create({
            data: {
              projectCode: nextProjectCode(),
              sourceKey: up.sourceKey,
              projectName: up.projectName,
              businessUnit: up.businessUnit,
              lifecycleStatus: up.lifecycleStatus,
              priority: up.priority,
              leadPicId,
              projectRefCode: up.projectRefCode,
              isUnregistered: true,
              sourceRowRef: up.sourceRowRef,
              excelUpdatedAt: wb.modifiedAt,
            },
          });
          projectId = created.id;
          stats.projects.created++;

          // Create default DEVELOPMENT + SIT_UAT + GO_LIVE phases for unregistered projects
          for (const phase of [PhaseType.DEVELOPMENT, PhaseType.SIT_UAT, PhaseType.GO_LIVE]) {
            const tl = await tx.projectTimeline.create({
              data: {
                projectId,
                phase,
                picId: leadPicId,
                isApplicable: true,
              },
            });
            timelineIdByProjPhase.set(`${up.sourceKey}:${phase}`, tl.id);
            stats.timelines.created++;
          }
        } else {
          projectId = existing.id;
          stats.projects.unchanged++;
          const exTls = await tx.projectTimeline.findMany({ where: { projectId } });
          for (const tl of exTls) {
            timelineIdByProjPhase.set(`${up.sourceKey}:${tl.phase}`, tl.id);
          }
        }
        projectIdByKey.set(up.sourceKey, projectId);
      }

      // 4.7 ToDoTasks (To Do List RPA + Ongoing Timeline fallback, enforcing 1 Project — 1 PIC idempotently)
      const projectLeadPicMap = new Map<string, string | null>();
      for (const projId of projectIdByKey.values()) {
        const pRow = await tx.project.findUnique({
          where: { id: projId },
          select: { id: true, leadPicId: true },
        });
        if (pRow) projectLeadPicMap.set(pRow.id, pRow.leadPicId);
      }

      for (const t of preparedTasks) {
        const projectId = projectIdByKey.get(t.projectSourceKey);
        if (!projectId) continue;

        const rawPicId = t.picSourceKey ? (picIdByKey.get(t.picSourceKey) ?? null) : null;
        let projectLeadPicId = projectLeadPicMap.get(projectId) ?? null;
        if (!projectLeadPicId && rawPicId) {
          projectLeadPicId = rawPicId;
          projectLeadPicMap.set(projectId, rawPicId);
          await tx.project.update({
            where: { id: projectId },
            data: { leadPicId: rawPicId },
          });
        }
        const picId = projectLeadPicId ?? rawPicId;
        const baselinePicId = t.baselinePicSourceKey
          ? (picIdByKey.get(t.baselinePicSourceKey) ?? null)
          : null;
        const targetPhase =
          t.stage === LifecycleStatus.SIT_UAT ? PhaseType.SIT_UAT : PhaseType.DEVELOPMENT;
        const timelineId =
          timelineIdByProjPhase.get(`${t.projectSourceKey}:${targetPhase}`) ?? null;

        const existing = await tx.toDoTask.findUnique({ where: { sourceKey: t.sourceKey } });
        const taskPayload = {
          projectId,
          timelineId,
          picId,
          taskTitle: t.taskTitle,
          priority: t.priority,
          complexity: t.complexity,
          stage: t.stage,
          status: t.status,
          startDate: t.startDate,
          dueDate: t.dueDate,
          manDays: t.manDays,
          baselineStart: t.baselineStart,
          baselineEnd: t.baselineEnd,
          baselinePicId,
          isRebaselined: t.isRebaselined,
          progressPct: t.progressPct,
          lastActivity: t.lastActivity,
          lastActivityDate: t.lastActivityDate,
          businessGroup: t.businessGroup,
          productOwner: t.productOwner,
          crNumber: t.crNumber,
          projectRefCode: t.projectRefCode,
          checklist: t.checklist
            ? (t.checklist as Prisma.InputJsonValue)
            : Prisma.JsonNull,
          origin: t.origin,
          sourceRowRef: t.sourceRowRef,
          excelUpdatedAt: wb.modifiedAt,
        };

        if (!existing) {
          await tx.toDoTask.create({
            data: {
              sourceKey: t.sourceKey,
              ...taskPayload,
            },
          });
          stats.tasks.created++;
        } else {
          const beforeComparable = {
            picId: existing.picId,
            priority: existing.priority,
            stage: existing.stage,
            status: existing.status,
            startDate: existing.startDate,
            dueDate: existing.dueDate,
            progressPct: existing.progressPct,
            lastActivity: existing.lastActivity,
          };
          const afterComparable = {
            picId: taskPayload.picId,
            priority: taskPayload.priority,
            stage: taskPayload.stage,
            status: taskPayload.status,
            startDate: taskPayload.startDate,
            dueDate: taskPayload.dueDate,
            progressPct: taskPayload.progressPct,
            lastActivity: taskPayload.lastActivity,
          };
          const diff = computeDiff(beforeComparable, afterComparable);
          if (diff) {
            if (existing.manualWebOverride) {
              await tx.conflictReview.create({
                data: {
                  batchId: batch.id,
                  entityType: "ToDoTask",
                  entityId: existing.id,
                  excelValue: afterComparable as unknown as Prisma.InputJsonValue,
                  webValue: beforeComparable as unknown as Prisma.InputJsonValue,
                },
              });
              stats.tasks.conflicts++;
            } else {
              await tx.toDoTask.update({ where: { id: existing.id }, data: taskPayload });
              stats.tasks.updated++;
            }
          } else {
            stats.tasks.unchanged++;
          }
        }
      }

      // 4.8 Robots + RobotRunSlots
      for (const r of preparedRobots) {
        const projectId = projectIdByKey.get(r.projectSourceKey);
        if (!projectId) continue;

        const hostKey = r.job.serverHostname?.toLowerCase() ?? "";
        const serverId =
          (hostKey ? serverIdByHostKey.get(hostKey) : undefined) ??
          (r.job.serverIp ? serverIdByIp.get(r.job.serverIp) : undefined) ??
          null;
        const licenseId = serverId ? (uipathLicenseByServerId.get(serverId) ?? null) : null;

        const existing = await tx.robot.findUnique({
          where: { sourceKey: r.sourceKey },
          include: { runSlots: true },
        });

        const robotPayload = {
          robotName: r.job.projectNameRaw,
          projectId,
          serverId,
          licenseId,
          scheduleFrequency: r.job.schedule.frequency,
          scheduleText: r.job.schedule.scheduleText,
          activeDays: r.job.schedule.activeDays as unknown as Prisma.InputJsonValue,
          monthDays: r.job.schedule.monthDays
            ? (r.job.schedule.monthDays as unknown as Prisma.InputJsonValue)
            : Prisma.JsonNull,
          intervalMinutes: r.job.schedule.intervalMinutes,
          windowStartMin: r.job.schedule.windowStartMin,
          windowEndMin: r.job.schedule.windowEndMin,
          durationMinutes: r.job.durationMinutes,
          durationIsDefault: r.job.durationIsDefault,
          operationalStatus: r.job.operationalStatus,
          publishedDate: r.job.publishedDate,
          notes: r.job.notes,
          needsReview: r.job.schedule.needsReview,
          reviewReasons:
            r.job.schedule.reviewReasons.length > 0
              ? (r.job.schedule.reviewReasons as unknown as Prisma.InputJsonValue)
              : Prisma.JsonNull,
          sourceRowRef: r.job.sourceRowRef,
        };

        if (!existing) {
          const created = await tx.robot.create({
            data: {
              sourceKey: r.sourceKey,
              ...robotPayload,
              runSlots: {
                create: r.job.schedule.runSlots.map((startMinute) => ({ startMinute })),
              },
            },
          });
          void created;
          stats.robots.created++;
        } else if (webManagedSet.has(`Robot:${existing.id}`)) {
          stats.robots.unchanged++;
        } else {
          const exSlots = existing.runSlots.map((s) => s.startMinute).sort((a, b) => a - b);
          const nextSlots = [...r.job.schedule.runSlots].sort((a, b) => a - b);
          const diff = computeDiff(
            {
              serverId: existing.serverId,
              scheduleFrequency: existing.scheduleFrequency,
              scheduleText: existing.scheduleText,
              durationMinutes: existing.durationMinutes,
              operationalStatus: existing.operationalStatus,
              slots: exSlots,
            },
            {
              serverId,
              scheduleFrequency: robotPayload.scheduleFrequency,
              scheduleText: robotPayload.scheduleText,
              durationMinutes: robotPayload.durationMinutes,
              operationalStatus: robotPayload.operationalStatus,
              slots: nextSlots,
            },
          );
          if (diff) {
            await tx.robot.update({
              where: { id: existing.id },
              data: {
                ...robotPayload,
                runSlots: {
                  deleteMany: {},
                  create: nextSlots.map((startMinute) => ({ startMinute })),
                },
              },
            });
            stats.robots.updated++;
          } else {
            stats.robots.unchanged++;
          }
        }
      }

      // 4.9 Reconciler Roll-up on projects that have active To-Do tasks
      const projectsWithTasks = await tx.project.findMany({
        where: { tasks: { some: {} } },
        include: { timelines: true, tasks: true },
      });

      for (const proj of projectsWithTasks) {
        if (proj.manualWebOverride) continue;
        if (
          proj.lifecycleStatus === LifecycleStatus.LIVE ||
          proj.lifecycleStatus === LifecycleStatus.RETIRED
        ) {
          continue;
        }

        const devTasks = proj.tasks.filter((t) => t.stage !== LifecycleStatus.SIT_UAT);
        const uatTasks = proj.tasks.filter((t) => t.stage === LifecycleStatus.SIT_UAT);

        const updatedPhases: PhaseRollupInput[] = [];
        for (const tl of proj.timelines) {
          let nextStart = tl.startDate;
          let nextEnd = tl.endDate;
          let nextPct = tl.progressPct;

          const relevant =
            tl.phase === PhaseType.DEVELOPMENT
              ? devTasks
              : tl.phase === PhaseType.SIT_UAT
                ? uatTasks
                : [];

          if (relevant.length > 0 && !tl.datesLocked) {
            const span = rollupTasksToSpan(relevant);
            nextStart = span.startDate ?? nextStart;
            nextEnd = span.endDate ?? nextEnd;
            nextPct = Math.max(nextPct, span.progressPct);
            if (
              nextStart?.getTime() !== tl.startDate?.getTime() ||
              nextEnd?.getTime() !== tl.endDate?.getTime() ||
              nextPct !== tl.progressPct
            ) {
              await tx.projectTimeline.update({
                where: { id: tl.id },
                data: { startDate: nextStart, endDate: nextEnd, progressPct: nextPct },
              });
            }
          }

          updatedPhases.push({
            phase: tl.phase,
            startDate: nextStart,
            endDate: nextEnd,
            progressPct: nextPct,
            phaseStatus: tl.phaseStatus,
            isApplicable: tl.isApplicable,
            datesLocked: tl.datesLocked,
          });
        }

        const weighted = computeWeightedProjectProgress(updatedPhases, DEFAULT_PHASE_WEIGHTS);
        const recommended = computeRecommendedProjectStatus(
          proj.lifecycleStatus,
          updatedPhases,
          proj.tasks,
        );

        if (weighted !== proj.overallProgress || recommended !== proj.recommendedStatus) {
          await tx.project.update({
            where: { id: proj.id },
            data: {
              overallProgress: weighted,
              recommendedStatus: recommended,
            },
          });
        }
      }

      // 4.10 Default AppSettings (only create when missing so UI edits persist)
      const defaultSettings: Array<[string, unknown]> = [
        ["phase_weights", DEFAULT_PHASE_WEIGHTS],
        ["capacity_tiers", DEFAULT_CAPACITY_TIERS],
        [
          "workload_thresholds",
          { normalMax: 2, highLoad: 3, overloadActiveMin: 4, overloadHighPriorityMin: 2 },
        ],
      ];
      for (const [key, value] of defaultSettings) {
        await tx.appSetting.upsert({
          where: { key },
          create: { key, value: value as Prisma.InputJsonValue },
          update: {},
        });
      }

      // 4.11 Finalize ImportBatch + SyncAuditLog
      await tx.importBatch.update({
        where: { id: batch.id },
        data: {
          stats: stats as unknown as Prisma.InputJsonValue,
          report: report as unknown as Prisma.InputJsonValue,
        },
      });

      await recordAuditLog(tx, {
        entityType: "ImportBatch",
        entityId: batch.id,
        action: AuditAction.EXCEL_SYNC,
        source: ChangeSource.EXCEL_IMPORT,
        changedById: options.actorPicId ?? null,
        batchId: batch.id,
        after: {
          fileName: wb.fileName,
          fileSha256: wb.fileSha256,
          mode,
          stats,
        },
      });

      return batch.id;
    },
    { timeout: 60_000 },
  );

  return {
    batchId,
    dryRun: false,
    mode,
    stats,
    report,
  };
}
