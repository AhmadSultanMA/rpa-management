"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ServerRole } from "@prisma/client";
import {
  ActivityIcon,
  BotIcon,
  CalendarCheck2Icon,
  CalendarOffIcon,
  CalendarRangeIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CpuIcon,
  DownloadIcon,
  PrinterIcon,
  ServerIcon,
  ServerOffIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  BOT_STATUS_META,
  ENV_LABELS,
  getScheduleSlotTone,
  LIFECYCLE_META,
  SCHEDULE_SLOT_LEGEND,
} from "@/lib/tokens";
import {
  formatRoleShort,
  formatScheduleBotStatusLabel,
  formatScheduleLifecycleLabel,
  SCHEDULE_HOURS_ORDER,
} from "@/server/export/fleet-reports";
import type {
  FleetReportsData,
  FleetReportServerDto,
} from "@/server/services/queries";

export function ReportsWorkspace({ data }: { data: FleetReportsData }) {
  const [activeTab, setActiveTab] = useState<"utilization" | "schedule">(
    "utilization",
  );
  const [roleFilter, setRoleFilter] = useState<
    "ALL" | "ROBOT_UNATTENDED" | "ROBOT_ATTENDED"
  >("ALL");

  const filteredServers = useMemo(() => {
    if (roleFilter === "ALL") return data.servers;
    return data.servers.filter((s) => s.role === roleFilter);
  }, [data.servers, roleFilter]);

  // Synchronized sticky bottom horizontal scrollbar state for Robot Automation Schedule
  const tableScrollRef = useRef<HTMLDivElement | null>(null);
  const tableRef = useRef<HTMLTableElement | null>(null);
  const stickyScrollRef = useRef<HTMLDivElement | null>(null);
  const syncSourceRef = useRef<"table" | "sticky" | null>(null);
  const syncRafRef = useRef<number | null>(null);

  const [scrollMetrics, setScrollMetrics] = useState({
    scrollWidth: 0,
    hasOverflow: false,
    canLeft: false,
    canRight: false,
  });

  const measureTableScroll = useCallback(() => {
    const el = tableScrollRef.current;
    if (!el) return;
    const scrollWidth = el.scrollWidth;
    const clientWidth = el.clientWidth;
    const scrollLeft = el.scrollLeft;
    const hasOverflow = scrollWidth > clientWidth + 1;
    const canLeft = scrollLeft > 2;
    const canRight = scrollLeft + clientWidth < scrollWidth - 2;

    setScrollMetrics((prev) => {
      if (
        prev.scrollWidth === scrollWidth &&
        prev.hasOverflow === hasOverflow &&
        prev.canLeft === canLeft &&
        prev.canRight === canRight
      ) {
        return prev;
      }
      return { scrollWidth, hasOverflow, canLeft, canRight };
    });

    if (
      stickyScrollRef.current &&
      syncSourceRef.current !== "sticky" &&
      Math.abs(stickyScrollRef.current.scrollLeft - scrollLeft) > 1
    ) {
      stickyScrollRef.current.scrollLeft = scrollLeft;
    }
  }, []);

  useEffect(() => {
    if (activeTab !== "schedule") return;
    const frame = requestAnimationFrame(measureTableScroll);
    const el = tableScrollRef.current;
    const tbl = tableRef.current;
    if (!el) {
      return () => cancelAnimationFrame(frame);
    }

    const observer = new ResizeObserver(() => {
      measureTableScroll();
    });
    observer.observe(el);
    if (tbl) observer.observe(tbl);
    window.addEventListener("resize", measureTableScroll);

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", measureTableScroll);
    };
  }, [activeTab, filteredServers.length, roleFilter, measureTableScroll]);

  useEffect(() => {
    return () => {
      if (syncRafRef.current !== null) {
        cancelAnimationFrame(syncRafRef.current);
      }
    };
  }, []);

  const releaseSyncLock = () => {
    if (syncRafRef.current !== null) {
      cancelAnimationFrame(syncRafRef.current);
    }
    syncRafRef.current = requestAnimationFrame(() => {
      syncSourceRef.current = null;
      syncRafRef.current = null;
    });
  };

  const handleTableScroll = () => {
    const tblEl = tableScrollRef.current;
    if (!tblEl) return;
    measureTableScroll();
    if (syncSourceRef.current === "sticky") return;
    if (stickyScrollRef.current) {
      syncSourceRef.current = "table";
      stickyScrollRef.current.scrollLeft = tblEl.scrollLeft;
      releaseSyncLock();
    }
  };

  const handleStickyScroll = () => {
    const stEl = stickyScrollRef.current;
    const tblEl = tableScrollRef.current;
    if (!stEl || !tblEl) return;
    if (syncSourceRef.current === "table") return;
    syncSourceRef.current = "sticky";
    tblEl.scrollLeft = stEl.scrollLeft;
    measureTableScroll();
    releaseSyncLock();
  };

  const nudgeHorizontal = (delta: number) => {
    const tblEl = tableScrollRef.current;
    if (!tblEl) return;
    tblEl.scrollBy({ left: delta, behavior: "smooth" });
  };

  const unattendedServers = useMemo(
    () =>
      filteredServers.filter((s) => s.role === ServerRole.ROBOT_UNATTENDED),
    [filteredServers],
  );
  const attendedServers = useMemo(
    () => filteredServers.filter((s) => s.role === ServerRole.ROBOT_ATTENDED),
    [filteredServers],
  );

  const exportQuery =
    roleFilter !== "ALL" ? `role=${encodeURIComponent(roleFilter)}` : "";

  const reportSlug =
    activeTab === "utilization" ? "fleet-utilization" : "fleet-schedule";
  const pdfHref = exportQuery
    ? `/reports/print/${reportSlug}?${exportQuery}`
    : `/reports/print/${reportSlug}`;
  const excelHref = exportQuery
    ? `/api/export/${reportSlug}?${exportQuery}`
    : `/api/export/${reportSlug}`;

  const renderServerUtilizationCard = (srv: FleetReportServerDto) => {
    const usedPct = Math.min(100, Math.max(0, srv.utilizationPct24h));
    const freePct = Math.min(100, Math.max(0, srv.freePct24h));
    const roleLabel = formatRoleShort(srv.role);
    const isUnused = srv.usedMinutes === 0;

    return (
      <Card
        key={srv.id}
        className="border-border/80 transition hover:border-[#00A39D]/50"
      >
        <CardHeader className="pb-2">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <CardTitle className="flex flex-wrap items-center gap-2 text-sm font-bold">
                <span className="truncate">{srv.displayName}</span>
                <span
                  className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                    srv.role === ServerRole.ROBOT_UNATTENDED
                      ? "bg-[#00A39D]/15 text-[#006D68] dark:text-[#5eead4]"
                      : "bg-[#F7941D]/15 text-amber-800 dark:text-amber-300"
                  }`}
                >
                  {roleLabel}
                </span>
              </CardTitle>
              <CardDescription className="mt-0.5 font-mono text-xs tabular-nums">
                {srv.hostname} • {srv.ipAddress}
              </CardDescription>
            </div>
            <span
              className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                isUnused
                  ? "border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                  : "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
              }`}
            >
              {isUnused ? "UNUSED (0%)" : `${srv.jobs.length} Usecase`}
            </span>
          </div>
        </CardHeader>

        <CardContent className="space-y-3 text-xs">
          {/* Real ServerNode specifications only — "—" if empty */}
          <div className="grid grid-cols-2 gap-1.5 rounded-lg border bg-muted/20 p-2 text-[11px] sm:grid-cols-4">
            <div>
              <div className="text-[10px] text-muted-foreground">Env</div>
              <div className="font-medium">
                {ENV_LABELS[srv.environment] ?? srv.environment}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-muted-foreground">RAM</div>
              <div className="font-mono font-semibold tabular-nums">
                {srv.ramGb !== null ? `${srv.ramGb} GB` : "—"}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-muted-foreground">CPU</div>
              <div className="flex items-center gap-1 font-mono font-semibold tabular-nums">
                <CpuIcon className="size-3 text-muted-foreground" />
                {srv.cpuCores !== null ? `${srv.cpuCores} Core` : "—"}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-muted-foreground">UiPath / OS</div>
              <div
                className="truncate font-mono text-[10px]"
                title={`${srv.uipathVersion ?? "—"} / ${srv.osVersion ?? "—"}`}
              >
                {srv.uipathVersion ?? srv.osVersion ?? "—"}
              </div>
            </div>
          </div>

          {/* USED % vs UNUSED % Progress Bar (24h / 1,440m reference) */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between font-mono text-[11px] tabular-nums">
              <span className="font-semibold text-[#006D68] dark:text-[#5eead4]">
                USED {usedPct}% ({srv.usedMinutes}m)
              </span>
              <span className="text-muted-foreground">
                UNUSED {freePct}% ({srv.freeMinutes}m)
              </span>
            </div>
            <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
              {usedPct > 0 && (
                <div
                  className="h-full bg-[#00A39D] transition-all"
                  style={{ width: `${usedPct}%` }}
                  title={`Used: ${srv.usedMinutes}m / 1.440m (${usedPct}%)`}
                />
              )}
              {freePct > 0 && (
                <div
                  className="h-full bg-slate-300/70 dark:bg-slate-700/70"
                  style={{ width: `${freePct}%` }}
                  title={`Unused: ${srv.freeMinutes}m / 1.440m (${freePct}%)`}
                />
              )}
            </div>
          </div>

          {/* Concise active schedule summary */}
          <div className="rounded-md border bg-card px-2.5 py-1.5 text-[11px] leading-relaxed text-muted-foreground">
            <span className="font-semibold text-foreground">Jadwal Aktif:</span>{" "}
            {srv.scheduleSummary}
          </div>
        </CardContent>
      </Card>
    );
  };

  return (
    <div className="space-y-4">
      <Tabs
        value={activeTab}
        onValueChange={(v) =>
          setActiveTab(v === "schedule" ? "schedule" : "utilization")
        }
        className="w-full gap-0"
      >
        <div className="sticky -top-4 z-30 -mx-4 -mt-4 space-y-3 border-b bg-background px-4 py-3 md:-top-6 md:-mx-6 md:-mt-6 md:px-6">
          {/* Header & Actions */}
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <div className="text-[11px] font-semibold tracking-wider text-[#00A39D] uppercase">
                Bank Syariah Indonesia • Operational Fleet Reports
              </div>
              <h1 className="text-2xl font-bold tracking-tight">
                RPA Fleet Reports (Per Server)
              </h1>
              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                Laporan operasional berbasis <strong>1 Server / Robot → Banyak Project / Usecase</strong> dengan perhitungan FIFO 24 jam (1.440 menit/hari)
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border bg-background p-0.5">
                {(
                  [
                    ["ALL", `All (${data.servers.length})`],
                    ["ROBOT_UNATTENDED", "Unattended"],
                    ["ROBOT_ATTENDED", "Attended"],
                  ] as const
                ).map(([val, label]) => (
                  <Button
                    key={val}
                    type="button"
                    size="xs"
                    variant={roleFilter === val ? "default" : "ghost"}
                    onClick={() => setRoleFilter(val)}
                  >
                    {label}
                  </Button>
                ))}
              </div>

              <a
                href={excelHref}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border bg-card px-3 text-xs font-medium hover:bg-muted"
              >
                <DownloadIcon className="size-3.5" />
                Export Excel (.xlsx)
              </a>

              <Link
                href={pdfHref}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#00A39D] px-3 text-xs font-medium text-white hover:bg-[#008C87]"
              >
                <PrinterIcon className="size-3.5" />
                Export PDF (Landscape)
              </Link>
            </div>
          </div>

          <TabsList>
            <TabsTrigger value="utilization">
              <ActivityIcon className="size-3.5" />
              Utilisasi RPA ({filteredServers.length} Server)
            </TabsTrigger>
            <TabsTrigger value="schedule">
              <CalendarRangeIcon className="size-3.5" />
              Robot Automation Schedule
            </TabsTrigger>
          </TabsList>
        </div>

        {/* TAB 1: UTILISASI RPA (4 KPI CARDS + 2-COLUMN SERVER GRID) */}
        <TabsContent value="utilization" className="space-y-5 pt-4">
          {/* 4 Corporate KPI Cards */}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Card className="border-t-2 border-t-[#00A39D]">
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center justify-between text-xs font-medium">
                  <span>Robots in Inventory</span>
                  <BotIcon className="size-4 text-[#00A39D]" />
                </CardDescription>
                <CardTitle className="font-mono text-2xl font-bold tabular-nums">
                  {data.kpis.robotsInInventory}
                </CardTitle>
              </CardHeader>
              <CardContent className="font-mono text-xs tabular-nums text-muted-foreground">
                <span className="font-semibold text-[#006D68] dark:text-[#5eead4]">
                  {data.kpis.unattendedCount} Unattended
                </span>{" "}
                •{" "}
                <span className="font-semibold text-amber-700 dark:text-amber-300">
                  {data.kpis.attendedCount} Attended
                </span>
              </CardContent>
            </Card>

            <Card className="border-t-2 border-t-emerald-500">
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center justify-between text-xs font-medium">
                  <span>Project with Active Schedule</span>
                  <CalendarCheck2Icon className="size-4 text-emerald-600" />
                </CardDescription>
                <CardTitle className="font-mono text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                  {data.kpis.projectsWithActiveSchedule}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Dari{" "}
                <span className="font-mono font-semibold tabular-nums text-foreground">
                  {data.kpis.totalProjectsEvaluated}
                </span>{" "}
                project/usecase non-retired
              </CardContent>
            </Card>

            <Card className="border-t-2 border-t-[#F7941D]">
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center justify-between text-xs font-medium">
                  <span>Project No Active Schedule</span>
                  <CalendarOffIcon className="size-4 text-[#F7941D]" />
                </CardDescription>
                <CardTitle className="font-mono text-2xl font-bold tabular-nums text-amber-700 dark:text-amber-300">
                  {data.kpis.projectsNoActiveSchedule}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Project/usecase tanpa jadwal bot aktif
              </CardContent>
            </Card>

            <Card className="border-t-2 border-t-slate-400">
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center justify-between text-xs font-medium">
                  <span>Unused Robot</span>
                  <ServerOffIcon className="size-4 text-slate-500" />
                </CardDescription>
                <CardTitle className="font-mono text-2xl font-bold tabular-nums">
                  {data.kpis.unusedRobots}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Server robot aktif dengan utilisasi 0% (1.440m free)
              </CardContent>
            </Card>
          </div>

          {filteredServers.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-xs text-muted-foreground">
                Tidak ada server robot yang cocok dengan filter aktif.
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-5">
              {unattendedServers.length > 0 && (
                <section className="space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#006D68] dark:text-[#5eead4]">
                    <ServerIcon className="size-3.5" />
                    Unattended Robot Servers ({unattendedServers.length})
                  </div>
                  <div className="grid gap-3 md:grid-cols-2">
                    {unattendedServers.map(renderServerUtilizationCard)}
                  </div>
                </section>
              )}

              {attendedServers.length > 0 && (
                <section className="space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-amber-700 dark:text-amber-300">
                    <ServerIcon className="size-3.5" />
                    Attended Robot Servers ({attendedServers.length})
                  </div>
                  <div className="grid gap-3 md:grid-cols-2">
                    {attendedServers.map(renderServerUtilizationCard)}
                  </div>
                </section>
              )}
            </div>
          )}
        </TabsContent>

        {/* TAB 2: ROBOT AUTOMATION SCHEDULE (24H MATRIX PER SERVER -> MANY USECASES) */}
        <TabsContent value="schedule" className="space-y-3 pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>
              Matriks jadwal 24 jam WIB per server robot berdasarkan hasil penempatan <strong>FIFO Timeline Engine</strong>.
            </span>
            <div className="flex flex-wrap items-center gap-3 text-[11px]">
              {SCHEDULE_SLOT_LEGEND.map((item) => (
                <span key={item.label} className="inline-flex items-center gap-1">
                  <span className={`size-2.5 rounded-xs border ${item.swatchClass}`} />
                  {item.label}
                </span>
              ))}
            </div>
          </div>

          {/* Wrapper without overflow-hidden so sticky bottom scrollbar stays pinned to <main> viewport */}
          <div className="relative rounded-xl border bg-card">
            <div className="relative">
              <div
                ref={tableScrollRef}
                onScroll={handleTableScroll}
                className="w-full max-w-full overflow-x-auto rounded-xl [scrollbar-width:none] [&::-webkit-scrollbar]:hidden print:overflow-visible"
              >
                <table
                  ref={tableRef}
                  className="w-max min-w-full border-collapse text-[11px]"
                >
              <thead>
                <tr className="border-b bg-slate-100 text-[10px] font-bold uppercase tracking-wider text-slate-700 dark:bg-muted dark:text-foreground">
                  <th colSpan={2} className="border-r px-3 py-2 text-left">
                    PROJECT DETAILS
                  </th>
                  <th className="border-r px-3 py-2 text-left">PUBLISHED</th>
                  <th colSpan={24} className="px-3 py-2 text-center">
                    DETAIL TIME (24 JAM WIB)
                  </th>
                </tr>
                <tr className="border-b bg-muted/40 text-[10px] font-semibold">
                  <th className="sticky left-0 z-[5] min-w-56 w-56 border-r bg-muted/95 px-2.5 py-1.5 text-left backdrop-blur-xs">
                    Task Name
                  </th>
                  <th className="min-w-60 w-60 border-r px-2.5 py-1.5 text-left">
                    Description
                  </th>
                  <th className="min-w-52 w-52 border-r px-2.5 py-1.5 text-left">
                    Time Scheduler
                  </th>
                  {SCHEDULE_HOURS_ORDER.map((h) => (
                    <th
                      key={h}
                      className="min-w-12 w-12 border-r border-border/50 px-1 py-1.5 text-center font-mono tabular-nums last:border-r-0"
                    >
                      {String(h).padStart(2, "0")}:00
                    </th>
                  ))}
                </tr>
              </thead>

              <tbody>
                {filteredServers.length === 0 ? (
                  <tr>
                    <td
                      colSpan={27}
                      className="py-10 text-center text-xs text-muted-foreground"
                    >
                      Tidak ada server robot sesuai filter.
                    </td>
                  </tr>
                ) : (
                  filteredServers.map((srv) => {
                    const roleLabel = formatRoleShort(srv.role);
                    return (
                      <ServerScheduleGroupRows
                        key={srv.id}
                        srv={srv}
                        roleLabel={roleLabel}
                      />
                    );
                  })
                )}
              </tbody>
            </table>
              </div>

              {/* Left / Right horizontal scroll fade cues */}
              {scrollMetrics.canLeft && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-0 z-[6] w-5 rounded-l-xl bg-gradient-to-r from-slate-900/12 to-transparent dark:from-black/35 print:hidden"
                />
              )}
              {scrollMetrics.canRight && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 right-0 z-[6] w-6 rounded-r-xl bg-gradient-to-l from-slate-900/15 to-transparent dark:from-black/40 print:hidden"
                />
              )}
            </div>

            {/* Sticky Bottom Horizontal Scrollbar Bar (always accessible without scrolling to table bottom) */}
            {scrollMetrics.hasOverflow && (
              <div className="sticky -bottom-4 z-20 flex items-center gap-2 rounded-b-xl border-t border-slate-200 bg-white/95 px-2.5 py-2 shadow-[0_-4px_12px_rgba(15,23,42,0.08)] backdrop-blur-sm md:-bottom-6 dark:border-slate-700 dark:bg-slate-900/95 print:hidden">
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="outline"
                    disabled={!scrollMetrics.canLeft}
                    onClick={() => nudgeHorizontal(-320)}
                    aria-label="Geser jadwal ke kiri"
                    title="Geser ke kiri"
                  >
                    <ChevronLeftIcon className="size-3.5" />
                  </Button>
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="outline"
                    disabled={!scrollMetrics.canRight}
                    onClick={() => nudgeHorizontal(320)}
                    aria-label="Geser jadwal ke kanan"
                    title="Geser ke kanan"
                  >
                    <ChevronRightIcon className="size-3.5" />
                  </Button>
                </div>

                <span className="hidden shrink-0 text-[11px] font-medium text-muted-foreground md:inline">
                  Geser jadwal (01:00–24:00 WIB)
                </span>

                <div
                  ref={stickyScrollRef}
                  onScroll={handleStickyScroll}
                  aria-label="Horizontal scrollbar untuk matriks jadwal"
                  className="sticky-h-scrollbar min-w-0 flex-1 overflow-x-auto overflow-y-hidden"
                >
                  <div
                    style={{
                      width: `${Math.max(scrollMetrics.scrollWidth, 1)}px`,
                      height: "1px",
                    }}
                  />
                </div>
              </div>
            )}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function ServerScheduleGroupRows({
  srv,
  roleLabel,
}: {
  srv: FleetReportServerDto;
  roleLabel: string;
}) {
  return (
    <>
      {/* Dark Tosca Server Group Header */}
      <tr className="border-y bg-teal-800 text-white">
        <td
          colSpan={27}
          style={{ backgroundColor: "#006B66", color: "#ffffff" }}
          className="bg-teal-800 px-3 py-2 font-mono text-xs font-bold text-white"
        >
          <div className="flex items-center justify-between gap-4">
            <span className="sticky left-3 inline-flex items-center gap-2 whitespace-nowrap">
              <span>
                {srv.displayName || srv.hostname} {roleLabel} ({srv.ipAddress})
              </span>
              <span className="font-normal text-teal-100">
                • Used {srv.utilizationPct24h}% ({srv.usedMinutes}m / {srv.jobs.length} jobs)
              </span>
            </span>
            <span className="whitespace-nowrap text-[11px] font-normal text-teal-100">
              {srv.hostname} • Free {srv.freePct24h}% ({srv.freeMinutes}m)
            </span>
          </div>
        </td>
      </tr>

      {srv.jobs.length === 0 ? (
        <tr className="border-b bg-muted/10">
          <td
            colSpan={27}
            className="px-3 py-2.5 text-xs italic text-muted-foreground"
          >
            Belum ada project/usecase terjadwal di server ini (100% idle / 1.440m free).
          </td>
        </tr>
      ) : (
        srv.jobs.map((job) => (
          <tr
            key={job.robotId}
            className="border-b align-top hover:bg-muted/20"
          >
            <td className="sticky left-0 z-[5] border-r bg-card px-2.5 py-2">
              <Link
                href={`/projects/${job.projectId}`}
                className="font-medium text-foreground hover:text-[#00A39D] hover:underline"
              >
                {job.projectName}
              </Link>
              <div className="mt-1 flex flex-wrap items-center gap-1 text-[11px] leading-tight">
                <span className="font-mono text-muted-foreground">
                  {job.projectCode}
                </span>
                <span
                  className={`inline-flex items-center rounded-full border px-1.5 py-0.5 text-[10px] font-medium leading-none ${LIFECYCLE_META[job.lifecycleStatus]?.badgeClass ?? ""}`}
                >
                  {formatScheduleLifecycleLabel(job.lifecycleStatus)}
                </span>
                <span
                  className={`inline-flex items-center rounded-full border px-1.5 py-0.5 text-[10px] font-medium leading-none ${BOT_STATUS_META[job.operationalStatus]?.badgeClass ?? ""}`}
                >
                  {formatScheduleBotStatusLabel(job.operationalStatus)}
                </span>
              </div>
            </td>
            <td
              className="max-w-60 border-r px-2.5 py-2 text-[11px] leading-snug text-muted-foreground"
              title={job.projectDescription ?? undefined}
            >
              <p className="line-clamp-3">
                {job.projectDescription?.trim() || "—"}
              </p>
            </td>
            <td className="border-r px-2.5 py-2 text-[10px] leading-snug text-muted-foreground">
              {job.timeSchedulerLabel}
            </td>
            {SCHEDULE_HOURS_ORDER.map((h) => {
              const slots = job.hourlySlots[h] ?? [];
              const isActive = slots.length > 0;
              const slotTone = isActive
                ? getScheduleSlotTone(job.lifecycleStatus, job.operationalStatus)
                : null;
              return (
                <td
                  key={h}
                  className={`border-r border-border/40 px-1 py-1.5 text-center font-mono text-[10px] tabular-nums last:border-r-0 ${
                    slotTone ? `${slotTone.cellClass} font-semibold` : ""
                  }`}
                  title={
                    isActive
                      ? `${job.projectName} @ ${String(h).padStart(2, "0")}:00 — ${slots.join(", ")} WIB`
                      : undefined
                  }
                >
                  {isActive ? (
                    <div className="flex flex-col gap-0.5 leading-tight">
                      {slots.slice(0, 3).map((lbl) => (
                        <span key={lbl}>{lbl}</span>
                      ))}
                      {slots.length > 3 && (
                        <span className="text-[9px] opacity-75">
                          +{slots.length - 3}
                        </span>
                      )}
                    </div>
                  ) : null}
                </td>
              );
            })}
          </tr>
        ))
      )}
    </>
  );
}
