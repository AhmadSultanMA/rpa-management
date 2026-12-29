import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import {
  AlertTriangleIcon,
  ArrowRightIcon,
  BotIcon,
  CalendarClockIcon,
  CheckCircle2Icon,
  DownloadIcon,
  FolderKanbanIcon,
  ShieldAlertIcon,
} from "lucide-react";
import { LifecycleChart } from "@/components/dashboard/lifecycle-chart";
import { PlanRpaSummary } from "@/components/dashboard/plan-rpa-summary";
import { WorkloadChart } from "@/components/dashboard/workload-chart";
import {
  LicenseHealthBadge,
  LifecycleBadge,
} from "@/components/status-badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { parseGlobalFilters } from "@/lib/filters";
import { enforceRouteAccess } from "@/lib/rbac-server";
import { getDashboardData } from "@/server/services/queries";

async function DashboardContent({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  await enforceRouteAccess("/");
  const filters = parseGlobalFilters(await searchParams);
  const data = await getDashboardData(filters);
  const { kpis } = data;

  return (
    <div className="space-y-4">
      <div className="sticky -top-4 z-10 -mx-4 -mt-4 flex flex-wrap items-end justify-between gap-2 border-b bg-background px-4 py-3 md:-top-6 md:-mx-6 md:-mt-6 md:px-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Executive Dashboard</h1>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            Real-time portfolio health across Manage Usecase, PIC Workload, Bot Operations &amp; Licenses
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {kpis.unregisteredProjects > 0 && (
            <Link
              href="/projects"
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-700 dark:text-amber-300"
            >
              <AlertTriangleIcon className="size-3.5" />
              {kpis.unregisteredProjects} Unregistered Projects
            </Link>
          )}
          {/* <Link
            href="/reports/print/weekly-digest"
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border bg-card px-2.5 text-xs font-medium hover:bg-muted"
          >
            <PrinterIcon className="size-3.5" />
            Weekly Digest PDF
          </Link> */}
          <Link
            href="/api/export/workbook"
            prefetch={false}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/85"
          >
            <DownloadIcon className="size-3.5" />
            Export .xlsx Snapshot
          </Link>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 hidden">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs">
              <span>Portfolio Projects</span>
              <FolderKanbanIcon className="size-4 text-blue-500" />
            </CardDescription>
            <CardTitle className="font-mono text-2xl font-bold tabular-nums tracking-tight">
              {kpis.activeProjects}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs leading-relaxed text-muted-foreground">
            <span className="font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
              {kpis.liveProjects}
            </span>{" "}
            Live out of{" "}
            <span className="font-mono font-medium tabular-nums">
              {kpis.totalProjects}
            </span>{" "}
            tracked projects
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs font-medium">
              <span>PIC Task Completion</span>
              <CheckCircle2Icon className="size-4 text-emerald-500" />
            </CardDescription>
            <CardTitle className="font-mono text-2xl font-bold tabular-nums tracking-tight">
              {kpis.taskCompletionRate}%
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs leading-relaxed text-muted-foreground">
            <span className="font-mono font-medium tabular-nums text-foreground">
              {kpis.doneTasks}
            </span>{" "}
            completed of{" "}
            <span className="font-mono font-medium tabular-nums text-foreground">
              {kpis.totalTasks}
            </span>{" "}
            assigned PIC tasks
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs font-medium">
              <span>Production Robots</span>
              <BotIcon className="size-4 text-emerald-500" />
            </CardDescription>
            <CardTitle className="font-mono text-2xl font-bold tabular-nums tracking-tight">
              {kpis.activeRobots}{" "}
              <span className="text-sm font-normal text-muted-foreground">
                / {kpis.totalRobots}
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs leading-relaxed">
            {kpis.liveCollisionCount > 0 ? (
              <Link
                href="/infrastructure"
                className="font-medium text-rose-600 hover:underline dark:text-rose-400"
              >
                <span className="font-mono font-semibold tabular-nums">
                  {kpis.liveCollisionCount}
                </span>{" "}
                Forced collisions (
                <span className="font-mono tabular-nums">
                  {kpis.fifoShiftedCount}
                </span>{" "}
                FIFO shifted)
              </Link>
            ) : (
              <span className="text-teal-700 dark:text-teal-300">
                Zero forced collisions ({kpis.fifoShiftedCount} FIFO queued)
              </span>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs font-medium">
              <span>License &amp; Sync Alerts</span>
              <ShieldAlertIcon className="size-4 text-rose-500" />
            </CardDescription>
            <CardTitle className="font-mono text-2xl font-bold tabular-nums tracking-tight text-rose-600 dark:text-rose-400">
              {kpis.licenseAlertCount}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs leading-relaxed text-muted-foreground">
            <span className="font-mono font-medium tabular-nums">
              {kpis.unknownLicensesCount}
            </span>{" "}
            UiPath unset •{" "}
            <span className="font-mono font-medium tabular-nums">
              {kpis.pendingConflicts}
            </span>{" "}
            sync conflicts
          </CardContent>
        </Card>
      </div>

      {/* Executive Summary: 3-Column Plan RPA View (Target Go Live Year) */}
      <PlanRpaSummary
        projects={data.planProjects}
        currentYearUtc={data.currentYearUtc}
      />

      {/* Alerts Grid: Live Bot Collisions, Overdue Tasks, Expiring/Expired Licenses */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="hidden">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <div>
              <CardTitle className="text-sm font-semibold">
                Forced Bot Collisions ({data.liveCollisions.length})
              </CardTitle>
              <CardDescription className="text-xs">
                FIFO timeline blocks exceeding 24:00 WIB / window bounds
              </CardDescription>
            </div>
            <Link
              href="/infrastructure"
              className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
            >
              Manage <ArrowRightIcon className="size-3" />
            </Link>
          </CardHeader>
          <CardContent className="space-y-2">
            {data.liveCollisions.length === 0 ? (
              <p className="text-xs text-muted-foreground">No live collisions detected.</p>
            ) : (
              data.liveCollisions.map((c, idx) => (
                <div
                  key={idx}
                  className="rounded-lg border border-rose-500/30 bg-rose-500/5 p-2.5 text-xs"
                >
                  <div className="font-mono font-semibold tabular-nums text-rose-700 dark:text-rose-300">
                    {c.serverIp} ({c.serverHostname ?? "Server"})
                  </div>
                  <div className="mt-0.5 leading-relaxed text-muted-foreground">
                    {c.summary}
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <div>
              <CardTitle className="text-sm font-semibold">
                Overdue &amp; Upcoming Schedule
              </CardTitle>
              <CardDescription className="text-xs">
                Tasks past target date or approaching Go-Live
              </CardDescription>
            </div>
            <Link
              href="/projects"
              className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
            >
              Projects <ArrowRightIcon className="size-3" />
            </Link>
          </CardHeader>
          <CardContent className="space-y-2">
            {data.overdueTasks.length === 0 && data.upcomingGoLive.length === 0 ? (
              <p className="text-xs text-muted-foreground">All active schedules on track.</p>
            ) : (
              <>
                {data.overdueTasks.slice(0, 6).map((t) => (
                  <div
                    key={t.id}
                    className="flex items-start justify-between gap-2 rounded-lg border bg-muted/20 p-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium">{t.taskTitle}</div>
                      <div className="text-[11px] text-muted-foreground">
                        {t.picName} • Due {t.dueDate}
                        {t.isRebaselined ? " • Re-baselined" : ""}
                      </div>
                    </div>
                    <span className="shrink-0 rounded bg-rose-500/15 px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-rose-700 dark:text-rose-300">
                      -{t.daysOverdue}d
                    </span>
                  </div>
                ))}
                {data.upcomingGoLive.slice(0, 3).map((g) => (
                  <div
                    key={g.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-amber-500/25 bg-amber-500/5 p-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium">{g.projectName}</div>
                      <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
                        <CalendarClockIcon className="size-3" /> Target {g.targetDate}
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] font-semibold tabular-nums">
                      {g.daysDelta >= 0 ? `H-${g.daysDelta}` : `${g.daysDelta}d`}
                    </span>
                  </div>
                ))}
              </>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <div>
              <CardTitle className="text-sm font-semibold">
                License Expiration Watch
              </CardTitle>
              <CardDescription className="text-xs">
                Expired &amp; H-30 warnings ({kpis.unknownLicensesCount} UiPath dates unset)
              </CardDescription>
            </div>
            <Link
              href="/infrastructure"
              className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
            >
              Infra <ArrowRightIcon className="size-3" />
            </Link>
          </CardHeader>
          <CardContent className="space-y-2">
            {data.licenseAlerts.length === 0 ? (
              <p className="text-xs text-muted-foreground">No expiring licenses.</p>
            ) : (
              data.licenseAlerts.slice(0, 6).map((l) => (
                <div
                  key={l.id}
                  className="flex items-center justify-between gap-2 rounded-lg border p-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium">
                      {l.vendor} — {l.hostname}
                    </div>
                    <div className="font-mono text-[11px] tabular-nums text-muted-foreground">
                      {l.ipAddress} • Exp: {l.expiryDate ?? "Unset"}
                    </div>
                  </div>
                  <LicenseHealthBadge status={l.status} />
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Workload Chart + Lifecycle Summary */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold">
              PIC Workload Distribution (4 Main PICs)
            </CardTitle>
            <CardDescription className="text-xs">
              Active, High/Critical priority, and Completed tasks for the 4 core RPA PICs
            </CardDescription>
          </CardHeader>
          <CardContent>
            <WorkloadChart data={data.workloadByPic} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold">
              Projects by Lifecycle Stage
            </CardTitle>
            <CardDescription className="text-xs">
              Distribution across SDLC &amp; operational stages
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            <LifecycleChart data={data.lifecycleBreakdown} />
            {data.lifecycleBreakdown.map((row) => (
              <div
                key={row.status}
                className="flex items-center justify-between gap-2 text-xs"
              >
                <LifecycleBadge status={row.status} />
                <div className="flex items-center gap-2">
                  <div className="h-1.5 w-24 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-primary"
                      style={{
                        width: `${Math.min(100, Math.round((row.count / Math.max(kpis.totalProjects, 1)) * 100))}%`,
                      }}
                    />
                  </div>
                  <span className="w-7 text-right font-mono font-semibold tabular-nums">
                    {row.count}
                  </span>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

    </div>
  );
}

export default function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <Suspense
      fallback={
        <div className="py-12 text-center text-xs text-muted-foreground">
          Loading Executive Dashboard...
        </div>
      }
    >
      <DashboardContent searchParams={searchParams} />
    </Suspense>
  );
}
