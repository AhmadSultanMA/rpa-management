import {
  BotStatus,
  ConflictState,
  Environment,
  LifecycleStatus,
  NodeStatus,
  Prisma,
  ScheduleFreq,
  ServerRole,
  TaskStatus,
} from "@prisma/client";
import { GlobalFilters, UsecaseFilters } from "@/lib/filters";
import { sortServerNodes } from "@/lib/natural-sort";
import { formatMinuteWib } from "@/lib/format";
import { prisma } from "@/lib/prisma";
import { CORE_ASP_PICS } from "@/lib/tokens";
import {
  CapacityTier,
  DEFAULT_CAPACITY_TIERS,
  evaluateServerCapacity,
} from "../domain/capacity-guard/capacity";
import {
  buildFleetBotTimelines,
  buildServerBotTimeline,
  TimelineJobInput,
} from "../domain/capacity-guard/robot-timeline";
import {
  detectScheduleCollisions,
  SchedulableRobot,
} from "../domain/capacity-guard/collision";
import { evaluateLicenseExpiry } from "../domain/capacity-guard/license";
import {
  DEFAULT_PHASE_WEIGHTS,
} from "../domain/sync-reconciler/rollup";
import { computePicDailyWorkload } from "../domain/sync-reconciler/workload";
import { daysBetween, todayUtc, toIsoDate } from "../excel/normalize/dates";
import { DayCode } from "../excel/normalize/schedule";
import {
  getActivePicId,
  LOCAL_ADMIN_ACTOR_ID,
  LOCAL_ADMIN_DISPLAY_NAME,
} from "./active-pic";

export async function getAppShellData() {
  const [pics, projects, pendingConflicts, activePicId] = await Promise.all([
    prisma.pic.findMany({
      where: { isActive: true },
      orderBy: { fullName: "asc" },
      select: { id: true, fullName: true, role: true, team: true },
    }),
    prisma.project.findMany({
      orderBy: [{ isUnregistered: "asc" }, { projectCode: "asc" }],
      select: {
        id: true,
        projectCode: true,
        projectName: true,
        businessUnit: true,
        lifecycleStatus: true,
      },
    }),
    prisma.conflictReview.count({ where: { state: ConflictState.PENDING } }),
    getActivePicId(),
  ]);

  const units = Array.from(
    new Set(projects.map((p) => p.businessUnit).filter((u): u is string => !!u)),
  ).sort();

  return {
    pics,
    projects,
    units,
    pendingConflicts,
    activePicId: activePicId ?? pics[0]?.id ?? null,
  };
}

export function buildProjectWhere(filters: GlobalFilters): Prisma.ProjectWhereInput {
  const where: Prisma.ProjectWhereInput = {};
  const andClauses: Prisma.ProjectWhereInput[] = [];
  if (filters.project) where.id = filters.project;
  if (filters.status) where.lifecycleStatus = filters.status;
  if (filters.unit) where.businessUnit = filters.unit;
  if (filters.pic) {
    where.OR = [
      { leadPicId: filters.pic },
      { tasks: { some: { picId: filters.pic } } },
    ];
  }
  if (filters.env) {
    where.robots = { some: { server: { environment: filters.env } } };
  }
  if (filters.q) {
    andClauses.push({
      OR: [
        { projectName: { contains: filters.q, mode: "insensitive" } },
        { projectCode: { contains: filters.q, mode: "insensitive" } },
        { projectRefCode: { contains: filters.q, mode: "insensitive" } },
        { businessUnit: { contains: filters.q, mode: "insensitive" } },
        {
          tasks: {
            some: {
              taskTitle: { contains: filters.q, mode: "insensitive" },
            },
          },
        },
        {
          robots: {
            some: {
              server: {
                ipAddress: { contains: filters.q, mode: "insensitive" },
              },
            },
          },
        },
      ],
    });
  }
  if (andClauses.length > 0) {
    where.AND = andClauses;
  }
  return where;
}

/**
 * Isolated Prisma where-clause builder strictly for Manage Usecase (/projects),
 * Unified Review PDF, and Usecase Excel Export.
 * Combines local filters (q, project, status, unit, targetYear, showRetired) with AND,
 * and reads year strictly from Project.targetGoLiveDate (UTC) without fallback.
 */
export function buildUsecaseWhere(
  filters: UsecaseFilters,
): Prisma.ProjectWhereInput {
  const andClauses: Prisma.ProjectWhereInput[] = [];

  if (filters.showRetired === false) {
    andClauses.push({ lifecycleStatus: { not: LifecycleStatus.RETIRED } });
  }
  if (filters.project) {
    andClauses.push({ id: filters.project });
  }
  if (filters.status) {
    andClauses.push({ lifecycleStatus: filters.status });
  }
  if (filters.unit) {
    andClauses.push({ businessUnit: filters.unit });
  }
  if (filters.q) {
    andClauses.push({
      OR: [
        { projectName: { contains: filters.q, mode: "insensitive" } },
        { projectCode: { contains: filters.q, mode: "insensitive" } },
        { projectRefCode: { contains: filters.q, mode: "insensitive" } },
        { businessUnit: { contains: filters.q, mode: "insensitive" } },
        {
          tasks: {
            some: {
              taskTitle: { contains: filters.q, mode: "insensitive" },
            },
          },
        },
        {
          robots: {
            some: {
              server: {
                ipAddress: { contains: filters.q, mode: "insensitive" },
              },
            },
          },
        },
      ],
    });
  }
  if (filters.targetYear === "none") {
    andClauses.push({ targetGoLiveDate: null });
  } else if (filters.targetYear && /^\d{4}$/.test(filters.targetYear)) {
    const year = Number(filters.targetYear);
    andClauses.push({
      targetGoLiveDate: {
        gte: new Date(Date.UTC(year, 0, 1)),
        lt: new Date(Date.UTC(year + 1, 0, 1)),
      },
    });
  }

  return andClauses.length > 0 ? { AND: andClauses } : {};
}

function toSchedulable(
  r: {
    id: string;
    robotName: string;
    projectId?: string;
    serverId: string | null;
    operationalStatus: BotStatus;
    scheduleFrequency: SchedulableRobot["scheduleFrequency"];
    activeDays: Prisma.JsonValue;
    monthDays: Prisma.JsonValue;
    intervalMinutes: number | null;
    windowStartMin: number | null;
    windowEndMin: number | null;
    durationMinutes: number;
    project?: {
      id: string;
      projectCode: string;
      projectName: string;
      priority?: Prisma.ProjectScalarFieldEnum extends never ? never : import("@prisma/client").Priority;
    } | null;
    server: { ipAddress: string; hostname: string } | null;
    runSlots: Array<{ startMinute: number }>;
  },
): SchedulableRobot {
  return {
    id: r.id,
    robotName: r.robotName,
    projectId: r.project?.id ?? r.projectId,
    projectCode: r.project?.projectCode,
    projectName: r.project?.projectName,
    projectPriority: r.project?.priority,
    serverId: r.serverId,
    serverIp: r.server?.ipAddress ?? null,
    serverHostname: r.server?.hostname ?? null,
    operationalStatus: r.operationalStatus,
    scheduleFrequency: r.scheduleFrequency,
    activeDays: Array.isArray(r.activeDays)
      ? (r.activeDays as DayCode[])
      : ["ALL"],
    monthDays: Array.isArray(r.monthDays) ? (r.monthDays as number[]) : null,
    intervalMinutes: r.intervalMinutes,
    windowStartMin: r.windowStartMin,
    windowEndMin: r.windowEndMin,
    durationMinutes: r.durationMinutes,
    runSlots: r.runSlots.map((s) => s.startMinute).sort((a, b) => a - b),
  };
}

function toTimelineJobInput(
  r: {
    id: string;
    robotName: string;
    projectId: string;
    serverId: string | null;
    operationalStatus: BotStatus;
    scheduleFrequency: SchedulableRobot["scheduleFrequency"];
    activeDays: Prisma.JsonValue;
    monthDays: Prisma.JsonValue;
    intervalMinutes: number | null;
    windowStartMin: number | null;
    windowEndMin: number | null;
    durationMinutes: number;
    scheduleText: string | null;
    project: {
      id: string;
      projectCode: string;
      projectName: string;
      priority: import("@prisma/client").Priority;
    };
    server: { ipAddress: string; hostname: string; displayName: string } | null;
    runSlots: Array<{ startMinute: number }>;
  },
): TimelineJobInput {
  return {
    id: r.id,
    robotName: r.robotName,
    projectId: r.project.id,
    projectCode: r.project.projectCode,
    projectName: r.project.projectName,
    projectPriority: r.project.priority,
    serverId: r.serverId,
    serverIp: r.server?.ipAddress ?? null,
    serverHostname: r.server?.hostname ?? null,
    serverDisplayName: r.server?.displayName ?? null,
    operationalStatus: r.operationalStatus,
    scheduleFrequency: r.scheduleFrequency,
    activeDays: Array.isArray(r.activeDays)
      ? (r.activeDays as DayCode[])
      : ["ALL"],
    monthDays: Array.isArray(r.monthDays) ? (r.monthDays as number[]) : null,
    intervalMinutes: r.intervalMinutes,
    windowStartMin: r.windowStartMin,
    windowEndMin: r.windowEndMin,
    durationMinutes: r.durationMinutes,
    runSlots: r.runSlots.map((s) => s.startMinute).sort((a, b) => a - b),
    scheduleText: r.scheduleText,
  };
}

export async function getDashboardData(filters: GlobalFilters = {}) {
  const today = todayUtc();
  const projectWhere = buildProjectWhere(filters);

  const [projects, tasks, robotsRaw, licenses, pics, pendingConflicts] =
    await Promise.all([
      prisma.project.findMany({
        where: projectWhere,
        include: { leadPic: true },
        orderBy: { updatedAt: "desc" },
      }),
      prisma.toDoTask.findMany({
        where: {
          ...(filters.project ? { projectId: filters.project } : {}),
          ...(filters.pic ? { picId: filters.pic } : {}),
          ...(filters.status ? { project: { lifecycleStatus: filters.status } } : {}),
        },
        include: { pic: true, project: true },
      }),
      prisma.robot.findMany({
        where: {
          ...(filters.project ? { projectId: filters.project } : {}),
          ...(filters.env ? { server: { environment: filters.env } } : {}),
        },
        include: { server: true, runSlots: true, project: true },
      }),
      prisma.license.findMany({
        where: filters.env ? { server: { environment: filters.env } } : undefined,
        include: { server: true },
      }),
      prisma.pic.findMany({ where: { isActive: true }, orderBy: { fullName: "asc" } }),
      prisma.conflictReview.count({ where: { state: ConflictState.PENDING } }),
    ]);

  const activeProjects = projects.filter(
    (p) =>
      p.lifecycleStatus !== LifecycleStatus.RETIRED &&
      p.lifecycleStatus !== LifecycleStatus.NOT_STARTED,
  );
  const liveProjects = projects.filter((p) => p.lifecycleStatus === LifecycleStatus.LIVE);

  const doneTasks = tasks.filter(
    (t) => t.status === TaskStatus.DONE || t.progressPct >= 100,
  );
  const taskCompletionRate =
    tasks.length > 0 ? Math.round((doneTasks.length / tasks.length) * 100) : 0;

  const schedulable = robotsRaw.map(toSchedulable);
  const fleetTimelines = buildFleetBotTimelines(robotsRaw.map(toTimelineJobInput), {
    includePlanned: true,
  });
  const fifoShiftedCount = fleetTimelines.reduce((s, t) => s + t.shiftedCount, 0);
  const liveCollisions = detectScheduleCollisions(schedulable, "LIVE");
  const whatIfCollisions = detectScheduleCollisions(schedulable, "WHAT_IF");

  const evaluatedLicenses = licenses.map((l) => ({
    ...l,
    eval: evaluateLicenseExpiry(l.expiryDate, today),
  }));
  const licenseAlerts = evaluatedLicenses.filter(
    (l) =>
      l.eval.status === "Expired" ||
      l.eval.status === "Critical (H-7)" ||
      l.eval.status === "Warning (H-30)",
  );
  const unknownLicensesCount = evaluatedLicenses.filter(
    (l) => l.eval.status === "Unknown",
  ).length;

  // Workload distribution strictly for the 4 primary ASP PICs
  const corePicOrder = new Map<string, number>(
    CORE_ASP_PICS.map((name, idx) => [name.toLowerCase(), idx]),
  );
  const workloadByPic = pics
    .filter((pic) => corePicOrder.has(pic.fullName.toLowerCase()))
    .sort(
      (a, b) =>
        (corePicOrder.get(a.fullName.toLowerCase()) ?? 99) -
        (corePicOrder.get(b.fullName.toLowerCase()) ?? 99),
    )
    .map((pic) => {
      const picTasks = tasks.filter((t) => t.picId === pic.id);
      const active = picTasks.filter((t) => t.status !== TaskStatus.DONE);
      const highCrit = active.filter(
        (t) => t.priority === "HIGH" || t.priority === "CRITICAL",
      );
      const done = picTasks.filter((t) => t.status === TaskStatus.DONE);
      return {
        picId: pic.id,
        name: pic.fullName.split(" ").slice(0, 2).join(" "),
        fullName: pic.fullName,
        team: pic.team,
        activeCount: active.length,
        highPriorityCount: highCrit.length,
        doneCount: done.length,
        totalCount: picTasks.length,
      };
    });

  // PLAN RPA 2027 Executive Summary: portfolio composition, owner/unit breakdown, top use cases
  const onHoldCount = projects.filter(
    (p) => p.lifecycleStatus === LifecycleStatus.ON_HOLD,
  ).length;
  const retiredCount = projects.filter(
    (p) => p.lifecycleStatus === LifecycleStatus.RETIRED,
  ).length;
  const inFlightCount = Math.max(
    0,
    projects.length - liveProjects.length - onHoldCount - retiredCount,
  );

  const unitMap = new Map<
    string,
    {
      unit: string;
      totalCount: number;
      liveCount: number;
      inFlightCount: number;
      sampleUseCases: Array<{
        id: string;
        projectCode: string;
        projectName: string;
        lifecycleStatus: LifecycleStatus;
      }>;
    }
  >();
  for (const p of projects) {
    const unitKey = p.businessUnit?.trim() || "OTHER";
    const entry = unitMap.get(unitKey) ?? {
      unit: unitKey,
      totalCount: 0,
      liveCount: 0,
      inFlightCount: 0,
      sampleUseCases: [],
    };
    entry.totalCount++;
    if (p.lifecycleStatus === LifecycleStatus.LIVE) {
      entry.liveCount++;
    } else if (
      p.lifecycleStatus !== LifecycleStatus.RETIRED &&
      p.lifecycleStatus !== LifecycleStatus.ON_HOLD
    ) {
      entry.inFlightCount++;
    }
    if (entry.sampleUseCases.length < 3) {
      entry.sampleUseCases.push({
        id: p.id,
        projectCode: p.projectCode,
        projectName: p.projectName,
        lifecycleStatus: p.lifecycleStatus,
      });
    }
    unitMap.set(unitKey, entry);
  }

  const priorityUnitOrder = new Map<string, number>([
    ["CTG", 0],
    ["DBO", 1],
    ["FCG", 2],
  ]);
  const unitBreakdown = Array.from(unitMap.values()).sort((a, b) => {
    const pa = priorityUnitOrder.get(a.unit.toUpperCase()) ?? 99;
    const pb = priorityUnitOrder.get(b.unit.toUpperCase()) ?? 99;
    if (pa !== pb) return pa - pb;
    return b.totalCount - a.totalCount || a.unit.localeCompare(b.unit);
  });

  const priorityScore: Record<string, number> = {
    CRITICAL: 0,
    HIGH: 1,
    MEDIUM: 2,
    LOW: 3,
    NON_ACTIVE: 4,
  };
  const robotsCountByProject = new Map<string, number>();
  for (const r of robotsRaw) {
    robotsCountByProject.set(
      r.projectId,
      (robotsCountByProject.get(r.projectId) ?? 0) + 1,
    );
  }
  const topUseCases = [...projects]
    .filter((p) => p.lifecycleStatus !== LifecycleStatus.RETIRED)
    .sort((a, b) => {
      const aImpact =
        a.costEfficiencyAfter || a.productivityAfter || a.processAfter ? 0 : 1;
      const bImpact =
        b.costEfficiencyAfter || b.productivityAfter || b.processAfter ? 0 : 1;
      if (aImpact !== bImpact) return aImpact - bImpact;
      const aLive = a.lifecycleStatus === LifecycleStatus.LIVE ? 0 : 1;
      const bLive = b.lifecycleStatus === LifecycleStatus.LIVE ? 0 : 1;
      if (aLive !== bLive) return aLive - bLive;
      const pDiff =
        (priorityScore[a.priority] ?? 9) - (priorityScore[b.priority] ?? 9);
      if (pDiff !== 0) return pDiff;
      return (
        (robotsCountByProject.get(b.id) ?? 0) -
        (robotsCountByProject.get(a.id) ?? 0)
      );
    })
    .slice(0, 6)
    .map((p) => ({
      id: p.id,
      projectCode: p.projectCode,
      projectName: p.projectName,
      businessUnit: p.businessUnit ?? "OTHER",
      lifecycleStatus: p.lifecycleStatus,
      priority: p.priority,
      leadPicName: p.leadPic?.fullName ?? "Unassigned",
      robotCount: robotsCountByProject.get(p.id) ?? 0,
      impactHighlight:
        p.costEfficiencyAfter ??
        p.productivityAfter ??
        p.processAfter ??
        p.qualityRiskAfter ??
        null,
    }));

  // Lifecycle breakdown chart
  const statusCounts = new Map<string, number>();
  for (const p of projects) {
    statusCounts.set(p.lifecycleStatus, (statusCounts.get(p.lifecycleStatus) ?? 0) + 1);
  }
  const lifecycleBreakdown = Array.from(statusCounts.entries()).map(
    ([status, count]) => ({ status: status as LifecycleStatus, count }),
  );

  // Upcoming Go-Live (within next 30 days) or overdue active items
  const upcomingGoLive = projects
    .filter((p) => {
      if (
        p.lifecycleStatus === LifecycleStatus.LIVE ||
        p.lifecycleStatus === LifecycleStatus.RETIRED
      ) {
        return false;
      }
      if (!p.targetGoLiveDate) return false;
      const d = daysBetween(today, p.targetGoLiveDate);
      return d >= -30 && d <= 30;
    })
    .map((p) => ({
      id: p.id,
      projectCode: p.projectCode,
      projectName: p.projectName,
      lifecycleStatus: p.lifecycleStatus,
      targetDate: toIsoDate(p.targetGoLiveDate)!,
      daysDelta: daysBetween(today, p.targetGoLiveDate!),
      leadName: p.leadPic?.fullName ?? "Unassigned",
    }))
    .sort((a, b) => a.daysDelta - b.daysDelta);

  const overdueTasks = tasks
    .filter(
      (t) =>
        t.status !== TaskStatus.DONE &&
        t.dueDate !== null &&
        t.dueDate.getTime() < today.getTime(),
    )
    .map((t) => ({
      id: t.id,
      taskTitle: t.taskTitle,
      projectName: t.project.projectName,
      picName: t.pic?.fullName ?? "Unassigned",
      dueDate: toIsoDate(t.dueDate)!,
      daysOverdue: Math.abs(daysBetween(today, t.dueDate!)),
      isRebaselined: t.isRebaselined,
    }))
    .sort((a, b) => b.daysOverdue - a.daysOverdue);

  return {
    kpis: {
      totalProjects: projects.length,
      activeProjects: activeProjects.length,
      liveProjects: liveProjects.length,
      unregisteredProjects: projects.filter((p) => p.isUnregistered).length,
      totalTasks: tasks.length,
      doneTasks: doneTasks.length,
      taskCompletionRate,
      activeRobots: robotsRaw.filter((r) => r.operationalStatus === BotStatus.ACTIVE).length,
      totalRobots: robotsRaw.length,
      fifoShiftedCount,
      liveCollisionCount: liveCollisions.length,
      whatIfCollisionCount: whatIfCollisions.length,
      licenseAlertCount: licenseAlerts.length,
      unknownLicensesCount,
      pendingConflicts,
    },
    workloadByPic,
    lifecycleBreakdown,
    planRpaSummary: {
      totalCount: projects.length,
      liveCount: liveProjects.length,
      inFlightCount,
      onHoldCount,
      retiredCount,
      unitBreakdown,
      topUseCases,
    },
    liveCollisions,
    upcomingGoLive: upcomingGoLive.slice(0, 8),
    overdueTasks: overdueTasks.slice(0, 10),
    licenseAlerts: licenseAlerts.slice(0, 10).map((l) => ({
      id: l.id,
      licenseCode: l.licenseCode,
      vendor: l.vendor,
      licenseType: l.licenseType,
      hostname: l.server?.hostname ?? l.targetHost ?? "-",
      ipAddress: l.server?.ipAddress ?? l.targetIp ?? "-",
      expiryDate: toIsoDate(l.expiryDate),
      status: l.eval.status,
      daysRemaining: l.eval.daysRemaining,
    })),
    planProjects: projects.map((p) => ({
      id: p.id,
      projectName: p.projectName,
      businessUnit: p.businessUnit?.trim() || "OTHER",
      lifecycleStatus: p.lifecycleStatus,
      priority: p.priority,
      description: p.description?.trim() || null,
      targetGoLiveDate: toIsoDate(p.targetGoLiveDate),
    })),
    currentYearUtc: today.getUTCFullYear(),
  };
}

export async function getProjectsData(filters: GlobalFilters) {
  const where = buildProjectWhere(filters);
  const [projects, pics, activeServers] = await Promise.all([
    prisma.project.findMany({
      where,
      include: {
        leadPic: true,
        timelines: { orderBy: { phase: "asc" } },
        tasks: {
          include: { pic: true, baselinePic: true },
          orderBy: [{ startDate: "asc" }, { taskTitle: "asc" }],
        },
        robots: {
          include: { server: true, license: true, runSlots: true },
        },
        aliases: true,
      },
      orderBy: [{ isUnregistered: "asc" }, { projectCode: "asc" }],
    }),
    prisma.pic.findMany({ where: { isActive: true }, orderBy: { fullName: "asc" } }),
    prisma.serverNode.findMany({
      where: { status: NodeStatus.ACTIVE },
      orderBy: { displayName: "asc" },
    }),
  ]);

  return { projects, pics, activeServers };
}

export async function getUsecaseDirectoryData(filters: UsecaseFilters) {
  const where = buildUsecaseWhere(filters);
  const yearScopeWhere = buildUsecaseWhere({
    ...filters,
    targetYear: undefined,
  });
  const catalogWhere: Prisma.ProjectWhereInput =
    filters.showRetired === false
      ? { lifecycleStatus: { not: LifecycleStatus.RETIRED } }
      : {};

  const [projects, catalogProjects, yearScopeProjects, pics] =
    await Promise.all([
      prisma.project.findMany({
        where,
        include: {
          leadPic: true,
          timelines: { orderBy: { phase: "asc" } },
          tasks: {
            include: { pic: true, baselinePic: true },
            orderBy: [{ startDate: "asc" }, { taskTitle: "asc" }],
          },
          robots: {
            include: { server: true, license: true, runSlots: true },
          },
          aliases: true,
        },
        orderBy: [{ isUnregistered: "asc" }, { projectCode: "asc" }],
      }),
      prisma.project.findMany({
        where: catalogWhere,
        orderBy: [{ isUnregistered: "asc" }, { projectCode: "asc" }],
        select: {
          id: true,
          projectCode: true,
          projectName: true,
          businessUnit: true,
        },
      }),
      prisma.project.findMany({
        where: yearScopeWhere,
        select: {
          targetGoLiveDate: true,
        },
      }),
      prisma.pic.findMany({
        where: { isActive: true },
        orderBy: { fullName: "asc" },
      }),
    ]);

  const unitOptions = Array.from(
    new Set(
      catalogProjects
        .map((p) => p.businessUnit?.trim())
        .filter((u): u is string => !!u),
    ),
  ).sort((a, b) => a.localeCompare(b));

  const yearCounts = new Map<string, number>();
  let noTargetCount = 0;
  for (const row of yearScopeProjects) {
    const iso = toIsoDate(row.targetGoLiveDate);
    const year = iso ? iso.slice(0, 4) : "";
    if (/^\d{4}$/.test(year)) {
      yearCounts.set(year, (yearCounts.get(year) ?? 0) + 1);
    } else {
      noTargetCount++;
    }
  }
  const targetYearOptions = Array.from(yearCounts.entries())
    .sort((a, b) => Number(b[0]) - Number(a[0]))
    .map(([year, count]) => ({ year, count }));

  return {
    projects,
    projectOptions: catalogProjects.map((p) => ({
      id: p.id,
      projectCode: p.projectCode,
      projectName: p.projectName,
    })),
    unitOptions,
    targetYearStats: {
      total: yearScopeProjects.length,
      options: targetYearOptions,
      noTargetCount,
    },
    pics,
  };
}

export async function getProjectDetailData(projectId: string) {
  const today = todayUtc();
  const [project, pics] = await Promise.all([
    prisma.project.findUnique({
      where: { id: projectId },
      include: {
        leadPic: true,
        references: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] },
        interconnections: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] },
        timelines: { orderBy: { phase: "asc" } },
        tasks: {
          include: {
            pic: true,
            baselinePic: true,
            timeline: { select: { id: true, phase: true, endDate: true } },
          },
          orderBy: [{ startDate: "asc" }, { createdAt: "asc" }],
        },
        robots: {
          include: { server: true, license: true, runSlots: { orderBy: { startMinute: "asc" } } },
          orderBy: { robotName: "asc" },
        },
      },
    }),
    prisma.pic.findMany({
      where: { isActive: true },
      orderBy: { fullName: "asc" },
    }),
  ]);

  if (!project) return null;

  return {
    project,
    pics,
    todayIso: toIsoDate(today)!,
  };
}

export async function getTasksData(filters: GlobalFilters) {
  const where: Prisma.ToDoTaskWhereInput = {};
  if (filters.project) where.projectId = filters.project;
  if (filters.pic) where.picId = filters.pic;
  if (filters.status) where.project = { lifecycleStatus: filters.status };
  if (filters.unit) where.project = { ...(where.project as object), businessUnit: filters.unit };
  if (filters.q) {
    where.OR = [
      { taskTitle: { contains: filters.q } },
      { lastActivity: { contains: filters.q } },
      { project: { projectName: { contains: filters.q } } },
    ];
  }

  const [tasks, projects, pics] = await Promise.all([
    prisma.toDoTask.findMany({
      where,
      include: {
        project: {
          select: {
            id: true,
            projectCode: true,
            projectName: true,
            lifecycleStatus: true,
            businessUnit: true,
            leadPicId: true,
            leadPic: { select: { id: true, fullName: true } },
          },
        },
        pic: { select: { id: true, fullName: true, team: true } },
        baselinePic: { select: { id: true, fullName: true } },
      },
      orderBy: [{ startDate: "asc" }, { createdAt: "asc" }],
    }),
    prisma.project.findMany({
      orderBy: { projectName: "asc" },
      select: {
        id: true,
        projectCode: true,
        projectName: true,
        lifecycleStatus: true,
        leadPicId: true,
        leadPic: { select: { id: true, fullName: true } },
      },
    }),
    prisma.pic.findMany({
      where: { isActive: true },
      orderBy: { fullName: "asc" },
      select: { id: true, fullName: true, team: true, role: true },
    }),
  ]);

  return { tasks, projects, pics };
}

export async function getTimelineData(filters: GlobalFilters) {
  const today = todayUtc();
  const tasksWhere: Prisma.ToDoTaskWhereInput = {};
  if (filters.project) tasksWhere.projectId = filters.project;
  if (filters.pic) tasksWhere.picId = filters.pic;
  if (filters.status) tasksWhere.project = { lifecycleStatus: filters.status };
  if (filters.q) tasksWhere.taskTitle = { contains: filters.q };

  const [tasks, pics] = await Promise.all([
    prisma.toDoTask.findMany({
      where: tasksWhere,
      include: {
        project: { select: { id: true, projectCode: true, projectName: true, lifecycleStatus: true } },
        pic: { select: { id: true, fullName: true, team: true } },
        baselinePic: { select: { id: true, fullName: true } },
        timeline: { select: { id: true, phase: true, endDate: true, datesLocked: true } },
      },
      orderBy: [{ startDate: "asc" }, { dueDate: "asc" }],
    }),
    prisma.pic.findMany({
      where: {
        isActive: true,
        ...(filters.pic ? { id: filters.pic } : {}),
      },
      orderBy: { fullName: "asc" },
    }),
  ]);

  // Determine overall date window from tasks (default Jul 1 – Dec 31 2026)
  const validStarts = tasks.map((t) => t.startDate).filter((d): d is Date => !!d);
  const validEnds = tasks.map((t) => t.dueDate ?? t.startDate).filter((d): d is Date => !!d);
  const rangeStart =
    validStarts.length > 0
      ? new Date(Math.min(...validStarts.map((d) => d.getTime())))
      : new Date(Date.UTC(2026, 6, 1));
  const rangeEnd =
    validEnds.length > 0
      ? new Date(Math.max(...validEnds.map((d) => d.getTime())))
      : new Date(Date.UTC(2026, 11, 31));

  const workloadInput = tasks
    .filter((t) => !!t.picId)
    .map((t) => ({
      id: t.id,
      picId: t.picId!,
      startDate: t.startDate,
      dueDate: t.dueDate,
      priority: t.priority,
      status: t.status,
    }));

  const lanes = pics
    .map((pic) => {
      const picTasks = tasks.filter((t) => t.picId === pic.id);
      if (picTasks.length === 0) return null;
      const daily = computePicDailyWorkload(workloadInput, pic.id, rangeStart, rangeEnd);
      const overloadDays = daily.filter((d) => d.level === "Overload").length;
      const highLoadDays = daily.filter((d) => d.level === "High Load").length;
      const peakLoad = daily.reduce((m, d) => Math.max(m, d.activeCount), 0);

      return {
        picId: pic.id,
        fullName: pic.fullName,
        team: pic.team,
        peakLoad,
        overloadDays,
        highLoadDays,
        worstLevel:
          overloadDays > 0
            ? ("Overload" as const)
            : highLoadDays > 0
              ? ("High Load" as const)
              : ("Normal" as const),
        dailyLoads: daily,
        tasks: picTasks.map((t) => {
          const daysDelta = t.dueDate ? daysBetween(today, t.dueDate) : null;
          let barHealth: "Completed" | "Overdue" | "Approaching" | "On Track" = "On Track";
          if (t.status === TaskStatus.DONE || t.progressPct >= 100) barHealth = "Completed";
          else if (daysDelta !== null && daysDelta < 0) barHealth = "Overdue";
          else if (daysDelta !== null && daysDelta <= 7) barHealth = "Approaching";

          return {
            id: t.id,
            taskTitle: t.taskTitle,
            projectId: t.project.id,
            projectCode: t.project.projectCode,
            projectName: t.project.projectName,
            priority: t.priority,
            status: t.status,
            progressPct: t.progressPct,
            startDate: toIsoDate(t.startDate),
            dueDate: toIsoDate(t.dueDate),
            baselineStart: toIsoDate(t.baselineStart),
            baselineEnd: toIsoDate(t.baselineEnd),
            baselinePicName: t.baselinePic?.fullName ?? null,
            timelineId: t.timeline?.id ?? null,
            phaseName: t.timeline?.phase ?? null,
            phaseEndDate: toIsoDate(t.timeline?.endDate),
            isRebaselined: t.isRebaselined,
            scheduleWarning: t.scheduleWarning,
            origin: t.origin,
            barHealth,
          };
        }),
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const unassignedTasks = tasks.filter((t) => !t.picId);

  return {
    rangeStart: toIsoDate(rangeStart)!,
    rangeEnd: toIsoDate(rangeEnd)!,
    todayIso: toIsoDate(today)!,
    lanes,
    unassignedTasks,
  };
}

export async function getRobotsData(filters: GlobalFilters) {
  const today = todayUtc();
  const [robotsRaw, serversRaw, projects] = await Promise.all([
    prisma.robot.findMany({
      where: {
        ...(filters.project ? { projectId: filters.project } : {}),
        ...(filters.status ? { project: { lifecycleStatus: filters.status } } : {}),
        ...(filters.env ? { server: { environment: filters.env } } : {}),
        ...(filters.q
          ? {
              OR: [
                { robotName: { contains: filters.q } },
                { scheduleText: { contains: filters.q } },
                { server: { hostname: { contains: filters.q } } },
                { server: { ipAddress: { contains: filters.q } } },
              ],
            }
          : {}),
      },
      include: {
        project: {
          select: {
            id: true,
            projectCode: true,
            projectName: true,
            lifecycleStatus: true,
            priority: true,
            businessUnit: true,
          },
        },
        server: true,
        license: true,
        runSlots: { orderBy: { startMinute: "asc" } },
      },
      orderBy: [{ server: { ipAddress: "asc" } }, { robotName: "asc" }],
    }),
    prisma.serverNode.findMany({
      where: {
        status: NodeStatus.ACTIVE,
        role: { in: ["ROBOT_UNATTENDED", "ROBOT_ATTENDED"] },
      },
      include: { licenses: true },
      orderBy: { displayName: "asc" },
    }),
    prisma.project.findMany({
      orderBy: { projectName: "asc" },
      select: {
        id: true,
        projectCode: true,
        projectName: true,
        lifecycleStatus: true,
        priority: true,
      },
    }),
  ]);

  // All robots evaluated with unified FIFO timeline engine
  const allRobotsForTimelines = await prisma.robot.findMany({
    include: { server: true, project: true, runSlots: { orderBy: { startMinute: "asc" } } },
  });
  const timelineInputs = allRobotsForTimelines.map(toTimelineJobInput);
  const fleetTimelines = buildFleetBotTimelines(timelineInputs, {
    includePlanned: true,
  });
  const liveCollisions = detectScheduleCollisions(
    allRobotsForTimelines.map(toSchedulable),
    "LIVE",
  );
  const whatIfCollisions = detectScheduleCollisions(
    allRobotsForTimelines.map(toSchedulable),
    "WHAT_IF",
  );

  // Eligible servers: Active AND no expired UiPath license (Skill rpa-excel-extract §3.3)
  const eligibleServers = serversRaw.filter((srv) => {
    const uipathLics = srv.licenses.filter((l) => l.vendor === "UiPath");
    if (uipathLics.length === 0) return true;
    return uipathLics.some((l) => evaluateLicenseExpiry(l.expiryDate, today).status !== "Expired");
  });

  const allLicenses = await prisma.license.findMany({
    include: { server: { select: { id: true, hostname: true, ipAddress: true } } },
    orderBy: [{ vendor: "asc" }, { licenseCode: "asc" }],
  });

  return {
    robots: robotsRaw,
    eligibleServers,
    allLicenses,
    projects,
    fleetTimelines,
    liveCollisions,
    whatIfCollisions,
  };
}

export async function getInfrastructureData(filters: GlobalFilters = {}) {
  const today = todayUtc();
  const tiersSetting = await prisma.appSetting.findUnique({ where: { key: "capacity_tiers" } });
  const tiers = Array.isArray(tiersSetting?.value)
    ? (tiersSetting!.value as unknown as CapacityTier[])
    : DEFAULT_CAPACITY_TIERS;

  const [serversRaw, licensesRaw, sftpEndpoints, activePics, botProjects] = await Promise.all([
    prisma.serverNode.findMany({
      where: {
        ...(filters.env ? { environment: filters.env } : {}),
        ...(filters.pic ? { infraPicId: filters.pic } : {}),
        ...(filters.q
          ? {
              OR: [
                { hostname: { contains: filters.q } },
                { ipAddress: { contains: filters.q } },
                { displayName: { contains: filters.q } },
              ],
            }
          : {}),
      },
      include: {
        infraPic: true,
        licenses: true,
        robots: {
          include: {
            project: {
              select: {
                id: true,
                projectCode: true,
                projectName: true,
                lifecycleStatus: true,
                priority: true,
              },
            },
            license: { select: { id: true, licenseCode: true } },
            runSlots: { orderBy: { startMinute: "asc" } },
          },
        },
      },
      orderBy: [{ role: "asc" }, { displayName: "asc" }],
    }),
    prisma.license.findMany({
      where: filters.env ? { server: { environment: filters.env } } : undefined,
      include: {
        server: true,
        robots: {
          select: {
            id: true,
            robotName: true,
            server: {
              select: {
                ipAddress: true,
                hostname: true,
                displayName: true,
              },
            },
          },
        },
      },
      orderBy: [{ vendor: "asc" }, { licenseCode: "asc" }],
    }),
    prisma.sftpEndpoint.findMany({ orderBy: { host: "asc" } }),
    prisma.pic.findMany({
      where: { isActive: true },
      orderBy: { fullName: "asc" },
      select: { id: true, fullName: true, team: true, role: true },
    }),
    prisma.project.findMany({
      orderBy: { projectName: "asc" },
      select: {
        id: true,
        projectCode: true,
        projectName: true,
        lifecycleStatus: true,
        priority: true,
      },
    }),
  ]);

  const servers = sortServerNodes(
    serversRaw.map((srv) => {
      const activeJobs = srv.robots.filter(
        (r) =>
          r.operationalStatus === BotStatus.ACTIVE ||
          r.operationalStatus === BotStatus.PLANNED,
      );
      const botTimeline = buildServerBotTimeline(
        {
          serverKey: srv.ipAddress,
          serverId: srv.id,
          serverIp: srv.ipAddress,
          serverHostname: srv.hostname,
          serverDisplayName: srv.displayName,
        },
        srv.robots.map((r) =>
          toTimelineJobInput({
            ...r,
            server: srv,
          }),
        ),
        { includePlanned: true },
      );
      const capacity = evaluateServerCapacity(
        srv.ramGb,
        activeJobs.length,
        botTimeline.usedMinutes,
        tiers,
      );
      const evaluatedLicenses = srv.licenses.map((l) => ({
        ...l,
        eval: evaluateLicenseExpiry(l.expiryDate, today),
      }));

      return {
        ...srv,
        capacity,
        botTimeline,
        evaluatedLicenses,
      };
    }),
  );

  const licenses = licensesRaw.map((l) => ({
    ...l,
    eval: evaluateLicenseExpiry(l.expiryDate, today),
  }));

  const eligibleBotServers = sortServerNodes(
    serversRaw.filter((srv) => {
      if (srv.status !== NodeStatus.ACTIVE) return false;
      if (srv.role !== "ROBOT_UNATTENDED" && srv.role !== "ROBOT_ATTENDED") {
        return false;
      }
      const uipathLics = srv.licenses.filter((l) => l.vendor === "UiPath");
      if (uipathLics.length === 0) return true;
      return uipathLics.some(
        (l) => evaluateLicenseExpiry(l.expiryDate, today).status !== "Expired",
      );
    }),
  );

  const selectableBotLicenses = licenses
    .filter((l) => l.eval.status !== "Expired")
    .map((l) => ({
      id: l.id,
      licenseCode: l.licenseCode,
      vendor: l.vendor,
      licenseType: l.licenseType,
      serverId: l.serverId,
      serverHostname: l.server?.hostname ?? null,
    }));

  return {
    servers,
    licenses,
    sftpEndpoints,
    activePics,
    botProjects,
    eligibleBotServers,
    selectableBotLicenses,
  };
}

export async function getSyncAndSettingsData() {
  const [batches, conflicts, auditLogs, pics, users, projectsWithAliases, settingsRows] =
    await Promise.all([
      prisma.importBatch.findMany({
        orderBy: { createdAt: "desc" },
        take: 20,
      }),
      prisma.conflictReview.findMany({
        orderBy: [{ state: "asc" }, { createdAt: "desc" }],
        take: 50,
        include: { batch: { select: { fileName: true, createdAt: true } } },
      }),
      prisma.syncAuditLog.findMany({
        orderBy: { createdAt: "desc" },
        take: 60,
      }),
      prisma.pic.findMany({
        include: {
          aliases: { orderBy: { alias: "asc" } },
          _count: {
            select: {
              tasks: true,
              baselineTasks: true,
              ledProjects: true,
              timelines: true,
              servers: true,
            },
          },
        },
        orderBy: [{ isActive: "desc" }, { fullName: "asc" }],
      }),
      prisma.user.findMany({
        select: { id: true, username: true, fullName: true, role: true },
      }),
      prisma.project.findMany({
        orderBy: { projectCode: "asc" },
        select: {
          id: true,
          projectCode: true,
          projectName: true,
          aliases: { orderBy: { alias: "asc" } },
        },
      }),
      prisma.appSetting.findMany(),
    ]);

  const picNameById = new Map(pics.map((p) => [p.id, p.fullName]));
  const userNameById = new Map(
    users.map((u) => [u.id, `${u.fullName} (${u.role})`]),
  );
  const enrichedAudits = auditLogs.map((a) => ({
    ...a,
    actorName:
      a.changedById === LOCAL_ADMIN_ACTOR_ID
        ? LOCAL_ADMIN_DISPLAY_NAME
        : a.changedById
          ? (userNameById.get(a.changedById) ??
            picNameById.get(a.changedById) ??
            a.changedById)
          : a.source === "WEB"
            ? LOCAL_ADMIN_DISPLAY_NAME
            : "System / Excel",
  }));

  const settingsMap = new Map(settingsRows.map((r) => [r.key, r.value]));
  const phaseWeights = {
    ...DEFAULT_PHASE_WEIGHTS,
    ...((settingsMap.get("phase_weights") as Record<string, number> | undefined) ?? {}),
  };
  const capacityTiers =
    (settingsMap.get("capacity_tiers") as CapacityTier[] | undefined) ??
    DEFAULT_CAPACITY_TIERS;

  return {
    batches,
    conflicts,
    auditLogs: enrichedAudits,
    pics,
    projectsWithAliases,
    phaseWeights,
    capacityTiers,
  };
}

export interface FleetReportJobDto {
  robotId: string;
  robotName: string;
  projectId: string;
  projectCode: string;
  projectName: string;
  projectDescription: string | null;
  lifecycleStatus: LifecycleStatus;
  operationalStatus: BotStatus;
  scheduleFrequency: ScheduleFreq;
  scheduleText: string | null;
  timeSchedulerLabel: string;
  activeDays: string[];
  durationMinutes: number;
  hourlySlots: Record<number, string[]>;
  hasCollisionInHour: Record<number, boolean>;
}

export interface FleetReportServerDto {
  id: string;
  displayName: string;
  hostname: string;
  ipAddress: string;
  role: ServerRole;
  environment: Environment;
  status: NodeStatus;
  site: string | null;
  osVersion: string | null;
  uipathVersion: string | null;
  cpuCores: number | null;
  ramGb: number | null;
  storageGb: number | null;
  usedMinutes: number;
  freeMinutes: number;
  utilizationPct24h: number;
  freePct24h: number;
  scheduledBlockCount: number;
  forcedCollisionCount: number;
  scheduleSummary: string;
  jobs: FleetReportJobDto[];
}

export interface FleetReportsData {
  kpis: {
    robotsInInventory: number;
    unattendedCount: number;
    attendedCount: number;
    projectsWithActiveSchedule: number;
    projectsNoActiveSchedule: number;
    unusedRobots: number;
    totalProjectsEvaluated: number;
  };
  servers: FleetReportServerDto[];
}

export async function getFleetReportsData(
  filters: GlobalFilters & { role?: string },
): Promise<FleetReportsData> {
  const roleFilter =
    filters.role === ServerRole.ROBOT_UNATTENDED ||
    filters.role === ServerRole.ROBOT_ATTENDED
      ? filters.role
      : null;

  const [serversRaw, projectsRaw] = await Promise.all([
    prisma.serverNode.findMany({
      where: {
        role: roleFilter
          ? roleFilter
          : { in: [ServerRole.ROBOT_UNATTENDED, ServerRole.ROBOT_ATTENDED] },
        ...(filters.env ? { environment: filters.env } : {}),
        ...(filters.q
          ? {
              OR: [
                { hostname: { contains: filters.q } },
                { ipAddress: { contains: filters.q } },
                { displayName: { contains: filters.q } },
                {
                  robots: {
                    some: {
                      OR: [
                        { robotName: { contains: filters.q } },
                        { project: { projectName: { contains: filters.q } } },
                      ],
                    },
                  },
                },
              ],
            }
          : {}),
      },
      include: {
        robots: {
          include: {
            project: {
              select: {
                id: true,
                projectCode: true,
                projectName: true,
                description: true,
                lifecycleStatus: true,
                priority: true,
                businessUnit: true,
              },
            },
            runSlots: { orderBy: { startMinute: "asc" } },
          },
          orderBy: { robotName: "asc" },
        },
      },
      orderBy: [{ role: "asc" }, { displayName: "asc" }],
    }),
    prisma.project.findMany({
      where: {
        lifecycleStatus: { not: LifecycleStatus.RETIRED },
        ...(filters.unit ? { businessUnit: filters.unit } : {}),
        ...(filters.status ? { lifecycleStatus: filters.status } : {}),
      },
      include: {
        robots: {
          where: {
            ...(filters.env ? { server: { environment: filters.env } } : {}),
            ...(roleFilter ? { server: { role: roleFilter } } : {}),
          },
          include: { runSlots: true },
        },
      },
    }),
  ]);

  const servers: FleetReportServerDto[] = sortServerNodes(serversRaw).map((srv) => {
    const botTimeline = buildServerBotTimeline(
      {
        serverKey: srv.ipAddress,
        serverId: srv.id,
        serverIp: srv.ipAddress,
        serverHostname: srv.hostname,
        serverDisplayName: srv.displayName,
      },
      srv.robots.map((r) =>
        toTimelineJobInput({
          ...r,
          server: srv,
        }),
      ),
      { includePlanned: true },
    );

    const blocksByJob = new Map<string, typeof botTimeline.blocks>();
    for (const blk of botTimeline.blocks) {
      const list = blocksByJob.get(blk.jobId) ?? [];
      list.push(blk);
      blocksByJob.set(blk.jobId, list);
    }

    const jobs: FleetReportJobDto[] = srv.robots.map((r) => {
      const activeDays = Array.isArray(r.activeDays)
        ? (r.activeDays as string[])
        : ["ALL"];
      const jobBlocks = blocksByJob.get(r.id) ?? [];

      const hourlySlots: Record<number, string[]> = {};
      const hasCollisionInHour: Record<number, boolean> = {};

      if (jobBlocks.length > 0) {
        for (const blk of jobBlocks) {
          const hr = Math.min(23, Math.max(0, Math.floor(blk.effectiveStart / 60)));
          const label = formatMinuteWib(blk.effectiveStart);
          if (!hourlySlots[hr]) hourlySlots[hr] = [];
          if (!hourlySlots[hr].includes(label)) {
            hourlySlots[hr].push(label);
          }
          if (blk.isForcedCollision) {
            hasCollisionInHour[hr] = true;
          }
        }
      } else if (r.runSlots.length > 0) {
        for (const slot of r.runSlots) {
          const hr = Math.min(23, Math.max(0, Math.floor(slot.startMinute / 60)));
          const label = formatMinuteWib(slot.startMinute);
          if (!hourlySlots[hr]) hourlySlots[hr] = [];
          if (!hourlySlots[hr].includes(label)) {
            hourlySlots[hr].push(label);
          }
        }
      }

      const dayLabel =
        activeDays.includes("ALL") || activeDays.length === 0
          ? "Daily"
          : activeDays.join(", ");
      const timeSchedulerLabel =
        r.scheduleText?.trim() ||
        `${r.scheduleFrequency} • ${dayLabel} (${r.durationMinutes}m)`;

      return {
        robotId: r.id,
        robotName: r.robotName,
        projectId: r.project.id,
        projectCode: r.project.projectCode,
        projectName: r.project.projectName,
        projectDescription: r.project.description,
        lifecycleStatus: r.project.lifecycleStatus,
        operationalStatus: r.operationalStatus,
        scheduleFrequency: r.scheduleFrequency,
        scheduleText: r.scheduleText,
        timeSchedulerLabel,
        activeDays,
        durationMinutes: r.durationMinutes,
        hourlySlots,
        hasCollisionInHour,
      };
    });

    const scheduleSnippets = srv.robots
      .map((r) => r.scheduleText?.trim())
      .filter((s): s is string => Boolean(s))
      .slice(0, 2);
    const scheduleSummary =
      botTimeline.blocks.length === 0
        ? "Belum ada jadwal aktif (0% digunakan)"
        : scheduleSnippets.length > 0
          ? `${srv.robots.length} jobs • ${botTimeline.blocks.length} slot (${scheduleSnippets.join(" | ")})`
          : `${srv.robots.length} jobs • ${botTimeline.blocks.length} slot terjadwal (${botTimeline.usedMinutes}m / 1.440m)`;

    return {
      id: srv.id,
      displayName: srv.displayName,
      hostname: srv.hostname,
      ipAddress: srv.ipAddress,
      role: srv.role,
      environment: srv.environment,
      status: srv.status,
      site: srv.site,
      osVersion: srv.osVersion,
      uipathVersion: srv.uipathVersion,
      cpuCores: srv.cpuCores,
      ramGb: srv.ramGb,
      storageGb: srv.storageGb,
      usedMinutes: botTimeline.usedMinutes,
      freeMinutes: botTimeline.freeMinutes,
      utilizationPct24h: botTimeline.utilizationPct24h,
      freePct24h: botTimeline.freePct24h,
      scheduledBlockCount: botTimeline.blocks.length,
      forcedCollisionCount: botTimeline.forcedCollisions.length,
      scheduleSummary,
      jobs,
    };
  });

  const activeInventory = servers.filter((s) => s.status === NodeStatus.ACTIVE);
  const unattendedCount = activeInventory.filter(
    (s) => s.role === ServerRole.ROBOT_UNATTENDED,
  ).length;
  const attendedCount = activeInventory.filter(
    (s) => s.role === ServerRole.ROBOT_ATTENDED,
  ).length;
  const unusedRobots = activeInventory.filter(
    (s) => s.usedMinutes === 0 || s.utilizationPct24h === 0,
  ).length;

  const projectsWithActiveSchedule = projectsRaw.filter((p) =>
    p.robots.some(
      (r) =>
        r.operationalStatus === BotStatus.ACTIVE &&
        (r.runSlots.length > 0 ||
          (r.scheduleFrequency === ScheduleFreq.INTERVAL &&
            (r.intervalMinutes ?? 0) >= 5)),
    ),
  ).length;
  const projectsNoActiveSchedule = Math.max(
    0,
    projectsRaw.length - projectsWithActiveSchedule,
  );

  return {
    kpis: {
      robotsInInventory: activeInventory.length,
      unattendedCount,
      attendedCount,
      projectsWithActiveSchedule,
      projectsNoActiveSchedule,
      unusedRobots,
      totalProjectsEvaluated: projectsRaw.length,
    },
    servers,
  };
}
