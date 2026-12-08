import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { PrintToolbar } from "@/components/reports/print-toolbar";
import { parseGlobalFilters } from "@/lib/filters";
import { prisma } from "@/lib/prisma";
import { todayUtc, toIsoDate } from "@/server/excel/normalize/dates";
import { buildComplianceReportData } from "@/server/export/compliance-report";
import {
  buildUsecaseReviewRows,
  chunkUsecasePages,
} from "@/server/export/usecase-review";
import { buildWeeklyDigestData } from "@/server/export/weekly-digest";

async function ReportBody({
  params,
  searchParams,
}: {
  params: Promise<{ report: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const { report } = await params;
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
    const rows = await buildUsecaseReviewRows(prisma, { filters, ids });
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
                  <span>BSI IT Wholesale &amp; Automation — Single Source of Truth</span>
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
