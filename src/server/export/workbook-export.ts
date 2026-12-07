import { BotStatus, PrismaClient, TaskStatus } from "@prisma/client";
import * as XLSX from "xlsx";
import { formatMinuteWib } from "@/lib/format";
import {
  detectScheduleCollisions,
  SchedulableRobot,
} from "../domain/capacity-guard/collision";
import { evaluateLicenseExpiry } from "../domain/capacity-guard/license";
import { computePicDailyWorkload } from "../domain/sync-reconciler/workload";
import { todayUtc, toIsoDate } from "../excel/normalize/dates";
import { DayCode } from "../excel/normalize/schedule";

/**
 * Skill rpa-reporting-export §2.1:
 * Full Workbook Snapshot (.xlsx Round-Trip Export) producing:
 *   1. Manage RPA
 *   2. Ongoing Timeline
 *   3. To Do List RPA
 *   4. Manage Robot
 *   5. IP RPA
 *   6. Executive Summary & Alerts
 * Sheets 1–5 carry a hidden column A (`System_Record_ID`) so re-importing via /sync
 * matches existing records by primary key without creating duplicates.
 */
export async function generateFullWorkbookSnapshot(
  prisma: PrismaClient,
  referenceDate: Date = todayUtc(),
): Promise<Buffer> {
  const [projects, tasks, robots, servers, licenses, pics] = await Promise.all([
    prisma.project.findMany({
      include: { leadPic: true },
      orderBy: [{ isUnregistered: "asc" }, { projectCode: "asc" }],
    }),
    prisma.toDoTask.findMany({
      include: {
        project: { select: { projectCode: true, projectName: true } },
        pic: { select: { id: true, fullName: true } },
      },
      orderBy: [{ startDate: "asc" }, { createdAt: "asc" }],
    }),
    prisma.robot.findMany({
      include: {
        project: { select: { id: true, projectCode: true, projectName: true, priority: true } },
        server: true,
        runSlots: { orderBy: { startMinute: "asc" } },
      },
      orderBy: [{ server: { ipAddress: "asc" } }, { robotName: "asc" }],
    }),
    prisma.serverNode.findMany({
      include: { licenses: true },
      orderBy: [{ role: "asc" }, { displayName: "asc" }],
    }),
    prisma.license.findMany({
      include: { server: true },
      orderBy: [{ vendor: "asc" }, { licenseCode: "asc" }],
    }),
    prisma.pic.findMany({ where: { isActive: true }, orderBy: { fullName: "asc" } }),
  ]);

  const wb = XLSX.utils.book_new();

  // ── Sheet 1: Manage RPA ──
  const manageRpaRows: unknown[][] = [
    [
      "System_Record_ID",
      "Project_Code",
      "Project_Name",
      "Business_Unit",
      "Lifecycle_Status",
      "Priority",
      "Lead_PIC",
      "PIC_IDG",
      "PIC_PMO",
      "PIC_PM",
      "Start_Date",
      "End_Date",
      "Target_Go_Live",
      "Overall_Progress_Pct",
      "Package_Version",
      "Project_Ref_Code",
      "Is_Unregistered",
      "Description",
      "Progress_Note",
    ],
    ...projects.map((p) => [
      p.id,
      p.projectCode,
      p.projectName,
      p.businessUnit ?? "",
      p.lifecycleStatus,
      p.priority,
      p.leadPic?.fullName ?? "",
      p.picIdgName ?? "",
      p.picPmoName ?? "",
      p.picPmName ?? "",
      toIsoDate(p.startDate) ?? "",
      toIsoDate(p.endDate) ?? "",
      toIsoDate(p.targetGoLiveDate) ?? "",
      p.overallProgress,
      p.packageVersion ?? "",
      p.projectRefCode ?? "",
      p.isUnregistered ? "YES" : "NO",
      p.description ?? "",
      p.progressNote ?? "",
    ]),
  ];
  const wsManageRpa = XLSX.utils.aoa_to_sheet(manageRpaRows);
  wsManageRpa["!cols"] = [
    { hidden: true, wch: 26 },
    { wch: 11 },
    { wch: 44 },
    { wch: 14 },
    { wch: 16 },
    { wch: 12 },
    { wch: 24 },
    { wch: 18 },
    { wch: 20 },
    { wch: 20 },
    { wch: 12 },
    { wch: 12 },
    { wch: 14 },
    { wch: 10 },
    { wch: 16 },
    { wch: 14 },
    { wch: 12 },
    { wch: 40 },
    { wch: 36 },
  ];
  XLSX.utils.book_append_sheet(wb, wsManageRpa, "Manage RPA");

  // ── Sheet 2: Ongoing Timeline (Dynamic Schedule Matrix View) ──
  const timelineRows: unknown[][] = [
    [
      "System_Record_ID",
      "PIC_Name",
      "Project_Code",
      "Project_Name",
      "Task_Title",
      "Start_Date",
      "Due_Date",
      "Progress_Pct",
      "Task_Status",
      "Is_Rebaselined",
      "Baseline_Start",
      "Baseline_End",
      "Schedule_Warning",
    ],
    ...tasks
      .slice()
      .sort((a, b) =>
        (a.pic?.fullName ?? "ZZZ").localeCompare(b.pic?.fullName ?? "ZZZ"),
      )
      .map((t) => [
        t.id,
        t.pic?.fullName ?? "Unassigned",
        t.project.projectCode,
        t.project.projectName,
        t.taskTitle,
        toIsoDate(t.startDate) ?? "",
        toIsoDate(t.dueDate) ?? "",
        t.progressPct,
        t.status,
        t.isRebaselined ? "YES" : "NO",
        toIsoDate(t.baselineStart) ?? "",
        toIsoDate(t.baselineEnd) ?? "",
        t.scheduleWarning ? "WARNING" : "OK",
      ]),
  ];
  const wsTimeline = XLSX.utils.aoa_to_sheet(timelineRows);
  wsTimeline["!cols"] = [
    { hidden: true, wch: 26 },
    { wch: 26 },
    { wch: 11 },
    { wch: 36 },
    { wch: 40 },
    { wch: 12 },
    { wch: 12 },
    { wch: 10 },
    { wch: 14 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
    { wch: 14 },
  ];
  XLSX.utils.book_append_sheet(wb, wsTimeline, "Ongoing Timeline");

  // ── Sheet 3: To Do List RPA ──
  const todoRows: unknown[][] = [
    [
      "System_Record_ID",
      "Project_Code",
      "Project_Name",
      "Task_Title",
      "PIC_Name",
      "Priority",
      "Stage",
      "Task_Status",
      "Start_Date",
      "Due_Date",
      "Progress_Pct",
      "Is_Rebaselined",
      "Baseline_Start",
      "Baseline_End",
      "Blocker_Notes",
      "Last_Activity",
    ],
    ...tasks.map((t) => [
      t.id,
      t.project.projectCode,
      t.project.projectName,
      t.taskTitle,
      t.pic?.fullName ?? "",
      t.priority,
      t.stage ?? "",
      t.status,
      toIsoDate(t.startDate) ?? "",
      toIsoDate(t.dueDate) ?? "",
      t.progressPct,
      t.isRebaselined ? "YES" : "NO",
      toIsoDate(t.baselineStart) ?? "",
      toIsoDate(t.baselineEnd) ?? "",
      t.blockerNotes ?? "",
      t.lastActivity ?? "",
    ]),
  ];
  const wsTodo = XLSX.utils.aoa_to_sheet(todoRows);
  wsTodo["!cols"] = [
    { hidden: true, wch: 26 },
    { wch: 11 },
    { wch: 36 },
    { wch: 42 },
    { wch: 26 },
    { wch: 12 },
    { wch: 14 },
    { wch: 14 },
    { wch: 12 },
    { wch: 12 },
    { wch: 10 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
    { wch: 30 },
    { wch: 40 },
  ];
  XLSX.utils.book_append_sheet(wb, wsTodo, "To Do List RPA");

  // ── Sheet 4: Manage Robot ──
  const robotRows: unknown[][] = [
    [
      "System_Record_ID",
      "Robot_Name",
      "Project_Code",
      "Project_Name",
      "Server_Hostname",
      "Server_IP",
      "Operational_Status",
      "Schedule_Frequency",
      "Active_Days",
      "Run_Slots_WIB",
      "Duration_Minutes",
      "Schedule_Text",
      "Notes",
    ],
    ...robots.map((r) => [
      r.id,
      r.robotName,
      r.project.projectCode,
      r.project.projectName,
      r.server?.hostname ?? "",
      r.server?.ipAddress ?? "",
      r.operationalStatus,
      r.scheduleFrequency,
      Array.isArray(r.activeDays) ? (r.activeDays as string[]).join(",") : "ALL",
      r.runSlots.map((s) => formatMinuteWib(s.startMinute)).join(", "),
      r.durationMinutes,
      r.scheduleText ?? "",
      r.notes ?? "",
    ]),
  ];
  const wsRobot = XLSX.utils.aoa_to_sheet(robotRows);
  wsRobot["!cols"] = [
    { hidden: true, wch: 26 },
    { wch: 40 },
    { wch: 11 },
    { wch: 36 },
    { wch: 20 },
    { wch: 15 },
    { wch: 16 },
    { wch: 16 },
    { wch: 22 },
    { wch: 24 },
    { wch: 12 },
    { wch: 40 },
    { wch: 32 },
  ];
  XLSX.utils.book_append_sheet(wb, wsRobot, "Manage Robot");

  // ── Sheet 5: IP RPA ──
  const ipRows: unknown[][] = [
    [
      "System_Record_ID",
      "Display_Name",
      "Hostname",
      "IP_Address",
      "Role",
      "Environment",
      "Site",
      "OS_Version",
      "UiPath_Version",
      "CPU_Cores",
      "RAM_GB",
      "Storage_GB",
      "Status",
      "License_Codes",
    ],
    ...servers.map((s) => [
      s.id,
      s.displayName,
      s.hostname,
      s.ipAddress,
      s.role,
      s.environment,
      s.site ?? "",
      s.osVersion ?? "",
      s.uipathVersion ?? "",
      s.cpuCores ?? "",
      s.ramGb ?? "",
      s.storageGb ?? "",
      s.status,
      s.licenses.map((l) => l.licenseCode).join("; "),
    ]),
  ];
  const wsIp = XLSX.utils.aoa_to_sheet(ipRows);
  wsIp["!cols"] = [
    { hidden: true, wch: 26 },
    { wch: 28 },
    { wch: 20 },
    { wch: 15 },
    { wch: 18 },
    { wch: 14 },
    { wch: 24 },
    { wch: 24 },
    { wch: 12 },
    { wch: 10 },
    { wch: 10 },
    { wch: 12 },
    { wch: 12 },
    { wch: 36 },
  ];
  XLSX.utils.book_append_sheet(wb, wsIp, "IP RPA");

  // ── Sheet 6: Executive Summary & Alerts (Skill rpa-reporting-export §2.1) ──
  const schedulables: SchedulableRobot[] = robots.map((r) => ({
    id: r.id,
    robotName: r.robotName,
    projectId: r.project.id,
    projectCode: r.project.projectCode,
    projectName: r.project.projectName,
    projectPriority: r.project.priority,
    serverId: r.serverId,
    serverIp: r.server?.ipAddress ?? null,
    serverHostname: r.server?.hostname ?? null,
    operationalStatus: r.operationalStatus,
    scheduleFrequency: r.scheduleFrequency,
    activeDays: (Array.isArray(r.activeDays)
      ? r.activeDays
      : ["ALL"]) as DayCode[],
    monthDays: Array.isArray(r.monthDays) ? (r.monthDays as number[]) : null,
    intervalMinutes: r.intervalMinutes,
    windowStartMin: r.windowStartMin,
    windowEndMin: r.windowEndMin,
    durationMinutes: r.durationMinutes,
    runSlots: r.runSlots.map((s) => s.startMinute),
  }));
  const liveCollisions = detectScheduleCollisions(schedulables, "LIVE");

  // Compute PIC Overload alerts over +/- 30 day window around referenceDate
  const winStart = new Date(referenceDate.getTime() - 30 * 86_400_000);
  const winEnd = new Date(referenceDate.getTime() + 30 * 86_400_000);
  const wlInput = tasks
    .filter((t) => !!t.pic?.id)
    .map((t) => ({
      id: t.id,
      picId: t.pic!.id,
      startDate: t.startDate,
      dueDate: t.dueDate,
      priority: t.priority,
      status: t.status,
    }));
  const overloadedPics = pics
    .map((p) => {
      const daily = computePicDailyWorkload(wlInput, p.id, winStart, winEnd);
      const overloadDays = daily.filter((d) => d.level === "Overload").length;
      const peak = daily.reduce((m, d) => Math.max(m, d.activeCount), 0);
      return { fullName: p.fullName, overloadDays, peak };
    })
    .filter((x) => x.overloadDays > 0);

  const blockedOrWarnTasks = tasks.filter(
    (t) => t.status === TaskStatus.BLOCKED || t.scheduleWarning,
  );

  const licenseAlerts = licenses
    .map((l) => ({
      lic: l,
      eval: evaluateLicenseExpiry(l.expiryDate, referenceDate),
    }))
    .filter(
      (x) =>
        x.eval.status === "Expired" ||
        x.eval.status === "Critical (H-7)" ||
        x.eval.status === "Warning (H-30)",
    );

  const summaryRows: unknown[][] = [
    ["RPA MANAGEMENT PLATFORM — EXECUTIVE SUMMARY & ALERTS"],
    ["Generated Date (UTC)", toIsoDate(referenceDate)],
    [],
    ["1. PORTFOLIO KPI SNAPSHOT"],
    ["Total Projects", projects.length],
    ["Live Projects", projects.filter((p) => p.lifecycleStatus === "LIVE").length],
    ["Total PIC Tasks", tasks.length],
    [
      "Completed Tasks",
      tasks.filter((t) => t.status === TaskStatus.DONE || t.progressPct >= 100).length,
    ],
    [
      "Active Robots",
      robots.filter((r) => r.operationalStatus === BotStatus.ACTIVE).length,
    ],
    ["Live Schedule Collisions", liveCollisions.length],
    ["License Alerts (Expired / H-30)", licenseAlerts.length],
    [],
    ["2. BLOCKED & SCHEDULE-WARNING TASKS"],
    ["Project_Code", "Task_Title", "PIC_Name", "Status", "Schedule_Warning", "Blocker_Notes"],
    ...(blockedOrWarnTasks.length > 0
      ? blockedOrWarnTasks.map((t) => [
          t.project.projectCode,
          t.taskTitle,
          t.pic?.fullName ?? "Unassigned",
          t.status,
          t.scheduleWarning ? "YES" : "NO",
          t.blockerNotes ?? "",
        ])
      : [["(None)", "", "", "", "", ""]]),
    [],
    ["3. PIC OVERLOAD ALERTS (±30 DAYS)"],
    ["PIC_Name", "Overload_Days", "Peak_Concurrent_Tasks"],
    ...(overloadedPics.length > 0
      ? overloadedPics.map((o) => [o.fullName, o.overloadDays, o.peak])
      : [["(None)", 0, 0]]),
    [],
    ["4. LIVE BOT SCHEDULE COLLISIONS"],
    ["Server_IP", "Server_Hostname", "Collision_Detail"],
    ...(liveCollisions.length > 0
      ? liveCollisions.map((c) => [
          c.serverIp,
          c.serverHostname ?? "",
          c.summary,
        ])
      : [["(None)", "", ""]]),
    [],
    ["5. LICENSE EXPIRATION ALERTS"],
    ["License_Code", "Vendor", "Type", "Host", "Expiry_Date", "Status"],
    ...(licenseAlerts.length > 0
      ? licenseAlerts.map(({ lic, eval: ev }) => [
          lic.licenseCode,
          lic.vendor,
          lic.licenseType,
          lic.server?.hostname ?? lic.targetHost ?? "-",
          toIsoDate(lic.expiryDate) ?? "Unset",
          ev.status,
        ])
      : [["(None)", "", "", "", "", ""]]),
  ];
  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  wsSummary["!cols"] = [
    { wch: 32 },
    { wch: 24 },
    { wch: 24 },
    { wch: 20 },
    { wch: 16 },
    { wch: 48 },
  ];
  XLSX.utils.book_append_sheet(wb, wsSummary, "Executive Summary & Alerts");

  const out = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
  return Buffer.isBuffer(out) ? out : Buffer.from(out);
}
