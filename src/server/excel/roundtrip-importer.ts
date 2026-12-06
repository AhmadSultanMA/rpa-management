import {
  AuditAction,
  BotStatus,
  ChangeSource,
  Environment,
  ImportMode,
  LifecycleStatus,
  NodeStatus,
  PhaseType,
  Prisma,
  PrismaClient,
  Priority,
  ScheduleFreq,
  ServerRole,
  TaskOrigin,
  TaskStatus,
} from "@prisma/client";
import { computeDiff, recordAuditLog } from "../services/audit";
import { recomputeProjectRollup } from "../services/reconciler-service";
import type {
  EntityCountStats,
  ImportExecutionResult,
  ImportReport,
  ImportStats,
  RunImportOptions,
} from "./importer";
import { normalizeDate } from "./normalize/dates";
import {
  parseEnvironment,
  parseLifecycleStatus,
  parseNodeStatus,
  parsePriority,
} from "./normalize/status";
import { cleanLine, cleanText, normKey } from "./normalize/text";
import { LoadedWorkbook } from "./workbook-reader";

function clampIntPct(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}

function emptyCounter(): EntityCountStats {
  return { created: 0, updated: 0, unchanged: 0, conflicts: 0 };
}

/** Detect whether a workbook was produced by Full Workbook Snapshot export (hidden System_Record_ID in A1). */
export function isRoundTripWorkbook(wb: LoadedWorkbook): boolean {
  const manage = wb.getSheet("Manage RPA");
  if (!manage) return false;
  return cleanLine(manage.val(1, 1)) === "System_Record_ID";
}

function parseTaskStatusVal(raw: unknown): TaskStatus {
  const s = (cleanLine(raw) ?? "").toUpperCase();
  if (s === "DONE") return TaskStatus.DONE;
  if (s === "IN_PROGRESS" || s === "IN PROGRESS") return TaskStatus.IN_PROGRESS;
  if (s === "REVIEW") return TaskStatus.REVIEW;
  if (s === "BLOCKED") return TaskStatus.BLOCKED;
  return TaskStatus.TODO;
}

function parseBotStatusVal(raw: unknown): BotStatus {
  const s = (cleanLine(raw) ?? "").toUpperCase();
  if (s === "ACTIVE") return BotStatus.ACTIVE;
  if (s === "INACTIVE") return BotStatus.INACTIVE;
  if (s === "MAINTENANCE") return BotStatus.MAINTENANCE;
  if (s === "ERROR") return BotStatus.ERROR;
  return BotStatus.PLANNED;
}

function parseFreqVal(raw: unknown): ScheduleFreq {
  const s = (cleanLine(raw) ?? "").toUpperCase();
  if (s === "WEEKLY") return ScheduleFreq.WEEKLY;
  if (s === "MONTHLY") return ScheduleFreq.MONTHLY;
  if (s === "INTERVAL") return ScheduleFreq.INTERVAL;
  if (s === "EVENT_TRIGGERED") return ScheduleFreq.EVENT_TRIGGERED;
  if (s === "ON_DEMAND") return ScheduleFreq.ON_DEMAND;
  return ScheduleFreq.DAILY;
}

function parseSlotMinutesCsv(raw: unknown): number[] {
  const s = cleanLine(raw);
  if (!s) return [];
  const out = new Set<number>();
  for (const m of s.matchAll(/(\d{1,2}):(\d{2})/g)) {
    const h = +m[1];
    const mi = +m[2];
    if (h >= 0 && h <= 23 && mi >= 0 && mi <= 59) out.add(h * 60 + mi);
  }
  return Array.from(out).sort((a, b) => a - b);
}

/**
 * Round-Trip Importer: matches entities by hidden `System_Record_ID` primary key first,
 * falls back to `sourceKey` for newly added Excel rows, never duplicates records,
 * and routes `manualWebOverride = true` diffs into `ConflictReview`.
 */
export async function executeRoundTripImport(
  prisma: PrismaClient,
  wb: LoadedWorkbook,
  options: RunImportOptions = {},
): Promise<ImportExecutionResult> {
  const dryRun = options.dryRun ?? false;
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

  const sManage = wb.requireSheet("Manage RPA");
  const sTodo = wb.requireSheet("To Do List RPA");
  const sRobot = wb.requireSheet("Manage Robot");
  const sIp = wb.requireSheet("IP RPA");

  // Parse rows from exported sheets (row 1 = headers, row 2..N = data)
  const ipRows: Array<{
    id: string | null;
    displayName: string;
    hostname: string;
    ipAddress: string;
    role: ServerRole;
    environment: Environment;
    site: string | null;
    osVersion: string | null;
    uipathVersion: string | null;
    cpuCores: number | null;
    ramGb: number | null;
    storageGb: number | null;
    status: NodeStatus;
  }> = [];
  for (let r = 2; r <= sIp.maxRow; r++) {
    const hostname = cleanLine(sIp.val(r, 3));
    const ipAddress = cleanLine(sIp.val(r, 4));
    if (!hostname || !ipAddress) continue;
    const roleRaw = (cleanLine(sIp.val(r, 5)) ?? "ROBOT_UNATTENDED") as ServerRole;
    ipRows.push({
      id: cleanLine(sIp.val(r, 1)),
      displayName: cleanLine(sIp.val(r, 2)) ?? hostname,
      hostname,
      ipAddress,
      role: Object.values(ServerRole).includes(roleRaw)
        ? roleRaw
        : ServerRole.ROBOT_UNATTENDED,
      environment: parseEnvironment(sIp.val(r, 6)),
      site: cleanLine(sIp.val(r, 7)),
      osVersion: cleanLine(sIp.val(r, 8)),
      uipathVersion: cleanLine(sIp.val(r, 9)),
      cpuCores: sIp.val(r, 10) ? Number(sIp.val(r, 10)) || null : null,
      ramGb: sIp.val(r, 11) ? Number(sIp.val(r, 11)) || null : null,
      storageGb: sIp.val(r, 12) ? Number(sIp.val(r, 12)) || null : null,
      status: parseNodeStatus(sIp.val(r, 13)),
    });
  }

  const projectRows: Array<{
    id: string | null;
    projectCode: string | null;
    projectName: string;
    businessUnit: string | null;
    lifecycleStatus: LifecycleStatus;
    priority: Priority;
    leadPicName: string | null;
    picIdgName: string | null;
    picPmoName: string | null;
    picPmName: string | null;
    startDate: Date | null;
    endDate: Date | null;
    targetGoLiveDate: Date | null;
    overallProgress: number;
    packageVersion: string | null;
    projectRefCode: string | null;
    isUnregistered: boolean;
    description: string | null;
    progressNote: string | null;
  }> = [];
  for (let r = 2; r <= sManage.maxRow; r++) {
    const projectName = cleanLine(sManage.val(r, 3));
    if (!projectName) continue;
    projectRows.push({
      id: cleanLine(sManage.val(r, 1)),
      projectCode: cleanLine(sManage.val(r, 2)),
      projectName,
      businessUnit: cleanLine(sManage.val(r, 4)),
      lifecycleStatus: parseLifecycleStatus(sManage.val(r, 5)),
      priority: parsePriority(sManage.val(r, 6)),
      leadPicName: cleanLine(sManage.val(r, 7)),
      picIdgName: cleanLine(sManage.val(r, 8)),
      picPmoName: cleanLine(sManage.val(r, 9)),
      picPmName: cleanLine(sManage.val(r, 10)),
      startDate: normalizeDate(sManage.val(r, 11), false).date,
      endDate: normalizeDate(sManage.val(r, 12), false).date,
      targetGoLiveDate: normalizeDate(sManage.val(r, 13), false).date,
      overallProgress: clampIntPct(sManage.val(r, 14)),
      packageVersion: cleanLine(sManage.val(r, 15)),
      projectRefCode: cleanLine(sManage.val(r, 16)),
      isUnregistered: (cleanLine(sManage.val(r, 17)) ?? "").toUpperCase() === "YES",
      description: cleanText(sManage.val(r, 18)),
      progressNote: cleanText(sManage.val(r, 19)),
    });
  }

  const todoRows: Array<{
    id: string | null;
    projectCode: string | null;
    projectName: string | null;
    taskTitle: string;
    picName: string | null;
    priority: Priority;
    stage: LifecycleStatus | null;
    status: TaskStatus;
    startDate: Date | null;
    dueDate: Date | null;
    progressPct: number;
    blockerNotes: string | null;
    lastActivity: string | null;
  }> = [];
  for (let r = 2; r <= sTodo.maxRow; r++) {
    const taskTitle = cleanLine(sTodo.val(r, 4));
    if (!taskTitle) continue;
    const stageRaw = cleanLine(sTodo.val(r, 7));
    todoRows.push({
      id: cleanLine(sTodo.val(r, 1)),
      projectCode: cleanLine(sTodo.val(r, 2)),
      projectName: cleanLine(sTodo.val(r, 3)),
      taskTitle,
      picName: cleanLine(sTodo.val(r, 5)),
      priority: parsePriority(sTodo.val(r, 6)),
      stage: stageRaw ? parseLifecycleStatus(stageRaw) : null,
      status: parseTaskStatusVal(sTodo.val(r, 8)),
      startDate: normalizeDate(sTodo.val(r, 9), false).date,
      dueDate: normalizeDate(sTodo.val(r, 10), false).date,
      progressPct: clampIntPct(sTodo.val(r, 11)),
      blockerNotes: cleanText(sTodo.val(r, 15)),
      lastActivity: cleanText(sTodo.val(r, 16)),
    });
  }

  const robotRows: Array<{
    id: string | null;
    robotName: string;
    projectCode: string | null;
    projectName: string | null;
    serverHostname: string | null;
    serverIp: string | null;
    operationalStatus: BotStatus;
    scheduleFrequency: ScheduleFreq;
    activeDays: string[];
    runSlots: number[];
    durationMinutes: number;
    scheduleText: string | null;
    notes: string | null;
  }> = [];
  for (let r = 2; r <= sRobot.maxRow; r++) {
    const robotName = cleanLine(sRobot.val(r, 2));
    if (!robotName) continue;
    const daysStr = cleanLine(sRobot.val(r, 9)) ?? "ALL";
    robotRows.push({
      id: cleanLine(sRobot.val(r, 1)),
      robotName,
      projectCode: cleanLine(sRobot.val(r, 3)),
      projectName: cleanLine(sRobot.val(r, 4)),
      serverHostname: cleanLine(sRobot.val(r, 5)),
      serverIp: cleanLine(sRobot.val(r, 6)),
      operationalStatus: parseBotStatusVal(sRobot.val(r, 7)),
      scheduleFrequency: parseFreqVal(sRobot.val(r, 8)),
      activeDays: daysStr
        .split(/[,\s]+/)
        .map((d) => d.trim().toUpperCase())
        .filter(Boolean),
      runSlots: parseSlotMinutesCsv(sRobot.val(r, 10)),
      durationMinutes: Number(sRobot.val(r, 11)) || 30,
      scheduleText: cleanText(sRobot.val(r, 12)),
      notes: cleanText(sRobot.val(r, 13)),
    });
  }

  const lastBatch = await prisma.importBatch.findFirst({
    where: { dryRun: false },
    orderBy: { createdAt: "desc" },
  });

  const report: ImportReport = {
    fileName: wb.fileName,
    fileSha256: wb.fileSha256,
    sameHashAsPrevious: lastBatch?.fileSha256 === wb.fileSha256,
    parsedCounts: {
      manageRpaProjects: projectRows.filter((p) => !p.isUnregistered).length,
      unregisteredProjects: projectRows.filter((p) => p.isUnregistered).length,
      todoRawRows: todoRows.length,
      todoExpandedItems: todoRows.length,
      todoRebaselinedRows: 0,
      timelineBars: todoRows.length,
      timelineFallbackTasks: 0,
      manageRobotServerBlocks: ipRows.length,
      manageRobotJobs: robotRows.length,
      ipRpaServers: ipRows.length,
      ipRpaLicenses: 0,
      sftpEndpoints: 0,
    },
    collisions: { liveCount: 0, whatIfCount: 0, liveSummaries: [] },
    timelineDrifts: [],
    unresolvedFuzzyMatches: [],
    newlyDiscoveredPics: [],
    duplicateRobotProjects: [],
    warnings: [],
  };

  if (dryRun) {
    const [exServers, exProjects, exTasks, exRobots] = await Promise.all([
      prisma.serverNode.findMany(),
      prisma.project.findMany(),
      prisma.toDoTask.findMany(),
      prisma.robot.findMany({ include: { runSlots: true } }),
    ]);
    const srvById = new Map(exServers.map((s) => [s.id, s]));
    for (const s of ipRows) {
      const ex = s.id ? srvById.get(s.id) : exServers.find((x) => x.sourceKey === s.hostname.toLowerCase());
      if (!ex) stats.servers.created++;
      else if (ex.status !== s.status || ex.displayName !== s.displayName) stats.servers.updated++;
      else stats.servers.unchanged++;
    }
    const projById = new Map(exProjects.map((p) => [p.id, p]));
    for (const p of projectRows) {
      const ex = p.id ? projById.get(p.id) : exProjects.find((x) => x.sourceKey === normKey(p.projectName));
      if (!ex) stats.projects.created++;
      else if (ex.projectName !== p.projectName || ex.lifecycleStatus !== p.lifecycleStatus || ex.priority !== p.priority) {
        if (ex.manualWebOverride) stats.projects.conflicts++;
        else stats.projects.updated++;
      } else stats.projects.unchanged++;
    }
    const taskById = new Map(exTasks.map((t) => [t.id, t]));
    for (const t of todoRows) {
      const ex = t.id ? taskById.get(t.id) : undefined;
      if (!ex) stats.tasks.created++;
      else if (ex.taskTitle !== t.taskTitle || ex.status !== t.status || ex.progressPct !== t.progressPct) {
        if (ex.manualWebOverride) stats.tasks.conflicts++;
        else stats.tasks.updated++;
      } else stats.tasks.unchanged++;
    }
    const robById = new Map(exRobots.map((r) => [r.id, r]));
    for (const r of robotRows) {
      const ex = r.id ? robById.get(r.id) : undefined;
      if (!ex) stats.robots.created++;
      else if (ex.operationalStatus !== r.operationalStatus || ex.durationMinutes !== r.durationMinutes)
        stats.robots.updated++;
      else stats.robots.unchanged++;
    }

    return {
      batchId: null,
      dryRun: true,
      mode: ImportMode.ROUNDTRIP,
      stats,
      report,
    };
  }

  const batchId = await prisma.$transaction(
    async (tx) => {
      const batch = await tx.importBatch.create({
        data: {
          fileName: wb.fileName,
          fileSha256: wb.fileSha256,
          excelModifiedAt: wb.modifiedAt,
          mode: ImportMode.ROUNDTRIP,
          dryRun: false,
          stats: {} as Prisma.InputJsonValue,
          report: {} as Prisma.InputJsonValue,
          actorPicId: options.actorPicId ?? null,
        },
      });

      const allPics = await tx.pic.findMany({ include: { aliases: true } });
      const findPicId = (name: string | null): string | null => {
        if (!name) return null;
        const nk = normKey(name);
        const hit =
          allPics.find((p) => p.sourceKey === nk) ??
          allPics.find((p) => p.aliases.some((a) => a.alias === nk));
        return hit?.id ?? null;
      };

      // 1. Servers
      const serverByHost = new Map<string, string>();
      for (const s of ipRows) {
        const existing = s.id
          ? await tx.serverNode.findUnique({ where: { id: s.id } })
          : await tx.serverNode.findUnique({
              where: { sourceKey: s.hostname.toLowerCase() },
            });

        if (!existing) {
          const created = await tx.serverNode.create({
            data: {
              sourceKey: s.hostname.toLowerCase(),
              displayName: s.displayName,
              hostname: s.hostname,
              ipAddress: s.ipAddress,
              role: s.role,
              environment: s.environment,
              site: s.site,
              osVersion: s.osVersion,
              uipathVersion: s.uipathVersion,
              cpuCores: s.cpuCores,
              ramGb: s.ramGb,
              storageGb: s.storageGb,
              status: s.status,
            },
          });
          serverByHost.set(s.hostname.toLowerCase(), created.id);
          stats.servers.created++;
        } else {
          serverByHost.set(existing.hostname.toLowerCase(), existing.id);
          const diff = computeDiff(
            {
              displayName: existing.displayName,
              status: existing.status,
              ramGb: existing.ramGb,
              cpuCores: existing.cpuCores,
            },
            {
              displayName: s.displayName,
              status: s.status,
              ramGb: s.ramGb,
              cpuCores: s.cpuCores,
            },
          );
          if (diff) {
            await tx.serverNode.update({
              where: { id: existing.id },
              data: {
                displayName: s.displayName,
                status: s.status,
                ramGb: s.ramGb,
                cpuCores: s.cpuCores,
              },
            });
            stats.servers.updated++;
          } else {
            stats.servers.unchanged++;
          }
        }
      }

      // 2. Projects
      const existingCodes = await tx.project.findMany({ select: { projectCode: true } });
      let maxSeq = 0;
      for (const { projectCode } of existingCodes) {
        const m = projectCode.match(/^PRJ-(\d+)$/);
        if (m) maxSeq = Math.max(maxSeq, +m[1]);
      }
      const nextProjectCode = () => `PRJ-${String(++maxSeq).padStart(3, "0")}`;

      const projectIdByCode = new Map<string, string>();
      const projectIdByNameKey = new Map<string, string>();

      for (const p of projectRows) {
        const leadPicId = findPicId(p.leadPicName);
        const existing = p.id
          ? await tx.project.findUnique({ where: { id: p.id } })
          : await tx.project.findUnique({
              where: { sourceKey: normKey(p.projectName) },
            });

        if (!existing) {
          const code = p.projectCode || nextProjectCode();
          const created = await tx.project.create({
            data: {
              projectCode: code,
              sourceKey: normKey(p.projectName),
              projectName: p.projectName,
              businessUnit: p.businessUnit,
              lifecycleStatus: p.lifecycleStatus,
              priority: p.priority,
              leadPicId,
              picIdgName: p.picIdgName,
              picPmoName: p.picPmoName,
              picPmName: p.picPmName,
              startDate: p.startDate,
              endDate: p.endDate,
              targetGoLiveDate: p.targetGoLiveDate,
              overallProgress: p.overallProgress,
              packageVersion: p.packageVersion,
              projectRefCode: p.projectRefCode,
              isUnregistered: p.isUnregistered,
              description: p.description,
              progressNote: p.progressNote,
              timelines: {
                create: [
                  { phase: PhaseType.DEVELOPMENT, picId: leadPicId },
                  { phase: PhaseType.TMP, picId: leadPicId, isApplicable: false },
                  { phase: PhaseType.SIT_UAT, picId: leadPicId },
                  { phase: PhaseType.RCB, picId: leadPicId },
                  { phase: PhaseType.GO_LIVE, picId: leadPicId },
                ],
              },
            },
          });
          projectIdByCode.set(created.projectCode, created.id);
          projectIdByNameKey.set(created.sourceKey, created.id);
          stats.projects.created++;
        } else {
          projectIdByCode.set(existing.projectCode, existing.id);
          projectIdByNameKey.set(existing.sourceKey, existing.id);

          const beforeCmp = {
            projectName: existing.projectName,
            businessUnit: existing.businessUnit,
            lifecycleStatus: existing.lifecycleStatus,
            priority: existing.priority,
            leadPicId: existing.leadPicId,
            targetGoLiveDate: existing.targetGoLiveDate,
          };
          const afterCmp = {
            projectName: p.projectName,
            businessUnit: p.businessUnit,
            lifecycleStatus: p.lifecycleStatus,
            priority: p.priority,
            leadPicId,
            targetGoLiveDate: p.targetGoLiveDate,
          };

          const diff = computeDiff(beforeCmp, afterCmp);
          if (diff) {
            if (existing.manualWebOverride) {
              await tx.conflictReview.create({
                data: {
                  batchId: batch.id,
                  entityType: "Project",
                  entityId: existing.id,
                  excelValue: afterCmp as unknown as Prisma.InputJsonValue,
                  webValue: beforeCmp as unknown as Prisma.InputJsonValue,
                },
              });
              stats.projects.conflicts++;
            } else {
              await tx.project.update({
                where: { id: existing.id },
                data: afterCmp,
              });
              stats.projects.updated++;
            }
          } else {
            stats.projects.unchanged++;
          }
        }
      }

      // 3. Tasks
      const touchedProjectIds = new Set<string>();
      for (const t of todoRows) {
        const picId = findPicId(t.picName);
        const existing = t.id
          ? await tx.toDoTask.findUnique({ where: { id: t.id } })
          : null;

        if (!existing) {
          const projectId =
            (t.projectCode ? projectIdByCode.get(t.projectCode) : undefined) ??
            (t.projectName ? projectIdByNameKey.get(normKey(t.projectName)) : undefined);
          if (!projectId) continue;

          await tx.toDoTask.create({
            data: {
              sourceKey: `${projectId}|${picId ?? "unassigned"}|${normKey(t.taskTitle)}|rt-${Date.now().toString(36)}`,
              projectId,
              picId,
              taskTitle: t.taskTitle,
              priority: t.priority,
              stage: t.stage,
              status: t.status,
              startDate: t.startDate,
              dueDate: t.dueDate,
              progressPct: t.progressPct,
              blockerNotes: t.blockerNotes,
              lastActivity: t.lastActivity,
              origin: TaskOrigin.TODO_SHEET,
            },
          });
          touchedProjectIds.add(projectId);
          stats.tasks.created++;
        } else {
          const beforeCmp = {
            taskTitle: existing.taskTitle,
            picId: existing.picId,
            priority: existing.priority,
            status: existing.status,
            startDate: existing.startDate,
            dueDate: existing.dueDate,
            progressPct: existing.progressPct,
            blockerNotes: existing.blockerNotes,
          };
          const afterCmp = {
            taskTitle: t.taskTitle,
            picId,
            priority: t.priority,
            status: t.status,
            startDate: t.startDate,
            dueDate: t.dueDate,
            progressPct: t.progressPct,
            blockerNotes: t.blockerNotes,
          };

          const diff = computeDiff(beforeCmp, afterCmp);
          if (diff) {
            if (existing.manualWebOverride) {
              await tx.conflictReview.create({
                data: {
                  batchId: batch.id,
                  entityType: "ToDoTask",
                  entityId: existing.id,
                  excelValue: afterCmp as unknown as Prisma.InputJsonValue,
                  webValue: beforeCmp as unknown as Prisma.InputJsonValue,
                },
              });
              stats.tasks.conflicts++;
            } else {
              await tx.toDoTask.update({
                where: { id: existing.id },
                data: afterCmp,
              });
              touchedProjectIds.add(existing.projectId);
              stats.tasks.updated++;
            }
          } else {
            stats.tasks.unchanged++;
          }
        }
      }

      // 4. Robots
      for (const r of robotRows) {
        const existing = r.id
          ? await tx.robot.findUnique({
              where: { id: r.id },
              include: { runSlots: true },
            })
          : null;
        const serverId = r.serverHostname
          ? (serverByHost.get(r.serverHostname.toLowerCase()) ?? null)
          : null;

        if (!existing) {
          const projectId =
            (r.projectCode ? projectIdByCode.get(r.projectCode) : undefined) ??
            (r.projectName ? projectIdByNameKey.get(normKey(r.projectName)) : undefined);
          if (!projectId) continue;

          await tx.robot.create({
            data: {
              sourceKey: `${(r.serverIp ?? "unassigned").toLowerCase()}|${normKey(r.robotName)}|rt`,
              robotName: r.robotName,
              projectId,
              serverId,
              operationalStatus: r.operationalStatus,
              scheduleFrequency: r.scheduleFrequency,
              activeDays: r.activeDays as unknown as Prisma.InputJsonValue,
              durationMinutes: r.durationMinutes,
              durationIsDefault: false,
              scheduleText: r.scheduleText,
              notes: r.notes,
              runSlots: {
                create: r.runSlots.map((startMinute) => ({ startMinute })),
              },
            },
          });
          stats.robots.created++;
        } else {
          const exSlots = existing.runSlots
            .map((s) => s.startMinute)
            .sort((a, b) => a - b);
          const diff = computeDiff(
            {
              robotName: existing.robotName,
              serverId: existing.serverId,
              operationalStatus: existing.operationalStatus,
              scheduleFrequency: existing.scheduleFrequency,
              durationMinutes: existing.durationMinutes,
              slots: exSlots,
            },
            {
              robotName: r.robotName,
              serverId: serverId ?? existing.serverId,
              operationalStatus: r.operationalStatus,
              scheduleFrequency: r.scheduleFrequency,
              durationMinutes: r.durationMinutes,
              slots: r.runSlots,
            },
          );
          if (diff) {
            await tx.robot.update({
              where: { id: existing.id },
              data: {
                robotName: r.robotName,
                serverId: serverId ?? existing.serverId,
                operationalStatus: r.operationalStatus,
                scheduleFrequency: r.scheduleFrequency,
                activeDays: r.activeDays as unknown as Prisma.InputJsonValue,
                durationMinutes: r.durationMinutes,
                scheduleText: r.scheduleText,
                notes: r.notes,
                runSlots: {
                  deleteMany: {},
                  create: r.runSlots.map((startMinute) => ({ startMinute })),
                },
              },
            });
            stats.robots.updated++;
          } else {
            stats.robots.unchanged++;
          }
        }
      }

      for (const pid of touchedProjectIds) {
        await recomputeProjectRollup(tx, pid);
      }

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
        after: { fileName: wb.fileName, mode: ImportMode.ROUNDTRIP, stats },
      });

      return batch.id;
    },
    { timeout: 60_000 },
  );

  return {
    batchId,
    dryRun: false,
    mode: ImportMode.ROUNDTRIP,
    stats,
    report,
  };
}
