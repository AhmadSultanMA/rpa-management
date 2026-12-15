import { BotStatus, LifecycleStatus, ServerRole } from "@prisma/client";
import * as XLSX from "xlsx";
import { BOT_STATUS_META, ENV_LABELS, LIFECYCLE_META } from "@/lib/tokens";
import type { FleetReportsData } from "../services/queries";

/** 24-hour display order matching Robot Automation Schedule (01:00..23:00, 00:00) */
export const SCHEDULE_HOURS_ORDER = [
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21,
  22, 23, 0,
] as const;

export function formatScheduleLifecycleLabel(status: LifecycleStatus): string {
  if (status === "SIT_UAT") return "SIT-UAT";
  if (status === "LIVE") return "Live";
  return LIFECYCLE_META[status]?.label ?? status;
}

export function formatScheduleBotStatusLabel(status: BotStatus): string {
  if (status === "ACTIVE") return "Active";
  return BOT_STATUS_META[status]?.label ?? status;
}

export function formatRoleShort(role: ServerRole): string {
  if (role === ServerRole.ROBOT_UNATTENDED) return "UNATTENDED";
  if (role === ServerRole.ROBOT_ATTENDED) return "ATTENDED";
  return role;
}

export function generateFleetUtilizationWorkbook(
  data: FleetReportsData,
): Buffer {
  const wb = XLSX.utils.book_new();

  const kpiRows = [
    {
      Metric: "Robots in Inventory (Active)",
      Value: data.kpis.robotsInInventory,
      Detail: `Unattended: ${data.kpis.unattendedCount}, Attended: ${data.kpis.attendedCount}`,
    },
    {
      Metric: "Project with Active Schedule",
      Value: data.kpis.projectsWithActiveSchedule,
      Detail: `Dari ${data.kpis.totalProjectsEvaluated} project non-retired`,
    },
    {
      Metric: "Project No Active Schedule",
      Value: data.kpis.projectsNoActiveSchedule,
      Detail: "Belum memiliki jadwal robot aktif",
    },
    {
      Metric: "Unused Robot (0% Utilization)",
      Value: data.kpis.unusedRobots,
      Detail: "Server robot aktif dengan 0 menit terpakai / 1.440m",
    },
  ];
  const wsKpi = XLSX.utils.json_to_sheet(kpiRows);
  wsKpi["!cols"] = [{ wch: 32 }, { wch: 12 }, { wch: 48 }];
  XLSX.utils.book_append_sheet(wb, wsKpi, "Summary KPI");

  const utilRows = data.servers.map((srv, idx) => ({
    No: idx + 1,
    "Server / Display Name": srv.displayName,
    Hostname: srv.hostname,
    Role: formatRoleShort(srv.role),
    "IP Address": srv.ipAddress,
    Environment: ENV_LABELS[srv.environment] ?? srv.environment,
    Status: srv.status,
    "CPU Cores": srv.cpuCores ?? "—",
    "RAM (GB)": srv.ramGb ?? "—",
    "Storage (GB)": srv.storageGb ?? "—",
    "OS Version": srv.osVersion ?? "—",
    "UiPath Version": srv.uipathVersion ?? "—",
    "Used (min)": srv.usedMinutes,
    "USED %": `${srv.utilizationPct24h}%`,
    "Unused (min)": srv.freeMinutes,
    "UNUSED %": `${srv.freePct24h}%`,
    "Jobs Count": srv.jobs.length,
    "Scheduled Blocks": srv.scheduledBlockCount,
    "Schedule Summary": srv.scheduleSummary,
  }));

  const wsUtil = XLSX.utils.json_to_sheet(
    utilRows.length > 0
      ? utilRows
      : [
          {
            No: "",
            "Server / Display Name": "Tidak ada server robot sesuai filter",
          },
        ],
  );
  wsUtil["!cols"] = [
    { wch: 5 },
    { wch: 20 },
    { wch: 18 },
    { wch: 14 },
    { wch: 16 },
    { wch: 14 },
    { wch: 12 },
    { wch: 10 },
    { wch: 10 },
    { wch: 12 },
    { wch: 22 },
    { wch: 16 },
    { wch: 12 },
    { wch: 10 },
    { wch: 12 },
    { wch: 10 },
    { wch: 10 },
    { wch: 16 },
    { wch: 48 },
  ];
  XLSX.utils.book_append_sheet(wb, wsUtil, "Utilisasi RPA");

  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

export function generateFleetScheduleWorkbook(data: FleetReportsData): Buffer {
  const wb = XLSX.utils.book_new();
  const rows: Array<Record<string, string | number>> = [];

  for (const srv of data.servers) {
    const serverGroup = `${srv.displayName} ${formatRoleShort(srv.role)} (${srv.ipAddress})`;
    if (srv.jobs.length === 0) {
      const emptyRow: Record<string, string | number> = {
        "Server Group": serverGroup,
        "Project Code": "—",
        "Task Name": "Belum ada project/usecase terjadwal",
        Description: "—",
        "Time Scheduler": "—",
      };
      for (const h of SCHEDULE_HOURS_ORDER) {
        emptyRow[`${String(h).padStart(2, "0")}:00`] = "";
      }
      rows.push(emptyRow);
      continue;
    }

    for (const job of srv.jobs) {
      const lifecycleLabel = formatScheduleLifecycleLabel(job.lifecycleStatus);
      const botStatusLabel = formatScheduleBotStatusLabel(job.operationalStatus);
      const row: Record<string, string | number> = {
        "Server Group": serverGroup,
        "Project Code": job.projectCode,
        "Task Name": `${job.projectName} [${lifecycleLabel} • ${botStatusLabel}]`,
        Description: job.projectDescription?.trim() || "—",
        "Time Scheduler": job.timeSchedulerLabel,
      };
      for (const h of SCHEDULE_HOURS_ORDER) {
        const col = `${String(h).padStart(2, "0")}:00`;
        row[col] = (job.hourlySlots[h] ?? []).join(", ");
      }
      rows.push(row);
    }
  }

  const ws = XLSX.utils.json_to_sheet(
    rows.length > 0
      ? rows
      : [{ "Server Group": "Tidak ada jadwal robot sesuai filter" }],
  );
  ws["!cols"] = [
    { wch: 36 },
    { wch: 12 },
    { wch: 44 },
    { wch: 48 },
    { wch: 38 },
    ...SCHEDULE_HOURS_ORDER.map(() => ({ wch: 10 })),
  ];
  XLSX.utils.book_append_sheet(wb, ws, "Robot Automation Schedule");

  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}
