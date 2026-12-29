import { Fragment, Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { PrintToolbar } from "@/components/reports/print-toolbar";
import { parseGlobalFilters } from "@/lib/filters";
import { prisma } from "@/lib/prisma";
import { enforceRouteAccess } from "@/lib/rbac-server";
import {
  BOT_STATUS_META,
  ENV_LABELS,
  getScheduleSlotTone,
  IDG_LABEL,
  isDevelopedByIdg,
  LIFECYCLE_META,
  SCHEDULE_SLOT_LEGEND,
} from "@/lib/tokens";
import { todayUtc, toIsoDate } from "@/server/excel/normalize/dates";
import { buildComplianceReportData } from "@/server/export/compliance-report";
import {
  formatRoleShort,
  formatScheduleBotStatusLabel,
  formatScheduleLifecycleLabel,
  SCHEDULE_HOURS_ORDER,
} from "@/server/export/fleet-reports";
import {
  buildUsecaseReviewRows,
  chunkUsecasePages,
} from "@/server/export/usecase-review";
import { buildWeeklyDigestData } from "@/server/export/weekly-digest";
import { getFleetReportsData } from "@/server/services/queries";

async function ReportBody({
  params,
  searchParams,
}: {
  params: Promise<{ report: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const { report } = await params;
  await enforceRouteAccess(`/reports/print/${report}`);
  const sp = await searchParams;

  if (report === "weekly-digest") {
    const data = await buildWeeklyDigestData(prisma);
    return (
      <div className="min-h-screen bg-white text-slate-900 dark:bg-background dark:text-foreground print:bg-white print:text-black">
        <PrintToolbar
          reportSlug="weekly-digest"
          title="Weekly PIC & Project Status Digest"
        />
        <article className="mx-auto max-w-4xl space-y-6 p-8 print:p-0">
          <header className="border-b-2 border-[#00A39D] pb-4">
            <div className="text-xs font-semibold tracking-wider text-[#00A39D] uppercase">
              Bank Syariah Indonesia • RPA Management Platform
            </div>
            <h1 className="mt-1 text-2xl font-bold">
              Weekly PIC &amp; Project Status Digest
            </h1>
            <p className="text-xs text-slate-500">
              Reporting Window: {data.windowStart} — {data.windowEnd} • Generated:{" "}
              {data.generatedDate}
            </p>
          </header>

          <section className="grid grid-cols-3 gap-3 text-xs">
            <div className="rounded-lg border p-3">
              <div className="text-slate-500">Portfolio Projects</div>
              <div className="mt-1 text-xl font-bold">
                {data.activeSummary.totalProjects}
              </div>
              <div className="text-[11px] text-slate-500">
                {data.activeSummary.liveProjects} Live •{" "}
                {data.activeSummary.inFlightProjects} In-Flight
              </div>
            </div>
            <div className="rounded-lg border p-3">
              <div className="text-slate-500">PIC Task Completion</div>
              <div className="mt-1 text-xl font-bold">
                {data.activeSummary.doneTasks} / {data.activeSummary.totalTasks}
              </div>
              <div className="text-[11px] text-slate-500">Tasks completed</div>
            </div>
            <div className="rounded-lg border p-3">
              <div className="text-slate-500">Blocked / Overrun Alerts</div>
              <div className="mt-1 text-xl font-bold text-rose-600">
                {data.activeSummary.blockedCount}
              </div>
              <div className="text-[11px] text-slate-500">
                Requiring management attention
              </div>
            </div>
          </section>

          <section className="space-y-2">
            <h2 className="text-sm font-bold uppercase tracking-wide">
              1. Lifecycle Phase Transitions (Past 7 Days)
            </h2>
            {data.phaseTransitions.length === 0 ? (
              <p className="rounded border p-3 text-xs text-slate-500">
                No lifecycle phase transitions recorded during this 7-day period.
              </p>
            ) : (
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b bg-slate-50 text-left dark:bg-muted">
                    <th className="p-2">Code</th>
                    <th className="p-2">Project</th>
                    <th className="p-2">Previous Stage</th>
                    <th className="p-2">New Stage</th>
                    <th className="p-2">Date</th>
                  </tr>
                </thead>
                <tbody>
                  {data.phaseTransitions.map((tr, i) => (
                    <tr key={i} className="border-b">
                      <td className="p-2 font-mono">{tr.projectCode}</td>
                      <td className="p-2 font-medium">{tr.projectName}</td>
                      <td className="p-2">{tr.fromStatus}</td>
                      <td className="p-2 font-semibold text-emerald-700">
                        {tr.toStatus}
                      </td>
                      <td className="p-2 font-mono">{tr.changedAt}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <section className="space-y-2">
            <h2 className="text-sm font-bold uppercase tracking-wide">
              2. Blocked &amp; Schedule-Warning Tasks ({data.blockedTasks.length})
            </h2>
            {data.blockedTasks.length === 0 ? (
              <p className="rounded border p-3 text-xs text-slate-500">
                Zero blocked tasks across all PICs.
              </p>
            ) : (
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b bg-slate-50 text-left dark:bg-muted">
                    <th className="p-2">Project</th>
                    <th className="p-2">Task Title</th>
                    <th className="p-2">Responsible PIC</th>
                    <th className="p-2">Target Date</th>
                    <th className="p-2">Blocker / Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {data.blockedTasks.map((b, i) => (
                    <tr key={i} className="border-b">
                      <td className="p-2 font-mono">{b.projectCode}</td>
                      <td className="p-2 font-medium">{b.taskTitle}</td>
                      <td className="p-2">{b.picName}</td>
                      <td className="p-2 font-mono">{b.dueDate ?? "—"}</td>
                      <td className="p-2 text-slate-600 dark:text-muted-foreground">
                        {b.blockerNotes ?? "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <section className="space-y-2">
            <h2 className="text-sm font-bold uppercase tracking-wide">
              3. Upcoming Go-Live Targets — Next 14 Days ({data.upcomingGoLives.length})
            </h2>
            {data.upcomingGoLives.length === 0 ? (
              <p className="rounded border p-3 text-xs text-slate-500">
                No projects have a target Go-Live within the next 14 days.
              </p>
            ) : (
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b bg-slate-50 text-left dark:bg-muted">
                    <th className="p-2">Code</th>
                    <th className="p-2">Project</th>
                    <th className="p-2">Current Stage</th>
                    <th className="p-2">Lead PIC</th>
                    <th className="p-2">Target Go-Live</th>
                    <th className="p-2">Countdown</th>
                  </tr>
                </thead>
                <tbody>
                  {data.upcomingGoLives.map((g, i) => (
                    <tr key={i} className="border-b">
                      <td className="p-2 font-mono">{g.projectCode}</td>
                      <td className="p-2 font-medium">{g.projectName}</td>
                      <td className="p-2">{g.lifecycleStatus}</td>
                      <td className="p-2">{g.leadPicName}</td>
                      <td className="p-2 font-mono">{g.targetDate}</td>
                      <td className="p-2 font-semibold">H-{g.daysRemaining}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </article>
      </div>
    );
  }

  if (report === "compliance") {
    const data = await buildComplianceReportData(prisma);
    return (
      <div className="min-h-screen bg-white text-slate-900 dark:bg-background dark:text-foreground print:bg-white print:text-black">
        <PrintToolbar
          reportSlug="compliance"
          title="Infrastructure & License Compliance Report"
        />
        <article className="mx-auto max-w-5xl space-y-6 p-8 print:p-0">
          <header className="border-b-2 border-[#00A39D] pb-4">
            <div className="text-xs font-semibold tracking-wider text-[#00A39D] uppercase">
              Bank Syariah Indonesia • RPA Infrastructure Governance
            </div>
            <h1 className="mt-1 text-2xl font-bold">
              Infrastructure &amp; License Compliance Report
            </h1>
            <p className="text-xs text-slate-500">
              Generated: {data.generatedDate} • Forced Bot Collisions (FIFO 24h):{" "}
              <strong>{data.liveCollisionCount}</strong>
            </p>
          </header>

          {data.serversByEnv.map((grp) =>
            grp.servers.length === 0 ? null : (
              <section key={grp.environment} className="space-y-2">
                <h2 className="text-sm font-bold uppercase tracking-wide">
                  Environment: {grp.environmentLabel} ({grp.servers.length} nodes)
                </h2>
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b bg-slate-50 text-left dark:bg-muted">
                      <th className="p-2">Node</th>
                      <th className="p-2">Hostname / IP</th>
                      <th className="p-2">Role</th>
                      <th className="p-2">Hardware</th>
                      <th className="p-2">24h Used / Free</th>
                      <th className="p-2">Free Idle Slots</th>
                      <th className="p-2">Capacity</th>
                    </tr>
                  </thead>
                  <tbody>
                    {grp.servers.map((s, idx) => (
                      <tr key={idx} className="border-b">
                        <td className="p-2 font-medium">{s.displayName}</td>
                        <td className="p-2 font-mono">
                          {s.hostname} ({s.ipAddress})
                        </td>
                        <td className="p-2">{s.role}</td>
                        <td className="p-2">
                          {s.cpuCores ?? "—"}C / {s.ramGb ?? "—"}G
                        </td>
                        <td className="p-2 font-mono">
                          {s.usedMinutes24h}m / {s.freeMinutes24h}m ({s.timeUtilizationPct}%)
                        </td>
                        <td className="p-2 font-mono text-[11px]">
                          {s.freeSlotLabels.length > 0 ? s.freeSlotLabels.join(", ") : "Full 24h"}
                        </td>
                        <td className="p-2 font-semibold">{s.capacityLevel}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            ),
          )}

          <section className="space-y-3">
            <h2 className="text-sm font-bold uppercase tracking-wide">
              License Renewal Schedule (Expired / 30 / 60 / 90 Days)
            </h2>
            {(
              [
                ["Expired Licenses", data.licenseRenewals.expired],
                ["Expiring Within 30 Days", data.licenseRenewals.within30d],
                ["Expiring in 31–60 Days", data.licenseRenewals.within60d],
                ["Expiring in 61–90 Days", data.licenseRenewals.within90d],
                ["Unset Expiry Dates (UiPath)", data.licenseRenewals.unknownDates],
              ] as const
            ).map(([heading, items]) => (
              <div key={heading} className="space-y-1">
                <h3 className="text-xs font-semibold">
                  {heading} ({items.length})
                </h3>
                {items.length === 0 ? (
                  <p className="text-xs text-slate-500">None.</p>
                ) : (
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="border-b bg-slate-50 text-left dark:bg-muted">
                        <th className="p-1.5">License Code</th>
                        <th className="p-1.5">Vendor / Type</th>
                        <th className="p-1.5">Host / IP</th>
                        <th className="p-1.5">Expiry Date</th>
                        <th className="p-1.5">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((it, idx) => (
                        <tr key={idx} className="border-b">
                          <td className="p-1.5 font-mono">{it.licenseCode}</td>
                          <td className="p-1.5">
                            {it.vendor} ({it.licenseType})
                          </td>
                          <td className="p-1.5 font-mono">
                            {it.hostname} ({it.ipAddress})
                          </td>
                          <td className="p-1.5 font-mono">
                            {it.expiryDate ?? "Unset"}
                          </td>
                          <td className="p-1.5 font-semibold">{it.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            ))}
          </section>
        </article>
      </div>
    );
  }

  if (report === "usecase-review") {
    const rawIds = typeof sp.ids === "string" ? sp.ids : "";
    const ids = rawIds
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const filters = parseGlobalFilters(sp);
    const excludeRetired = sp.showRetired === "0";
    const rows = await buildUsecaseReviewRows(prisma, {
      filters,
      ids,
      excludeRetired,
    });
    const pages = chunkUsecasePages(rows, 4);
    const totalPages = pages.length;
    const generatedDate = toIsoDate(todayUtc()) ?? "";

    const qs = new URLSearchParams();
    if (ids.length > 0) qs.set("ids", ids.join(","));
    if (filters.q) qs.set("q", filters.q);
    if (filters.project) qs.set("project", filters.project);
    if (filters.pic) qs.set("pic", filters.pic);
    if (filters.status) qs.set("status", filters.status);
    if (filters.env) qs.set("env", filters.env);
    if (filters.unit) qs.set("unit", filters.unit);
    if (filters.goLiveYear) qs.set("goLiveYear", filters.goLiveYear);
    if (excludeRetired) qs.set("showRetired", "0");
    const queryString = qs.toString();

    return (
      <div className="min-h-screen bg-white text-slate-900 dark:bg-background dark:text-foreground print:bg-white print:text-black">
        <style>{`
          @media print {
            @page {
              size: A4 landscape;
              margin: 10mm;
            }
            .usecase-print-page {
              break-after: page;
              page-break-after: always;
            }
            .usecase-print-page:last-of-type {
              break-after: auto;
              page-break-after: auto;
            }
            thead {
              display: table-header-group;
            }
            tr {
              break-inside: avoid;
              page-break-inside: avoid;
            }
          }
        `}</style>
        <PrintToolbar
          reportSlug="usecase-review"
          title={`Usecase Review (${rows.length} Usecase • Maks. 4 / Halaman)`}
          queryString={queryString}
          backHref="/projects"
          backLabel="Back to Manage Usecase"
        />

        {pages.length === 0 ? (
          <div className="mx-auto max-w-6xl p-8 text-center text-xs text-slate-500">
            Tidak ada usecase yang dipilih atau cocok dengan filter aktif.
          </div>
        ) : (
          <div className="mx-auto max-w-[1400px] space-y-6 p-6 print:max-w-none print:space-y-0 print:p-0">
            {pages.map((pageRows, pageIndex) => (
              <section
                key={pageIndex}
                className="usecase-print-page rounded-xl border bg-white p-5 shadow-xs print:rounded-none print:border-0 print:p-0 print:shadow-none"
              >
                <header className="mb-3 flex flex-wrap items-end justify-between gap-2 border-b-2 border-[#00A39D] pb-2.5">
                  <div>
                    <div className="text-[10px] font-semibold tracking-wider text-[#00A39D] uppercase">
                      Bank Syariah Indonesia • RPA Management Platform
                    </div>
                    <h1 className="text-lg font-bold text-slate-900">
                      Review Usecase, Business Impact &amp; Timeline Robot
                    </h1>
                  </div>
                  <div className="text-right font-mono text-[11px] text-slate-500">
                    <div>
                      Tanggal: {generatedDate} • Total: {rows.length} Usecase
                    </div>
                    <div className="font-semibold text-slate-700">
                      Halaman {pageIndex + 1} dari {totalPages} (Maks. 4 Usecase / Halaman)
                    </div>
                  </div>
                </header>

                <table className="w-full border-collapse text-[11px] leading-snug">
                  <thead>
                    <tr className="border-y bg-slate-100 text-left text-[10px] font-bold uppercase tracking-wide text-slate-700">
                      <th className="w-[16%] border-r p-2">Usecase / Project</th>
                      <th className="w-[14%] border-r p-2">Robot</th>
                      <th className="w-[17%] border-r p-2">Deskripsi Robot</th>
                      <th className="w-[10%] border-r p-2">Status</th>
                      <th className="w-[25%] border-r p-2">
                        Business Impact (Before &amp; After)
                      </th>
                      <th className="w-[18%] p-2">Timeline Robot</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pageRows.map((row) => (
                      <tr key={row.id} className="border-b align-top">
                        <td className="border-r p-2">
                          <div className="font-mono text-[10px] font-semibold text-[#006D68]">
                            {row.projectCode} • {row.businessUnit}
                          </div>
                          <div className="mt-0.5 font-semibold text-slate-900">
                            {row.projectName}
                          </div>
                          {isDevelopedByIdg(row.picIdgName) && (
                            <div className="mt-0.5">
                              <span className="inline-block rounded border border-slate-300 bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-700">
                                {IDG_LABEL}
                              </span>
                            </div>
                          )}
                          <div className="mt-0.5 text-[10px] text-slate-500">
                            PIC: {row.leadPicName}
                          </div>
                        </td>
                        <td className="border-r p-2 whitespace-pre-line font-mono text-[10px]">
                          {row.robotLabel}
                        </td>
                        <td className="border-r p-2 text-slate-700">
                          {row.robotDescription}
                        </td>
                        <td className="border-r p-2">
                          <span className="inline-block rounded bg-teal-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-teal-800">
                            {row.statusLabel}
                          </span>
                          <div className="mt-1 font-mono text-[10px] text-slate-500">
                            {row.overallProgress}% • {row.priority}
                          </div>
                        </td>
                        <td className="border-r p-2 text-[10px]">
                          <div className="space-y-1">
                            <div>
                              <span className="font-semibold text-slate-800">
                                Cost Efficiency:
                              </span>{" "}
                              <span className="text-slate-600">
                                Before: {row.businessImpact.costEfficiencyBefore}
                              </span>{" "}
                              →{" "}
                              <span className="font-medium text-teal-800">
                                After: {row.businessImpact.costEfficiencyAfter}
                              </span>
                            </div>
                            <div>
                              <span className="font-semibold text-slate-800">
                                Productivity:
                              </span>{" "}
                              <span className="text-slate-600">
                                Before: {row.businessImpact.productivityBefore}
                              </span>{" "}
                              →{" "}
                              <span className="font-medium text-teal-800">
                                After: {row.businessImpact.productivityAfter}
                              </span>
                            </div>
                            <div>
                              <span className="font-semibold text-slate-800">
                                Process:
                              </span>{" "}
                              <span className="text-slate-600">
                                Before: {row.businessImpact.processBefore}
                              </span>{" "}
                              →{" "}
                              <span className="font-medium text-teal-800">
                                After: {row.businessImpact.processAfter}
                              </span>
                            </div>
                            <div>
                              <span className="font-semibold text-slate-800">
                                Quality Risk:
                              </span>{" "}
                              <span className="text-slate-600">
                                Before: {row.businessImpact.qualityRiskBefore}
                              </span>{" "}
                              →{" "}
                              <span className="font-medium text-teal-800">
                                After: {row.businessImpact.qualityRiskAfter}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td className="p-2 font-mono text-[10px] text-slate-700">
                          <ul className="space-y-0.5">
                            {row.timelineLines.map((line, i) => (
                              <li key={i}>{line}</li>
                            ))}
                          </ul>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                <footer className="mt-2 flex items-center justify-between text-[10px] text-slate-500">
                  <span>BSI IT Operations &amp; Internal Application Services</span>
                  <span className="font-mono font-semibold">
                    Halaman {pageIndex + 1} / {totalPages}
                  </span>
                </footer>
              </section>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (report === "fleet-utilization" || report === "fleet-schedule") {
    const filters = parseGlobalFilters(sp);
    const role = typeof sp.role === "string" ? sp.role : undefined;
    const data = await getFleetReportsData({ ...filters, role });
    const generatedDate = toIsoDate(todayUtc()) ?? "";

    const qs = new URLSearchParams();
    if (role) qs.set("role", role);
    if (filters.env) qs.set("env", filters.env);
    if (filters.q) qs.set("q", filters.q);
    if (filters.unit) qs.set("unit", filters.unit);
    if (filters.status) qs.set("status", filters.status);
    const queryString = qs.toString();

    if (report === "fleet-utilization") {
      return (
        <div className="min-h-screen bg-white text-slate-900 dark:bg-background dark:text-foreground print:bg-white print:text-black">
          <style>{`
            @media print {
              @page { size: A4 landscape; margin: 10mm; }
              .fleet-card { break-inside: avoid; page-break-inside: avoid; }
            }
          `}</style>
          <PrintToolbar
            reportSlug="fleet-utilization"
            title="Utilisasi RPA (Per Server)"
            queryString={queryString}
            backHref="/reports"
            backLabel="Back to Reports"
          />
          <article className="mx-auto max-w-[1360px] space-y-5 p-6 print:max-w-none print:p-0">
            <header className="flex flex-wrap items-end justify-between gap-2 border-b-2 border-[#00A39D] pb-3">
              <div>
                <div className="text-[10px] font-semibold tracking-wider text-[#00A39D] uppercase">
                  Bank Syariah Indonesia • RPA Fleet Governance
                </div>
                <h1 className="text-xl font-bold text-slate-900">
                  Laporan Utilisasi RPA (Per Server / 24 Jam WIB)
                </h1>
              </div>
              <div className="font-mono text-[11px] text-slate-500">
                Tanggal: {generatedDate} • Total Server: {data.servers.length}
              </div>
            </header>

            <section className="grid grid-cols-4 gap-3 text-xs">
              <div className="rounded-lg border border-t-2 border-t-[#00A39D] p-3">
                <div className="text-slate-500">Robots in Inventory</div>
                <div className="mt-1 font-mono text-xl font-bold">
                  {data.kpis.robotsInInventory}
                </div>
                <div className="font-mono text-[10px] text-slate-600">
                  {data.kpis.unattendedCount} Unattended • {data.kpis.attendedCount} Attended
                </div>
              </div>
              <div className="rounded-lg border border-t-2 border-t-emerald-500 p-3">
                <div className="text-slate-500">Project with Active Schedule</div>
                <div className="mt-1 font-mono text-xl font-bold text-emerald-700">
                  {data.kpis.projectsWithActiveSchedule}
                </div>
                <div className="text-[10px] text-slate-600">
                  dari {data.kpis.totalProjectsEvaluated} project non-retired
                </div>
              </div>
              <div className="rounded-lg border border-t-2 border-t-[#F7941D] p-3">
                <div className="text-slate-500">Project No Active Schedule</div>
                <div className="mt-1 font-mono text-xl font-bold text-amber-700">
                  {data.kpis.projectsNoActiveSchedule}
                </div>
                <div className="text-[10px] text-slate-600">Belum terjadwal aktif</div>
              </div>
              <div className="rounded-lg border border-t-2 border-t-slate-400 p-3">
                <div className="text-slate-500">Unused Robot</div>
                <div className="mt-1 font-mono text-xl font-bold">
                  {data.kpis.unusedRobots}
                </div>
                <div className="text-[10px] text-slate-600">Utilisasi 0% (1.440m free)</div>
              </div>
            </section>

            <section className="grid grid-cols-2 gap-3">
              {data.servers.map((srv) => (
                <div
                  key={srv.id}
                  className="fleet-card space-y-2 rounded-lg border p-3 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-bold text-slate-900">
                        {srv.displayName}{" "}
                        <span className="rounded bg-[#00A39D]/15 px-1.5 py-0.5 font-mono text-[10px] text-[#006D68]">
                          {formatRoleShort(srv.role)}
                        </span>
                      </div>
                      <div className="font-mono text-[10px] text-slate-500">
                        {srv.hostname} • {srv.ipAddress} •{" "}
                        {ENV_LABELS[srv.environment] ?? srv.environment}
                      </div>
                    </div>
                    <div className="text-right font-mono text-[10px] text-slate-600">
                      RAM: {srv.ramGb !== null ? `${srv.ramGb} GB` : "—"} • CPU:{" "}
                      {srv.cpuCores !== null ? `${srv.cpuCores}C` : "—"}
                    </div>
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between font-mono text-[10px]">
                      <span className="font-semibold text-[#006D68]">
                        USED {srv.utilizationPct24h}% ({srv.usedMinutes}m)
                      </span>
                      <span className="text-slate-500">
                        UNUSED {srv.freePct24h}% ({srv.freeMinutes}m)
                      </span>
                    </div>
                    <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
                      <div
                        className="h-full bg-[#00A39D]"
                        style={{ width: `${Math.min(100, srv.utilizationPct24h)}%` }}
                      />
                    </div>
                  </div>
                  <div className="text-[10px] text-slate-600">
                    <strong>Jadwal Aktif:</strong> {srv.scheduleSummary}
                  </div>
                </div>
              ))}
            </section>
          </article>
        </div>
      );
    }

    // fleet-schedule (Robot Automation Schedule Landscape Matrix)
    return (
      <div className="min-h-screen bg-white text-slate-900 dark:bg-background dark:text-foreground print:bg-white print:text-black">
        <style>{`
          @media print {
            @page { size: A4 landscape; margin: 8mm; }
            * {
              -webkit-print-color-adjust: exact !important;
              print-color-adjust: exact !important;
            }
            thead { display: table-header-group; }
            tr { break-inside: avoid; page-break-inside: avoid; }
          }
        `}</style>
        <PrintToolbar
          reportSlug="fleet-schedule"
          title="Robot Automation Schedule (24 Jam WIB)"
          queryString={queryString}
          backHref="/reports"
          backLabel="Back to Reports"
        />
        <article className="mx-auto max-w-[1440px] space-y-4 p-5 print:max-w-none print:p-0">
          <header className="flex flex-wrap items-end justify-between gap-2 border-b-2 border-[#00A39D] pb-2.5">
            <div>
              <div className="text-[10px] font-semibold tracking-wider text-[#00A39D] uppercase">
                Bank Syariah Indonesia • RPA Operations Schedule
              </div>
              <h1 className="text-lg font-bold text-slate-900">
                Robot Automation Schedule (Per Server → Usecase)
              </h1>
            </div>
            <div className="flex flex-col items-end gap-1">
              <div className="font-mono text-[10px] text-slate-500">
                Tanggal: {generatedDate} • {data.servers.length} Server Robot
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2.5 text-[10px] text-slate-600 print:[print-color-adjust:exact] [-webkit-print-color-adjust:exact]">
                {SCHEDULE_SLOT_LEGEND.map((item) => (
                  <span key={item.label} className="inline-flex items-center gap-1">
                    <span
                      className={`size-2.5 rounded-xs border print:[print-color-adjust:exact] [-webkit-print-color-adjust:exact] ${item.swatchClass}`}
                    />
                    {item.label}
                  </span>
                ))}
              </div>
            </div>
          </header>

          <table className="w-full border-collapse text-[9px] leading-tight">
            <thead>
              <tr className="border-y bg-slate-100 font-bold uppercase text-slate-700">
                <th colSpan={2} className="border-r p-1.5 text-left">
                  PROJECT DETAILS
                </th>
                <th className="border-r p-1.5 text-left">PUBLISHED</th>
                <th colSpan={24} className="p-1.5 text-center">
                  DETAIL TIME (24 JAM WIB)
                </th>
              </tr>
              <tr className="border-b bg-slate-50 font-semibold">
                <th className="w-[15%] border-r p-1 text-left">Task Name</th>
                <th className="w-[16%] border-r p-1 text-left">Description</th>
                <th className="w-[12%] border-r p-1 text-left">Time Scheduler</th>
                {SCHEDULE_HOURS_ORDER.map((h) => (
                  <th
                    key={h}
                    className="border-r p-0.5 text-center font-mono last:border-r-0"
                  >
                    {String(h).padStart(2, "0")}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.servers.map((srv) => (
                <Fragment key={`group-${srv.id}`}>
                  <tr className="border-y bg-teal-800 text-white">
                    <td
                      colSpan={27}
                      style={{ backgroundColor: "#006B66", color: "#ffffff" }}
                      className="bg-teal-800 px-2 py-1.5 font-mono text-[10px] font-bold text-white"
                    >
                      {srv.displayName || srv.hostname} {formatRoleShort(srv.role)} ({srv.ipAddress}) • {srv.hostname} • Used {srv.utilizationPct24h}% ({srv.jobs.length} jobs) • Free {srv.freePct24h}%
                    </td>
                  </tr>
                  {srv.jobs.length === 0 ? (
                    <tr className="border-b">
                      <td colSpan={27} className="px-2 py-1 text-[9px] italic text-slate-500">
                        Belum ada project/usecase terjadwal di server ini.
                      </td>
                    </tr>
                  ) : (
                    srv.jobs.map((job) => (
                      <tr key={job.robotId} className="border-b align-top">
                        <td className="border-r p-1">
                          <div className="font-medium text-slate-900">
                            {job.projectName}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[8px] leading-tight">
                            <span className="font-mono text-slate-500">
                              {job.projectCode}
                            </span>
                            <span
                              className={`inline-flex items-center rounded-full border px-1 py-0.5 font-medium leading-none ${LIFECYCLE_META[job.lifecycleStatus]?.badgeClass ?? ""}`}
                            >
                              {formatScheduleLifecycleLabel(job.lifecycleStatus)}
                            </span>
                            <span
                              className={`inline-flex items-center rounded-full border px-1 py-0.5 font-medium leading-none ${BOT_STATUS_META[job.operationalStatus]?.badgeClass ?? ""}`}
                            >
                              {formatScheduleBotStatusLabel(job.operationalStatus)}
                            </span>
                          </div>
                        </td>
                        <td className="border-r p-1 text-[8px] leading-snug text-slate-600">
                          {job.projectDescription?.trim() || "—"}
                        </td>
                        <td className="border-r p-1 text-slate-600">
                          {job.timeSchedulerLabel}
                        </td>
                        {SCHEDULE_HOURS_ORDER.map((h) => {
                          const slots = job.hourlySlots[h] ?? [];
                          const isActive = slots.length > 0;
                          const slotTone = isActive
                            ? getScheduleSlotTone(
                                job.lifecycleStatus,
                                job.operationalStatus,
                              )
                            : null;
                          return (
                            <td
                              key={h}
                              className={`border-r p-0.5 text-center font-mono text-[8px] last:border-r-0 print:[print-color-adjust:exact] [-webkit-print-color-adjust:exact] ${
                                slotTone
                                  ? `${slotTone.cellClass} font-semibold`
                                  : ""
                              }`}
                            >
                              {slots.slice(0, 2).join(" ")}
                            </td>
                          );
                        })}
                      </tr>
                    ))
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </article>
      </div>
    );
  }

  notFound();
}

export default function PrintReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ report: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <Suspense
      fallback={
        <div className="py-12 text-center text-xs text-muted-foreground">
          Preparing print-ready report...
        </div>
      }
    >
      <ReportBody params={params} searchParams={searchParams} />
    </Suspense>
  );
}
