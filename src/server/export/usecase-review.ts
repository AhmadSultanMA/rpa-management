import { BotStatus, LifecycleStatus, PrismaClient, Priority } from "@prisma/client";
import * as XLSX from "xlsx";
import { GlobalFilters } from "@/lib/filters";
import { formatMinuteWib } from "@/lib/format";
import { LIFECYCLE_META } from "@/lib/tokens";
import {
  buildFleetBotTimelines,
  TimelineJobInput,
} from "../domain/capacity-guard/robot-timeline";
import { DayCode } from "../excel/normalize/schedule";
import { buildProjectWhere } from "../services/queries";

export interface UsecaseReviewRow {
  id: string;
  projectCode: string;
  projectName: string;
  businessUnit: string;
  leadPicName: string;
  picIdgName: string | null;
  status: LifecycleStatus;
  statusLabel: string;
  overallProgress: number;
  priority: Priority;
  robotNames: string[];
  robotLabel: string;
  robotDescription: string;
  businessImpact: {
    costEfficiencyBefore: string;
    costEfficiencyAfter: string;
    productivityBefore: string;
    productivityAfter: string;
    processBefore: string;
    processAfter: string;
    qualityRiskBefore: string;
    qualityRiskAfter: string;
  };
  timelineSummary: string;
  timelineLines: string[];
}

export function chunkUsecasePages<T>(items: T[], pageSize = 4): T[][] {
  if (items.length === 0) return [];
  const size = Math.max(1, pageSize);
  const pages: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    pages.push(items.slice(i, i + size));
  }
  return pages;
}

export async function buildUsecaseReviewRows(
  prisma: PrismaClient,
  options: {
    filters?: GlobalFilters;
    ids?: string[];
    excludeRetired?: boolean;
  } = {},
): Promise<UsecaseReviewRow[]> {
  const ids = (options.ids ?? []).filter((id) => id.trim().length > 0);
  const filters = options.filters ?? {};
  const where =
    ids.length > 0
      ? { id: { in: ids } }
      : options.excludeRetired
        ? {
            AND: [
              buildProjectWhere(filters),
              { lifecycleStatus: { not: LifecycleStatus.RETIRED } },
            ],
          }
        : buildProjectWhere(filters);

  const [projects, allRobots] = await Promise.all([
    prisma.project.findMany({
      where,
      include: {
        leadPic: true,
        robots: {
          include: { server: true, runSlots: { orderBy: { startMinute: "asc" } } },
          orderBy: { robotName: "asc" },
        },
      },
      orderBy: [{ isUnregistered: "asc" }, { projectCode: "asc" }],
    }),
    prisma.robot.findMany({
      include: {
        project: {
          select: {
            id: true,
            projectCode: true,
            projectName: true,
            priority: true,
          },
        },
        server: {
          select: {
            id: true,
            ipAddress: true,
            hostname: true,
            displayName: true,
          },
        },
        runSlots: { orderBy: { startMinute: "asc" } },
      },
    }),
  ]);

  // Run unified FIFO 24h timeline engine across fleet so each project robot's timeline reflects FIFO placement
  const timelineInputs: TimelineJobInput[] = allRobots.map((r) => ({
    id: r.id,
    robotName: r.robotName,
    projectId: r.projectId,
    projectCode: r.project.projectCode,
    projectName: r.project.projectName,
    projectPriority: r.project.priority,
    serverId: r.serverId,
    serverIp: r.server?.ipAddress ?? null,
    serverHostname: r.server?.hostname ?? null,
    serverDisplayName: r.server?.displayName ?? null,
    operationalStatus: r.operationalStatus,
    scheduleFrequency: r.scheduleFrequency,
    activeDays: ((Array.isArray(r.activeDays) && r.activeDays.length > 0
      ? r.activeDays
      : ["ALL"]) as unknown) as DayCode[],
    monthDays: Array.isArray(r.monthDays) ? (r.monthDays as number[]) : null,
    intervalMinutes: r.intervalMinutes,
    windowStartMin: r.windowStartMin,
    windowEndMin: r.windowEndMin,
    durationMinutes: r.durationMinutes,
    runSlots: r.runSlots.map((s) => s.startMinute),
    scheduleText: r.scheduleText,
  }));

  const fleetTimelines = buildFleetBotTimelines(timelineInputs, {
    includePlanned: true,
  });

  const blocksByRobotId = new Map<
    string,
    Array<{
      effectiveStart: number;
      effectiveEnd: number;
      durationMinutes: number;
      isForcedCollision: boolean;
      visualState: string;
    }>
  >();
  for (const tl of fleetTimelines) {
    for (const blk of tl.blocks) {
      const list = blocksByRobotId.get(blk.jobId) ?? [];
      list.push({
        effectiveStart: blk.effectiveStart,
        effectiveEnd: blk.effectiveEnd,
        durationMinutes: blk.durationMinutes,
        isForcedCollision: blk.isForcedCollision,
        visualState: blk.visualState,
      });
      blocksByRobotId.set(blk.jobId, list);
    }
  }

  return projects.map((p) => {
    const robotNames = p.robots.map((r) =>
      r.server?.ipAddress ? `${r.robotName} (${r.server.ipAddress})` : r.robotName,
    );
    const robotLabel =
      robotNames.length > 0 ? robotNames.join("\n") : "Belum ada robot";

    const robotNotes = p.robots
      .map((r) => r.notes?.trim())
      .filter((n): n is string => Boolean(n));
    const robotDescription =
      p.description?.trim() ||
      (robotNotes.length > 0 ? robotNotes.join("; ") : "—");

    const timelineLines: string[] = [];
    for (const r of p.robots) {
      const blocks = blocksByRobotId.get(r.id) ?? [];
      if (blocks.length > 0) {
        const slotsStr = blocks
          .slice(0, 6)
          .map(
            (b) =>
              `${formatMinuteWib(b.effectiveStart)}–${formatMinuteWib(b.effectiveEnd)} (${b.durationMinutes}m${b.isForcedCollision ? "!" : ""})`,
          )
          .join(", ");
        const extra = blocks.length > 6 ? ` (+${blocks.length - 6} lagi)` : "";
        timelineLines.push(
          `${r.robotName} [${r.scheduleFrequency}]: ${slotsStr}${extra} WIB`,
        );
      } else {
        const fallback =
          r.scheduleText?.trim() ||
          `${r.scheduleFrequency} • ${r.durationMinutes}m (${r.operationalStatus === BotStatus.INACTIVE ? "Inactive" : "Unscheduled"})`;
        timelineLines.push(`${r.robotName}: ${fallback}`);
      }
    }
    if (timelineLines.length === 0) {
      timelineLines.push("Belum ada jadwal robot");
    }

    return {
      id: p.id,
      projectCode: p.projectCode,
      projectName: p.projectName,
      businessUnit: p.businessUnit ?? "—",
      leadPicName: p.leadPic?.fullName ?? "Unassigned",
      picIdgName: p.picIdgName,
      status: p.lifecycleStatus,
      statusLabel: LIFECYCLE_META[p.lifecycleStatus]?.label ?? p.lifecycleStatus,
      overallProgress: p.overallProgress,
      priority: p.priority,
      robotNames,
      robotLabel,
      robotDescription,
      businessImpact: {
        costEfficiencyBefore: p.costEfficiencyBefore?.trim() || "—",
        costEfficiencyAfter: p.costEfficiencyAfter?.trim() || "—",
        productivityBefore: p.productivityBefore?.trim() || "—",
        productivityAfter: p.productivityAfter?.trim() || "—",
        processBefore: p.processBefore?.trim() || "—",
        processAfter: p.processAfter?.trim() || "—",
        qualityRiskBefore: p.qualityRiskBefore?.trim() || "—",
        qualityRiskAfter: p.qualityRiskAfter?.trim() || "—",
      },
      timelineSummary: timelineLines.join("\n"),
      timelineLines,
    };
  });
}

export function generateUsecaseReviewWorkbook(
  rows: UsecaseReviewRow[],
): Buffer {
  const wb = XLSX.utils.book_new();
  const sheetRows = rows.map((row, idx) => ({
    No: idx + 1,
    "Project Code": row.projectCode,
    "Usecase / Project": row.projectName,
    "Business Unit": row.businessUnit,
    PIC: row.leadPicName,
    Robot: row.robotLabel,
    "Deskripsi Robot": row.robotDescription,
    Status: `${row.statusLabel} (${row.overallProgress}%)`,
    "Cost Efficiency (Before)": row.businessImpact.costEfficiencyBefore,
    "Cost Efficiency (After)": row.businessImpact.costEfficiencyAfter,
    "Productivity (Before)": row.businessImpact.productivityBefore,
    "Productivity (After)": row.businessImpact.productivityAfter,
    "Process (Before)": row.businessImpact.processBefore,
    "Process (After)": row.businessImpact.processAfter,
    "Quality Risk (Before)": row.businessImpact.qualityRiskBefore,
    "Quality Risk (After)": row.businessImpact.qualityRiskAfter,
    "Timeline Robot": row.timelineSummary,
  }));

  const ws = XLSX.utils.json_to_sheet(
    sheetRows.length > 0
      ? sheetRows
      : [
          {
            No: "",
            "Project Code": "",
            "Usecase / Project": "Tidak ada usecase sesuai filter",
            "Business Unit": "",
            PIC: "",
            Robot: "",
            "Deskripsi Robot": "",
            Status: "",
            "Cost Efficiency (Before)": "",
            "Cost Efficiency (After)": "",
            "Productivity (Before)": "",
            "Productivity (After)": "",
            "Process (Before)": "",
            "Process (After)": "",
            "Quality Risk (Before)": "",
            "Quality Risk (After)": "",
            "Timeline Robot": "",
          },
        ],
  );
  ws["!cols"] = [
    { wch: 5 },
    { wch: 12 },
    { wch: 36 },
    { wch: 14 },
    { wch: 24 },
    { wch: 32 },
    { wch: 36 },
    { wch: 22 },
    { wch: 28 },
    { wch: 28 },
    { wch: 28 },
    { wch: 28 },
    { wch: 28 },
    { wch: 28 },
    { wch: 28 },
    { wch: 28 },
    { wch: 42 },
  ];

  XLSX.utils.book_append_sheet(wb, ws, "Usecase Review");
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}
