import { BotStatus, Environment, Priority, PrismaClient } from "@prisma/client";
import { formatMinuteWib } from "@/lib/format";
import { ENV_LABELS } from "@/lib/tokens";
import {
  CapacityTier,
  DEFAULT_CAPACITY_TIERS,
  evaluateServerCapacity,
} from "../domain/capacity-guard/capacity";
import {
  detectScheduleCollisions,
  SchedulableRobot,
} from "../domain/capacity-guard/collision";
import {
  buildServerBotTimeline,
  TimelineJobInput,
} from "../domain/capacity-guard/robot-timeline";
import { evaluateLicenseExpiry } from "../domain/capacity-guard/license";
import { todayUtc, toIsoDate } from "../excel/normalize/dates";
import { DayCode } from "../excel/normalize/schedule";

export interface ComplianceReportData {
  generatedDate: string;
  serversByEnv: Array<{
    environment: Environment;
    environmentLabel: string;
    servers: Array<{
      displayName: string;
      hostname: string;
      ipAddress: string;
      role: string;
      cpuCores: number | null;
      ramGb: number | null;
      activeJobs: number;
      maxJobs: number;
      usedMinutes24h: number;
      freeMinutes24h: number;
      timeUtilizationPct: number;
      freeSlotLabels: string[];
      capacityLevel: string;
      status: string;
    }>;
  }>;
  licenseRenewals: {
    expired: ComplianceLicenseItem[];
    within30d: ComplianceLicenseItem[];
    within60d: ComplianceLicenseItem[];
    within90d: ComplianceLicenseItem[];
    unknownDates: ComplianceLicenseItem[];
  };
  liveCollisionCount: number;
}

export interface ComplianceLicenseItem {
  licenseCode: string;
  vendor: string;
  licenseType: string;
  hostname: string;
  ipAddress: string;
  account: string | null;
  expiryDate: string | null;
  daysRemaining: number | null;
  status: string;
}

/**
 * Skill rpa-reporting-export §2.3:
 * Infrastructure & License Compliance Report:
 *  - Server inventory grouped by environment + robot slot utilization per IP
 *  - License renewal schedule across Expired / 30 / 60 / 90 day horizons (+ Unknown UiPath)
 */
export async function buildComplianceReportData(
  prisma: PrismaClient,
  referenceDate: Date = todayUtc(),
): Promise<ComplianceReportData> {
  const tiersRow = await prisma.appSetting.findUnique({ where: { key: "capacity_tiers" } });
  const tiers = Array.isArray(tiersRow?.value)
    ? (tiersRow!.value as unknown as CapacityTier[])
    : DEFAULT_CAPACITY_TIERS;

  const [servers, licenses, allRobots] = await Promise.all([
    prisma.serverNode.findMany({
      include: {
        robots: { include: { project: true, runSlots: true } },
      },
      orderBy: [{ environment: "asc" }, { displayName: "asc" }],
    }),
    prisma.license.findMany({
      include: { server: true },
      orderBy: [{ expiryDate: "asc" }, { licenseCode: "asc" }],
    }),
    prisma.robot.findMany({
      include: { server: true, project: true, runSlots: true },
    }),
  ]);

  const toSched = (
    r: (typeof allRobots)[number],
    fallbackIp?: string,
    fallbackHost?: string,
  ): SchedulableRobot => ({
    id: r.id,
    robotName: r.robotName,
    projectId: r.projectId,
    projectCode: r.project?.projectCode,
    projectName: r.project?.projectName,
    projectPriority: r.project?.priority ?? Priority.MEDIUM,
    serverId: r.serverId,
    serverIp: r.server?.ipAddress ?? fallbackIp ?? null,
    serverHostname: r.server?.hostname ?? fallbackHost ?? null,
    operationalStatus: r.operationalStatus,
    scheduleFrequency: r.scheduleFrequency,
    activeDays: (Array.isArray(r.activeDays) ? r.activeDays : ["ALL"]) as DayCode[],
    monthDays: Array.isArray(r.monthDays) ? (r.monthDays as number[]) : null,
    intervalMinutes: r.intervalMinutes,
    windowStartMin: r.windowStartMin,
    windowEndMin: r.windowEndMin,
    durationMinutes: r.durationMinutes,
    runSlots: r.runSlots.map((s) => s.startMinute),
  });

  const liveCollisions = detectScheduleCollisions(
    allRobots.map((r) => toSched(r)),
    "LIVE",
  );

  const envOrder: Environment[] = [
    "PRODUCTION",
    "SIT_UAT",
    "DEVELOPMENT",
    "PC_LOCAL",
  ];
  const serversByEnv = envOrder.map((env) => {
    const group = servers.filter((s) => s.environment === env);
    return {
      environment: env,
      environmentLabel: ENV_LABELS[env],
      servers: group.map((srv) => {
        const activeJobs = srv.robots.filter(
          (r) =>
            r.operationalStatus === BotStatus.ACTIVE ||
            r.operationalStatus === BotStatus.PLANNED,
        );
        const tlJobs: TimelineJobInput[] = srv.robots.map((r) => ({
          id: r.id,
          robotName: r.robotName,
          projectId: r.projectId,
          projectCode: r.project?.projectCode ?? "PRJ",
          projectName: r.project?.projectName ?? r.robotName,
          projectPriority: r.project?.priority ?? Priority.MEDIUM,
          serverId: srv.id,
          serverIp: srv.ipAddress,
          serverHostname: srv.hostname,
          serverDisplayName: srv.displayName,
          operationalStatus: r.operationalStatus,
          scheduleFrequency: r.scheduleFrequency,
          activeDays: (Array.isArray(r.activeDays) ? r.activeDays : ["ALL"]) as DayCode[],
          monthDays: Array.isArray(r.monthDays) ? (r.monthDays as number[]) : null,
          intervalMinutes: r.intervalMinutes,
          windowStartMin: r.windowStartMin,
          windowEndMin: r.windowEndMin,
          durationMinutes: r.durationMinutes,
          runSlots: r.runSlots.map((s) => s.startMinute),
        }));
        const timeline = buildServerBotTimeline(
          {
            serverKey: srv.ipAddress,
            serverId: srv.id,
            serverIp: srv.ipAddress,
            serverHostname: srv.hostname,
            serverDisplayName: srv.displayName,
          },
          tlJobs,
          { includePlanned: true },
        );
        const cap = evaluateServerCapacity(
          srv.ramGb,
          activeJobs.length,
          timeline.usedMinutes,
          tiers,
        );
        return {
          displayName: srv.displayName,
          hostname: srv.hostname,
          ipAddress: srv.ipAddress,
          role: srv.role,
          cpuCores: srv.cpuCores,
          ramGb: srv.ramGb,
          activeJobs: cap.activeJobCount,
          maxJobs: cap.maxAllowedJobs,
          usedMinutes24h: timeline.usedMinutes,
          freeMinutes24h: timeline.freeMinutes,
          timeUtilizationPct: cap.timeUtilizationPct,
          freeSlotLabels: timeline.freeSlots
            .slice(0, 4)
            .map((fs) => `${formatMinuteWib(fs.startMin)}–${formatMinuteWib(fs.endMin)} (${fs.durationMinutes}m)`),
          capacityLevel: cap.level,
          status: srv.status,
        };
      }),
    };
  });

  const expired: ComplianceLicenseItem[] = [];
  const within30d: ComplianceLicenseItem[] = [];
  const within60d: ComplianceLicenseItem[] = [];
  const within90d: ComplianceLicenseItem[] = [];
  const unknownDates: ComplianceLicenseItem[] = [];

  for (const lic of licenses) {
    const ev = evaluateLicenseExpiry(lic.expiryDate, referenceDate);
    const item: ComplianceLicenseItem = {
      licenseCode: lic.licenseCode,
      vendor: lic.vendor,
      licenseType: lic.licenseType,
      hostname: lic.server?.hostname ?? lic.targetHost ?? "—",
      ipAddress: lic.server?.ipAddress ?? lic.targetIp ?? "—",
      account: lic.account,
      expiryDate: toIsoDate(lic.expiryDate),
      daysRemaining: ev.daysRemaining,
      status: ev.status,
    };

    if (ev.daysRemaining === null) unknownDates.push(item);
    else if (ev.daysRemaining <= 0) expired.push(item);
    else if (ev.daysRemaining <= 30) within30d.push(item);
    else if (ev.daysRemaining <= 60) within60d.push(item);
    else if (ev.daysRemaining <= 90) within90d.push(item);
  }

  return {
    generatedDate: toIsoDate(referenceDate)!,
    serversByEnv,
    licenseRenewals: {
      expired,
      within30d,
      within60d,
      within90d,
      unknownDates,
    },
    liveCollisionCount: liveCollisions.length,
  };
}

export function renderComplianceMarkdown(data: ComplianceReportData): string {
  const lines: string[] = [
    `# Infrastructure & License Compliance Report`,
    `> Generated: **${data.generatedDate}** • Live Bot Collisions: **${data.liveCollisionCount}**`,
    ``,
    `## 1. Server Inventory & Slot Utilization by Environment`,
  ];

  for (const grp of data.serversByEnv) {
    if (grp.servers.length === 0) continue;
    lines.push(``, `### ${grp.environmentLabel} (${grp.servers.length} nodes)`);
    lines.push(`| Display Name | Hostname | IP | Role | Specs | Jobs / Max | 24h Used / Free | Util % | Capacity |`);
    lines.push(`|---|---|---|---|---|---|---|---|---|`);
    for (const s of grp.servers) {
      lines.push(
        `| ${s.displayName} | ${s.hostname} | ${s.ipAddress} | ${s.role} | ${s.cpuCores ?? "—"}C / ${s.ramGb ?? "—"}G | ${s.activeJobs}/${s.maxJobs} | ${s.usedMinutes24h}m / ${s.freeMinutes24h}m | ${s.timeUtilizationPct}% | ${s.capacityLevel} |`,
      );
    }
  }

  lines.push(``, `## 2. License Renewal Horizon (Expired / 30 / 60 / 90 Days)`);
  const buckets: Array<[string, ComplianceLicenseItem[]]> = [
    ["Expired (Immediate Action)", data.licenseRenewals.expired],
    ["Expiring in 1–30 Days", data.licenseRenewals.within30d],
    ["Expiring in 31–60 Days", data.licenseRenewals.within60d],
    ["Expiring in 61–90 Days", data.licenseRenewals.within90d],
    ["Unset Expiry Date (UiPath)", data.licenseRenewals.unknownDates],
  ];

  for (const [title, items] of buckets) {
    lines.push(``, `### ${title} (${items.length})`);
    if (items.length === 0) {
      lines.push(`_None._`);
      continue;
    }
    lines.push(`| License Code | Vendor | Type | Host | IP | Expiry | Status |`);
    lines.push(`|---|---|---|---|---|---|---|`);
    for (const it of items) {
      lines.push(
        `| ${it.licenseCode} | ${it.vendor} | ${it.licenseType} | ${it.hostname} | ${it.ipAddress} | ${it.expiryDate ?? "Unset"} | ${it.status} |`,
      );
    }
  }

  return lines.join("\n") + "\n";
}
