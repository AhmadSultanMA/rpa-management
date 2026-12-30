"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo } from "react";
import type { LifecycleStatus, Priority } from "@prisma/client";
import {
  ArrowRightIcon,
  CalendarIcon,
  LayersIcon,
  SparklesIcon,
} from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export interface PlanRpaProjectDto {
  id: string;
  projectName: string;
  businessUnit: string;
  lifecycleStatus: LifecycleStatus;
  priority: Priority;
  description: string | null;
  targetGoLiveDate: string | null; // Strict UTC ISO YYYY-MM-DD from Project.targetGoLiveDate
}

const STATUS_RANK: Record<LifecycleStatus, number> = {
  LIVE: 0,
  DEPLOYMENT: 1,
  PTR: 2,
  RCB: 3,
  SIT_UAT: 4,
  TMP: 5,
  DEVELOPMENT: 6,
  WAITING_CR: 7,
  FS_MEETING: 8,
  NOT_STARTED: 9,
  ON_HOLD: 10,
  RETIRED: 11,
};

function extractYearUtc(isoDate: string | null): number | null {
  if (!isoDate) return null;
  const yearStr = isoDate.slice(0, 4);
  if (!/^\d{4}$/.test(yearStr)) return null;
  return Number(yearStr);
}

export function PlanRpaSummary({
  projects,
  currentYearUtc,
}: {
  projects: PlanRpaProjectDto[];
  currentYearUtc: number;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();

  // Extract unique years strictly from Project.targetGoLiveDate (sorted descending, never hardcoded)
  const availableYears = useMemo(() => {
    const yearSet = new Set<number>();
    for (const p of projects) {
      const y = extractYearUtc(p.targetGoLiveDate);
      if (y !== null) yearSet.add(y);
    }
    return Array.from(yearSet).sort((a, b) => b - a);
  }, [projects]);

  // Default year: currentYear + 1 if present in targetGoLiveDate, else latest available year
  const defaultYear = useMemo(() => {
    const nextYear = currentYearUtc + 1;
    if (availableYears.includes(nextYear)) return nextYear;
    if (availableYears.length > 0) return availableYears[0];
    return nextYear;
  }, [availableYears, currentYearUtc]);

  const rawParam = searchParams.get("targetYear")?.trim() ?? "";
  const selectedYear =
    /^\d{4}$/.test(rawParam) ? Number(rawParam) : defaultYear;

  const handleYearChange = (val: string) => {
    if (!val || Number(val) === defaultYear) {
      router.replace(pathname, { scroll: false });
      return;
    }
    const next = new URLSearchParams();
    next.set("targetYear", val);
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  };

  // Single source of calculation for Header + Column 1 + Column 2 + Column 3
  const metrics = useMemo(() => {
    const nonRetired = projects.filter((p) => p.lifecycleStatus !== "RETIRED");
    const retiredCount = projects.length - nonRetired.length;
    const liveCount = projects.filter((p) => p.lifecycleStatus === "LIVE").length;
    const onHoldCount = projects.filter(
      (p) => p.lifecycleStatus === "ON_HOLD",
    ).length;
    const inFlightCount = Math.max(
      0,
      projects.length - liveCount - onHoldCount - retiredCount,
    );

    const noTargetCount = nonRetired.filter(
      (p) => extractYearUtc(p.targetGoLiveDate) === null,
    ).length;

    // 1. Use Case Baru (Y): targetGoLiveDate in Y, excluding LIVE and RETIRED
    const newUseCases = projects.filter(
      (p) =>
        extractYearUtc(p.targetGoLiveDate) === selectedYear &&
        p.lifecycleStatus !== "LIVE" &&
        p.lifecycleStatus !== "RETIRED",
    );

    // Reconciliation info: projects targeting Y that are already LIVE
    const liveInSelectedYear = projects.filter(
      (p) =>
        extractYearUtc(p.targetGoLiveDate) === selectedYear &&
        p.lifecycleStatus === "LIVE",
    ).length;

    // 2. Use Case Eksisting (<= Y-1): targetGoLiveDate < Y, excluding RETIRED (LIVE stays included)
    const existingUseCases = projects.filter((p) => {
      const y = extractYearUtc(p.targetGoLiveDate);
      return y !== null && y < selectedYear && p.lifecycleStatus !== "RETIRED";
    });

    const existingLabel = `Eksisting ≤ ${selectedYear - 1}`;

    // Unit counts for newUseCases (using Project.businessUnit)
    const unitMap = new Map<string, number>();
    for (const p of newUseCases) {
      const unit = p.businessUnit?.trim() || "OTHER";
      unitMap.set(unit, (unitMap.get(unit) ?? 0) + 1);
    }
    const unitRanking = Array.from(unitMap.entries())
      .map(([unit, count]) => ({ unit, count }))
      .sort((a, b) => b.count - a.count || a.unit.localeCompare(b.unit));

    // Top 4 bars + Lainnya for Column 1 horizontal bar chart
    const top4Units = unitRanking.slice(0, 4);
    const othersAfter4 = unitRanking.slice(4);
    const othersAfter4Count = othersAfter4.reduce((s, u) => s + u.count, 0);
    const barItems: Array<{
      label: string;
      unit: string | null;
      count: number;
      tooltip?: string;
    }> = [
      ...top4Units.map((u) => ({
        label: u.unit,
        unit: u.unit,
        count: u.count,
      })),
      ...(othersAfter4Count > 0
        ? [
            {
              label: "Lainnya",
              unit: null,
              count: othersAfter4Count,
              tooltip: othersAfter4
                .map((u) => `${u.unit}: ${u.count}`)
                .join(" • "),
            },
          ]
        : []),
    ];
    const maxBarCount = Math.max(1, ...barItems.map((b) => b.count));

    // Top 3 + rest for Header subtitle & Column 2
    const top3Units = unitRanking.slice(0, 3);
    const top3Sum = top3Units.reduce((s, u) => s + u.count, 0);
    const restAfter3 = unitRanking.slice(3);
    const restAfter3Sum = restAfter3.reduce((s, u) => s + u.count, 0);

    // Top 2 + rest summary line
    const top2Units = unitRanking.slice(0, 2);
    const restAfter2Sum = unitRanking
      .slice(2)
      .reduce((s, u) => s + u.count, 0);

    // 4. Top Use Cases for Column 3: strictly from newUseCases with priority === "HIGH"
    const highNewUseCases = [...newUseCases]
      .filter((p) => p.priority === "HIGH")
      .sort((a, b) => {
        const sDiff =
          (STATUS_RANK[a.lifecycleStatus] ?? 99) -
          (STATUS_RANK[b.lifecycleStatus] ?? 99);
        if (sDiff !== 0) return sDiff;
        const dA = a.targetGoLiveDate ?? "9999-12-31";
        const dB = b.targetGoLiveDate ?? "9999-12-31";
        return dA.localeCompare(dB) || a.projectName.localeCompare(b.projectName);
      });
    const topUseCases = highNewUseCases.slice(0, 6);

    return {
      liveCount,
      inFlightCount,
      onHoldCount,
      retiredCount,
      noTargetCount,
      liveInSelectedYear,
      newCount: newUseCases.length,
      existingCount: existingUseCases.length,
      totalActive: existingUseCases.length + newUseCases.length,
      existingLabel,
      unitCount: unitRanking.length,
      unitRanking,
      barItems,
      maxBarCount,
      top2Units,
      restAfter2Sum,
      top3Units,
      top3Sum,
      restAfter3,
      restAfter3Sum,
      highNewCount: highNewUseCases.length,
      topUseCases,
    };
  }, [projects, selectedYear]);

  const buildUnitHref = (unit: string | null) =>
    unit ? `/projects?unit=${encodeURIComponent(unit)}` : "/projects";

  const subtitleText =
    metrics.newCount === 0
      ? `Belum ada use case dengan Target Go Live tahun ${selectedYear}.`
      : metrics.top3Units.length > 0
        ? `${metrics.newCount} use case masuk target ${selectedYear} — ${metrics.top3Sum} di antaranya dari ${metrics.top3Units.map((u) => u.unit).join(", ")}`
        : `${metrics.newCount} use case masuk target ${selectedYear}.`;

  const top2Summary =
    metrics.unitRanking.length === 0
      ? "Belum ada distribusi Project Owner"
      : [
          ...metrics.top2Units.map((u) => `${u.unit} ${u.count}`),
          ...(metrics.restAfter2Sum > 0
            ? [`Lainnya ${metrics.restAfter2Sum}`]
            : []),
        ].join(" | ");

  const col3DistItems =
    metrics.unitRanking.length === 0
      ? []
      : [
          ...metrics.top3Units.map((u) => `${u.unit} ${u.count}`),
          ...(metrics.restAfter3Sum > 0
            ? [`Lainnya ${metrics.restAfter3Sum}`]
            : []),
        ];

  const dropdownYears = availableYears.includes(selectedYear)
    ? availableYears
    : [selectedYear, ...availableYears].sort((a, b) => b - a);

  return (
    <Card className="border-[#00A39D]/30 bg-linear-to-br from-[#00A39D]/[0.04] via-card to-[#F7941D]/[0.04]">
      {/* Section Header */}
      <CardHeader className="border-b border-[#00A39D]/20 pb-3">
        <div className="flex flex-col gap-2.5">
          {/* Row 1: Title/Subtitle (left) + Target Year Dropdown & CTA (right, always pinned) */}
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-semibold tracking-wider text-[#00A39D] uppercase">
                Bank Syariah Indonesia • Strategic Portfolio
              </div>
              <CardTitle className="mt-0.5 text-lg font-bold tracking-tight">
                Plan RPA {selectedYear}
              </CardTitle>
              <CardDescription className="mt-0.5 text-xs">
                {subtitleText}
              </CardDescription>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {/* Dynamic Target Go Live Year Dropdown */}
              <div className="inline-flex h-8 items-center gap-1.5 rounded-lg border bg-background px-2.5 text-xs">
                <CalendarIcon className="size-3.5 shrink-0 text-[#00A39D]" />
                <span className="text-muted-foreground">Target Go Live:</span>
                <select
                  aria-label="Filter Plan RPA by Target Go Live year"
                  value={String(selectedYear)}
                  onChange={(e) => handleYearChange(e.target.value)}
                  className="bg-transparent font-mono text-xs font-semibold text-foreground outline-none"
                >
                  {dropdownYears.map((y) => (
                    <option key={y} value={String(y)}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>

              <Link
                href="/projects"
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#00A39D]/40 bg-[#00A39D]/10 px-2.5 text-xs font-semibold text-[#006D68] transition hover:bg-[#00A39D]/20 dark:text-[#5eead4]"
              >
                Manage Usecase
                <ArrowRightIcon className="size-3.5" />
              </Link>
            </div>
          </div>

          {/* Row 2: Consistent status summary strip (never shifts across years) */}
          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] tabular-nums">
            <span className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 font-semibold text-emerald-700 dark:text-emerald-300">
              Live: {metrics.liveCount}
            </span>
            <span className="rounded-md border border-[#00A39D]/35 bg-[#00A39D]/10 px-2 py-1 font-semibold text-[#006D68] dark:text-[#5eead4]">
              In-Flight: {metrics.inFlightCount}
            </span>
            <span className="rounded-md border border-amber-500/35 bg-amber-500/10 px-2 py-1 font-semibold text-amber-700 dark:text-amber-300">
              On Hold: {metrics.onHoldCount}
            </span>
            <span className="rounded-md border bg-muted px-2 py-1 text-muted-foreground">
              Retired: {metrics.retiredCount}
            </span>
            {metrics.noTargetCount > 0 && (
              <span className="rounded-md border border-slate-400/30 bg-slate-500/10 px-2 py-1 text-slate-600 dark:text-slate-300">
                Tanpa Target: {metrics.noTargetCount}
              </span>
            )}
            {metrics.liveInSelectedYear > 0 && (
              <span className="rounded-md border border-emerald-500/25 bg-emerald-500/[0.06] px-2 py-1 text-emerald-700/90 dark:text-emerald-300/90">
                Live di {selectedYear}: {metrics.liveInSelectedYear}
              </span>
            )}
          </div>
        </div>
      </CardHeader>

      {/* 3-Column Executive Layout */}
      <CardContent className="grid gap-4 pt-4 lg:grid-cols-3">
        {/* COLUMN 1: USE CASE BARU <Y> */}
        <div className="flex flex-col justify-between rounded-xl border border-t-4 border-t-slate-500 bg-card p-4 shadow-2xs">
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <span className="flex size-5 items-center justify-center rounded-full bg-slate-600 font-mono text-[11px] font-bold text-white">
                1
              </span>
              <h3 className="text-xs font-bold tracking-wider text-slate-700 uppercase dark:text-slate-200">
                Use Case Baru {selectedYear}
              </h3>
            </div>

            <div className="flex items-baseline gap-2.5">
              <span className="font-mono text-4xl font-bold tabular-nums tracking-tight text-foreground">
                {metrics.newCount}
              </span>
              <div className="text-xs leading-snug text-muted-foreground">
                <div className="font-semibold text-foreground">Use Case Baru</div>
                <div>Rekap Aktif {selectedYear}</div>
              </div>
            </div>

            <p className="text-[11px] leading-relaxed text-muted-foreground">
              {metrics.unitCount > 0 ? (
                <>
                  Tersebar pada{" "}
                  <strong className="text-foreground">
                    {metrics.unitCount} Project Owner
                  </strong>{" "}
                  (
                  {metrics.top2Units.map((u) => `${u.unit} ${u.count}`).join(" + ")}
                  {metrics.restAfter2Sum > 0
                    ? ` + ${metrics.restAfter2Sum} lainnya`
                    : ""}
                  )
                </>
              ) : (
                `Tidak ada Project Owner dengan Target Go Live ${selectedYear}.`
              )}
            </p>

            {/* Horizontal Bar Chart (Top 4 + Lainnya) */}
            <div className="space-y-2.5 border-t pt-3">
              {metrics.barItems.length === 0 ? (
                <div className="py-6 text-center text-xs text-muted-foreground">
                  Belum ada data target {selectedYear}.
                </div>
              ) : (
                metrics.barItems.map((bar) => {
                  const widthPct = Math.max(
                    8,
                    Math.round((bar.count / metrics.maxBarCount) * 100),
                  );
                  return (
                    <Link
                      key={bar.label}
                      href={buildUnitHref(bar.unit)}
                      title={
                        bar.tooltip
                          ? `${bar.label} (${bar.count}): ${bar.tooltip}`
                          : `Lihat ${bar.count} usecase unit ${bar.label} di Manage Usecase`
                      }
                      className="group block space-y-1 rounded-md p-1 transition hover:bg-muted/50"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="truncate font-mono font-semibold text-foreground group-hover:text-[#00A39D]">
                          {bar.label}
                        </span>
                        <span className="font-mono font-bold tabular-nums text-[#006D68] dark:text-[#5eead4]">
                          {bar.count}
                        </span>
                      </div>
                      <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            bar.unit === null
                              ? "bg-slate-400 dark:bg-slate-500"
                              : "bg-[#00A39D] group-hover:bg-[#008C87]"
                          }`}
                          style={{ width: `${widthPct}%` }}
                        />
                      </div>
                    </Link>
                  );
                })
              )}
            </div>
          </div>

          <div className="mt-4 border-t pt-2.5 text-[11px] text-muted-foreground">
            Klik batang unit untuk membuka daftar terfilter di{" "}
            <Link
              href="/projects"
              className="font-medium text-[#00A39D] hover:underline"
            >
              Manage Usecase
            </Link>
            .
          </div>
        </div>

        {/* COLUMN 2: KOMPOSISI PORTFOLIO */}
        <div className="flex flex-col justify-between rounded-xl border border-t-4 border-t-[#00A39D] bg-card p-4 shadow-2xs">
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <span className="flex size-5 items-center justify-center rounded-full bg-[#00A39D] font-mono text-[11px] font-bold text-white">
                2
              </span>
              <h3 className="text-xs font-bold tracking-wider text-[#006D68] uppercase dark:text-[#5eead4]">
                Komposisi Portfolio
              </h3>
            </div>

            {/* Top: 2 Mini KPI Cards */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-lg border bg-muted/20 p-2.5">
                <div className="font-mono text-2xl font-bold tabular-nums text-[#00A39D]">
                  {metrics.existingCount}
                </div>
                <div className="mt-0.5 text-xs font-semibold text-foreground">
                  {metrics.existingLabel}
                </div>
                <div className="text-[10px] leading-snug text-muted-foreground">
                  Use case sebelum {selectedYear} pada rekap aktif
                </div>
              </div>
              <div className="rounded-lg border border-[#00A39D]/25 bg-[#00A39D]/[0.06] p-2.5">
                <div className="font-mono text-2xl font-bold tabular-nums text-[#006D68] dark:text-[#5eead4]">
                  {metrics.totalActive}
                </div>
                <div className="mt-0.5 text-xs font-semibold text-foreground">
                  Total s.d. {selectedYear}
                </div>
                <div className="font-mono text-[10px] tabular-nums text-muted-foreground">
                  {metrics.existingCount} eksisting + {metrics.newCount} baru
                </div>
              </div>
            </div>

            {/* Middle: Compact Project Owner Summary Card */}
            <div className="rounded-lg border bg-muted/20 px-3 py-2.5">
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-mono text-xl font-bold tabular-nums text-foreground">
                  {metrics.newCount}
                </span>
                <span className="text-[11px] font-semibold text-muted-foreground">
                  Project Owner ({metrics.unitCount} unit)
                </span>
              </div>
              <div
                title={top2Summary}
                className="mt-1 truncate font-mono text-[11px] text-muted-foreground"
              >
                {top2Summary}
              </div>
            </div>

            {/* Bottom: Top 3 Units (clean, NO PRJ-xxx list) + Others */}
            <div className="space-y-2.5 border-t pt-3">
              <div>
                <div className="mb-1.5 text-[10px] font-bold tracking-wider text-muted-foreground uppercase">
                  Beban Terbesar ({metrics.top3Sum})
                </div>
                {metrics.top3Units.length === 0 ? (
                  <p className="text-xs text-muted-foreground">—</p>
                ) : (
                  <div className="space-y-1.5">
                    {metrics.top3Units.map((u) => {
                      const pct =
                        metrics.newCount > 0
                          ? Math.max(
                              6,
                              Math.round((u.count / metrics.newCount) * 100),
                            )
                          : 0;
                      return (
                        <Link
                          key={u.unit}
                          href={buildUnitHref(u.unit)}
                          title={`${u.unit} (${u.count} use case)`}
                          className="group flex items-center gap-2 text-xs"
                        >
                          <span
                            title={u.unit}
                            className="w-16 shrink-0 truncate font-mono font-semibold text-foreground group-hover:text-[#00A39D]"
                          >
                            {u.unit}
                          </span>
                          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                            <div
                              className="h-full rounded-full bg-[#00A39D]/80"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="w-8 shrink-0 text-right font-mono font-semibold tabular-nums text-muted-foreground">
                            {u.count}
                          </span>
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>

              {metrics.restAfter3Sum > 0 && (
                <div>
                  <div className="mb-0.5 text-[10px] font-bold tracking-wider text-muted-foreground uppercase">
                    Project Owner Lainnya ({metrics.restAfter3Sum})
                  </div>
                  <p
                    title={metrics.restAfter3.map((u) => u.unit).join(", ")}
                    className="truncate text-[11px] text-muted-foreground"
                  >
                    {metrics.restAfter3.map((u) => u.unit).join(", ")} (
                    <span className="font-mono font-semibold tabular-nums text-foreground">
                      {metrics.restAfter3Sum}
                    </span>
                    )
                  </p>
                </div>
              )}
            </div>
          </div>

          <div className="mt-4 border-t pt-2.5">
            <Link
              href="/projects"
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#00A39D] hover:underline"
            >
              Lihat detail di Manage Usecase
              <ArrowRightIcon className="size-3.5" />
            </Link>
          </div>
        </div>

        {/* COLUMN 3: TOP USE CASE */}
        <div className="flex flex-col justify-between rounded-xl border border-t-4 border-t-[#F7941D] bg-card p-4 shadow-2xs">
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <span className="flex size-5 items-center justify-center rounded-full bg-[#F7941D] font-mono text-[11px] font-bold text-white">
                3
              </span>
              <h3 className="text-xs font-bold tracking-wider text-amber-700 uppercase dark:text-amber-300">
                Top Use Case
              </h3>
            </div>

            <div className="flex items-baseline gap-2.5">
              <span className="font-mono text-4xl font-bold tabular-nums tracking-tight text-[#F7941D]">
                {metrics.newCount}
              </span>
              <div className="text-xs leading-snug text-muted-foreground">
                <div className="font-semibold text-foreground">
                  Use case baru {selectedYear}
                </div>
                <div>dari {metrics.totalActive} total portfolio</div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 rounded-md bg-muted/40 px-2.5 py-1.5 font-mono text-[10.5px] leading-relaxed text-muted-foreground">
              {col3DistItems.length === 0 ? (
                <span>Belum ada use case baru pada tahun terpilih</span>
              ) : (
                col3DistItems.map((item, i) => (
                  <span key={item} className="inline-flex items-center gap-1.5">
                    {i > 0 && (
                      <span aria-hidden="true" className="text-muted-foreground/50">
                        |
                      </span>
                    )}
                    <span>{item}</span>
                  </span>
                ))
              )}
            </div>

            {/* Sub-label explaining HIGH-priority scope for the list below */}
            <div className="border-t pt-2.5">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-[10px] font-bold tracking-wider text-amber-700 uppercase dark:text-amber-300">
                  {metrics.highNewCount > 6
                    ? `Prioritas HIGH • Menampilkan 6 dari ${metrics.highNewCount}`
                    : `Prioritas HIGH (${metrics.highNewCount} use case)`}
                </span>
              </div>

              {/* Compact Top 6 HIGH-Priority Use Case List */}
              {metrics.topUseCases.length === 0 ? (
                <div className="flex items-center justify-center rounded-lg border border-dashed px-3 py-7 text-center text-xs text-muted-foreground">
                  Belum ada use case baru berprioritas HIGH pada target{" "}
                  {selectedYear}.
                </div>
              ) : (
                <ol className="space-y-2">
                  {metrics.topUseCases.map((uc, idx) => (
                    <li key={uc.id}>
                      <Link
                        href={`/projects/${uc.id}`}
                        className="group flex items-start gap-2.5 rounded-lg p-1.5 transition hover:bg-muted/50"
                      >
                        <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-muted font-mono text-[10px] font-bold text-muted-foreground group-hover:bg-[#00A39D] group-hover:text-white">
                          {idx + 1}
                        </span>
                        <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md bg-[#00A39D]/12 text-[#00A39D]">
                          {idx === 0 ? (
                            <SparklesIcon className="size-3.5" />
                          ) : (
                            <LayersIcon className="size-3.5" />
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="line-clamp-1 text-xs font-semibold text-foreground group-hover:text-[#00A39D]">
                            {uc.projectName}
                          </div>
                          <div className="font-mono text-[10px] text-muted-foreground">
                            {uc.priority} | {uc.businessUnit} | Tahun {selectedYear}
                          </div>
                          {uc.description && (
                            <p className="line-clamp-1 text-[11px] text-muted-foreground/90">
                              {uc.description}
                            </p>
                          )}
                        </div>
                      </Link>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
