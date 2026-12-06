import { LifecycleStatus, PrismaClient, TaskStatus } from "@prisma/client";
import { LIFECYCLE_META } from "@/lib/tokens";
import { daysBetween, todayUtc, toIsoDate } from "../excel/normalize/dates";

export interface WeeklyDigestData {
  generatedDate: string;
  windowStart: string;
  windowEnd: string;
  phaseTransitions: Array<{
    projectCode: string;
    projectName: string;
    fromStatus: string;
    toStatus: string;
    changedAt: string;
  }>;
  blockedTasks: Array<{
    projectCode: string;
    projectName: string;
    taskTitle: string;
    picName: string;
    blockerNotes: string | null;
    dueDate: string | null;
  }>;
  upcomingGoLives: Array<{
    projectCode: string;
    projectName: string;
    lifecycleStatus: LifecycleStatus;
    leadPicName: string;
    targetDate: string;
    daysRemaining: number;
  }>;
  activeSummary: {
    totalProjects: number;
    liveProjects: number;
    inFlightProjects: number;
    totalTasks: number;
    doneTasks: number;
    blockedCount: number;
  };
}

/**
 * Skill rpa-reporting-export §2.2:
 * Weekly PIC & Project Status Digest:
 *  - Projects transitioning lifecycle phases in the past 7 days (from SyncAuditLog)
 *  - Tasks in Blocked status (or scheduleWarning) with responsible PIC
 *  - Scheduled Go-Live targets within the next 14 days
 */
export async function buildWeeklyDigestData(
  prisma: PrismaClient,
  referenceDate: Date = todayUtc(),
): Promise<WeeklyDigestData> {
  const sevenDaysAgo = new Date(referenceDate.getTime() - 7 * 86_400_000);

  const [projects, tasks, recentProjectAudits] = await Promise.all([
    prisma.project.findMany({
      include: { leadPic: true },
      orderBy: { projectCode: "asc" },
    }),
    prisma.toDoTask.findMany({
      include: {
        project: { select: { projectCode: true, projectName: true } },
        pic: { select: { fullName: true } },
      },
      orderBy: [{ dueDate: "asc" }, { taskTitle: "asc" }],
    }),
    prisma.syncAuditLog.findMany({
      where: {
        entityType: "Project",
        createdAt: { gte: sevenDaysAgo },
      },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  const projById = new Map(projects.map((p) => [p.id, p]));
  const phaseTransitions: WeeklyDigestData["phaseTransitions"] = [];

  for (const log of recentProjectAudits) {
    if (!log.diffPayload || typeof log.diffPayload !== "object") continue;
    const diff = log.diffPayload as Record<string, unknown>;
    if (Array.isArray(diff.lifecycleStatus) && diff.lifecycleStatus.length === 2) {
      const p = projById.get(log.entityId);
      if (!p) continue;
      const [fromRaw, toRaw] = diff.lifecycleStatus as [string, string];
      phaseTransitions.push({
        projectCode: p.projectCode,
        projectName: p.projectName,
        fromStatus:
          LIFECYCLE_META[fromRaw as LifecycleStatus]?.label ?? String(fromRaw),
        toStatus:
          LIFECYCLE_META[toRaw as LifecycleStatus]?.label ?? String(toRaw),
        changedAt: log.createdAt.toISOString().slice(0, 10),
      });
    }
  }

  const blockedTasks = tasks
    .filter((t) => t.status === TaskStatus.BLOCKED || t.scheduleWarning)
    .map((t) => ({
      projectCode: t.project.projectCode,
      projectName: t.project.projectName,
      taskTitle: t.taskTitle,
      picName: t.pic?.fullName ?? "Unassigned",
      blockerNotes:
        t.blockerNotes ??
        (t.scheduleWarning ? "Schedule overrun past locked phase end date" : t.lastActivity),
      dueDate: toIsoDate(t.dueDate),
    }));

  const upcomingGoLives = projects
    .filter((p) => {
      if (
        p.lifecycleStatus === LifecycleStatus.LIVE ||
        p.lifecycleStatus === LifecycleStatus.RETIRED ||
        !p.targetGoLiveDate
      ) {
        return false;
      }
      const d = daysBetween(referenceDate, p.targetGoLiveDate);
      return d >= 0 && d <= 14;
    })
    .map((p) => ({
      projectCode: p.projectCode,
      projectName: p.projectName,
      lifecycleStatus: p.lifecycleStatus,
      leadPicName: p.leadPic?.fullName ?? "Unassigned",
      targetDate: toIsoDate(p.targetGoLiveDate)!,
      daysRemaining: daysBetween(referenceDate, p.targetGoLiveDate!),
    }))
    .sort((a, b) => a.daysRemaining - b.daysRemaining);

  return {
    generatedDate: toIsoDate(referenceDate)!,
    windowStart: toIsoDate(sevenDaysAgo)!,
    windowEnd: toIsoDate(referenceDate)!,
    phaseTransitions,
    blockedTasks,
    upcomingGoLives,
    activeSummary: {
      totalProjects: projects.length,
      liveProjects: projects.filter((p) => p.lifecycleStatus === "LIVE").length,
      inFlightProjects: projects.filter(
        (p) =>
          p.lifecycleStatus !== "LIVE" &&
          p.lifecycleStatus !== "RETIRED" &&
          p.lifecycleStatus !== "NOT_STARTED",
      ).length,
      totalTasks: tasks.length,
      doneTasks: tasks.filter(
        (t) => t.status === TaskStatus.DONE || t.progressPct >= 100,
      ).length,
      blockedCount: blockedTasks.length,
    },
  };
}

export function renderWeeklyDigestMarkdown(data: WeeklyDigestData): string {
  const lines: string[] = [
    `# Weekly RPA PIC & Project Status Digest`,
    `> Period: **${data.windowStart}** to **${data.windowEnd}** (Generated ${data.generatedDate})`,
    ``,
    `## 1. Portfolio Summary`,
    `- **Total Projects:** ${data.activeSummary.totalProjects} (${data.activeSummary.liveProjects} Live, ${data.activeSummary.inFlightProjects} In-Flight)`,
    `- **PIC Tasks:** ${data.activeSummary.doneTasks} / ${data.activeSummary.totalTasks} Completed`,
    `- **Blocked / Schedule Alerts:** ${data.activeSummary.blockedCount}`,
    ``,
    `## 2. Phase Transitions (Last 7 Days)`,
  ];

  if (data.phaseTransitions.length === 0) {
    lines.push(`_No lifecycle phase transitions recorded in the last 7 days._`);
  } else {
    lines.push(`| Code | Project | From | To | Date |`);
    lines.push(`|---|---|---|---|---|`);
    for (const tr of data.phaseTransitions) {
      lines.push(
        `| ${tr.projectCode} | ${tr.projectName} | ${tr.fromStatus} | **${tr.toStatus}** | ${tr.changedAt} |`,
      );
    }
  }

  lines.push(``, `## 3. Blocked & At-Risk Tasks`);
  if (data.blockedTasks.length === 0) {
    lines.push(`_Zero blocked tasks._`);
  } else {
    lines.push(`| Project | Task | Responsible PIC | Target | Notes |`);
    lines.push(`|---|---|---|---|---|`);
    for (const b of data.blockedTasks) {
      lines.push(
        `| ${b.projectCode} | ${b.taskTitle} | ${b.picName} | ${b.dueDate ?? "—"} | ${(b.blockerNotes ?? "—").replace(/\n/g, " ")} |`,
      );
    }
  }

  lines.push(``, `## 4. Upcoming Go-Live Schedule (Next 14 Days)`);
  if (data.upcomingGoLives.length === 0) {
    lines.push(`_No projects scheduled for Go-Live within the next 14 days._`);
  } else {
    lines.push(`| Code | Project | Stage | Lead PIC | Target Go-Live | Countdown |`);
    lines.push(`|---|---|---|---|---|---|`);
    for (const g of data.upcomingGoLives) {
      lines.push(
        `| ${g.projectCode} | ${g.projectName} | ${g.lifecycleStatus} | ${g.leadPicName} | ${g.targetDate} | H-${g.daysRemaining} |`,
      );
    }
  }

  return lines.join("\n") + "\n";
}
