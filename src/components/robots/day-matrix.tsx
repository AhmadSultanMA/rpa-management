"use client";

import { useMemo, useState } from "react";
import { BotStatus, Priority, ScheduleFreq } from "@prisma/client";
import { AlertTriangleIcon, ClockIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatMinuteWib } from "@/lib/format";
import {
  buildFleetBotTimelines,
  MINUTES_PER_DAY,
  PlacedTimelineBlock,
  TimelineJobInput,
} from "@/server/domain/capacity-guard/robot-timeline";
import type { DayCode } from "@/server/excel/normalize/schedule";

export interface MatrixRobotInput {
  id: string;
  robotName: string;
  projectId?: string;
  projectCode?: string;
  projectName?: string;
  projectPriority?: Priority;
  serverId: string | null;
  serverIp: string | null;
  serverHostname: string | null;
  serverDisplayName?: string | null;
  operationalStatus: BotStatus;
  scheduleFrequency?: ScheduleFreq | string;
  activeDays?: string[];
  monthDays?: number[] | null;
  intervalMinutes?: number | null;
  windowStartMin?: number | null;
  windowEndMin?: number | null;
  durationMinutes: number;
  runSlots: number[];
  scheduleText?: string | null;
}

const HOURS = Array.from({ length: 24 }, (_, h) => h);
const FIVE_MIN_INTERVAL = 5;

function getBlockGridGeometry(block: PlacedTimelineBlock): {
  leftPct: number;
  widthPct: number;
} {
  const clippedStart = Math.max(0, Math.min(MINUTES_PER_DAY, block.effectiveStart));
  const clippedEnd = Math.max(
    clippedStart,
    Math.min(MINUTES_PER_DAY, block.effectiveEnd),
  );
  const snappedStart =
    Math.floor(clippedStart / FIVE_MIN_INTERVAL) * FIVE_MIN_INTERVAL;
  const snappedEnd = Math.min(
    MINUTES_PER_DAY,
    Math.max(
      snappedStart + FIVE_MIN_INTERVAL,
      Math.ceil(clippedEnd / FIVE_MIN_INTERVAL) * FIVE_MIN_INTERVAL,
    ),
  );
  return {
    leftPct: (snappedStart / MINUTES_PER_DAY) * 100,
    widthPct: ((snappedEnd - snappedStart) / MINUTES_PER_DAY) * 100,
  };
}

export function DayMatrix({
  robots,
  mode = "WHAT_IF",
  compact = false,
}: {
  robots: MatrixRobotInput[];
  mode?: "LIVE" | "WHAT_IF";
  compact?: boolean;
}) {
  const [granularity, setGranularity] = useState<"hour" | "5m">("hour");
  const [selectedBlock, setSelectedBlock] = useState<PlacedTimelineBlock | null>(
    null,
  );

  const timelines = useMemo(() => {
    const inputs: TimelineJobInput[] = robots.map((r) => ({
      id: r.id,
      robotName: r.robotName,
      projectId: r.projectId ?? r.id,
      projectCode: r.projectCode ?? "PRJ",
      projectName: r.projectName ?? r.robotName,
      projectPriority: r.projectPriority ?? Priority.MEDIUM,
      serverId: r.serverId,
      serverIp: r.serverIp,
      serverHostname: r.serverHostname,
      serverDisplayName: r.serverDisplayName,
      operationalStatus: r.operationalStatus,
      scheduleFrequency:
        (r.scheduleFrequency as ScheduleFreq | undefined) ?? ScheduleFreq.DAILY,
      activeDays: ((r.activeDays && r.activeDays.length > 0
        ? r.activeDays
        : ["ALL"]) as unknown) as DayCode[],
      monthDays: r.monthDays ?? null,
      intervalMinutes: r.intervalMinutes ?? null,
      windowStartMin: r.windowStartMin ?? null,
      windowEndMin: r.windowEndMin ?? null,
      durationMinutes: r.durationMinutes,
      runSlots: r.runSlots,
      scheduleText: r.scheduleText,
    }));

    return buildFleetBotTimelines(inputs, {
      includePlanned: mode === "WHAT_IF",
    });
  }, [robots, mode]);

  const totalForcedCollisions = timelines.reduce(
    (s, t) => s + t.forcedCollisions.length,
    0,
  );
  const totalFifoShifted = timelines.reduce((s, t) => s + t.shiftedCount, 0);

  if (timelines.length === 0) {
    return (
      <div className="rounded-xl border bg-card py-8 text-center text-xs text-muted-foreground">
        No scheduled robot jobs for the selected mode ({mode}).
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5 font-semibold">
          <ClockIcon className="size-3.5 text-[#00A39D]" />
          <span>
            24-Hour WIB FIFO Bot Timeline (1 Server → 1 Bot → Project Jobs,{" "}
            {totalFifoShifted} FIFO shifted)
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px]">
          <span className="inline-flex items-center gap-1">
            <span className="size-2.5 rounded-xs bg-[#00A39D]" /> Active
          </span>
          {mode === "WHAT_IF" && (
            <span className="inline-flex items-center gap-1">
              <span className="size-2.5 rounded-xs bg-slate-400 dark:bg-slate-500" />{" "}
              Planned
            </span>
          )}
          <span className="inline-flex items-center gap-1">
            <span className="size-2.5 rounded-xs border border-dashed border-muted-foreground/40 bg-muted/40" />{" "}
            Free / Idle
          </span>
          <span className="inline-flex items-center gap-1 font-semibold text-rose-600 dark:text-rose-400">
            <span className="size-2.5 rounded-xs bg-rose-600" /> Forced Collision ({totalForcedCollisions})
          </span>

          <div className="inline-flex rounded-lg border bg-background p-0.5">
            <Button
              type="button"
              size="xs"
              variant={granularity === "hour" ? "default" : "ghost"}
              onClick={() => setGranularity("hour")}
            >
              Per Jam (24h)
            </Button>
            <Button
              type="button"
              size="xs"
              variant={granularity === "5m" ? "default" : "ghost"}
              onClick={() => setGranularity("5m")}
            >
              Per 5 Menit (5m)
            </Button>
          </div>
        </div>
      </div>

      {granularity === "hour" ? (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <div className={compact ? "min-w-[680px]" : "min-w-[920px]"}>
            {/* Header Row: Server/Bot + 00..23 */}
            <div
              className="grid border-b bg-muted/40 text-[10px] font-semibold"
              style={{
                gridTemplateColumns: `${compact ? "180px" : "240px"} repeat(24, minmax(26px, 1fr))`,
              }}
            >
              <div className="border-r px-2.5 py-1.5">
                Server → Bot Runner (Used / Free)
              </div>
              {HOURS.map((h) => (
                <div
                  key={h}
                  className="border-r border-border/40 py-1.5 text-center font-mono last:border-r-0"
                >
                  {String(h).padStart(2, "0")}
                </div>
              ))}
            </div>

            {timelines.map((tl) => (
              <div
                key={tl.serverKey}
                className="grid items-stretch border-b text-xs last:border-b-0 hover:bg-muted/15"
                style={{
                  gridTemplateColumns: `${compact ? "180px" : "240px"} repeat(24, minmax(26px, 1fr))`,
                }}
              >
                <div className="flex flex-col justify-center truncate border-r px-2.5 py-1.5">
                  <div className="flex items-center gap-1 truncate font-semibold">
                    {tl.forcedCollisions.length > 0 && (
                      <AlertTriangleIcon
                        className="size-3 shrink-0 text-rose-600"
                        aria-label="Forced collision"
                      />
                    )}
                    <span className="truncate">{tl.botRunnerName}</span>
                  </div>
                  <div className="truncate font-mono text-[10px] tabular-nums text-muted-foreground">
                    {tl.serverIp} • {tl.jobs.length} jobs • {tl.usedMinutes}m / {tl.freeMinutes}m free
                  </div>
                </div>

                {tl.hourlyBuckets.map((bucket) => {
                  const hasForced = bucket.forcedCollisionMinutes > 0;
                  const hasActive = bucket.activeMinutes > 0;
                  const hasPlanned = bucket.plannedMinutes > 0;

                  let cellCls = "";
                  if (hasForced) {
                    cellCls =
                      "bg-rose-600 text-white font-bold ring-1 ring-inset ring-rose-800";
                  } else if (hasActive) {
                    cellCls = "bg-[#00A39D]/85 text-white font-semibold";
                  } else if (hasPlanned) {
                    cellCls =
                      "bg-slate-400/80 text-white font-medium dark:bg-slate-600";
                  }

                  const tooltipLines = bucket.blocks.map((b) => {
                    const shiftNote = b.isFifoShifted
                      ? ` [FIFO +${b.shiftMinutes}m from ${formatMinuteWib(b.requestedStart)}]`
                      : "";
                    const collisionNote = b.isForcedCollision
                      ? ` ⚡ FORCED COLLISION: ${b.forcedReason}`
                      : "";
                    return `• [${b.projectPriority}] ${b.robotName} (${b.operationalStatus}): ${formatMinuteWib(b.effectiveStart)}–${formatMinuteWib(b.effectiveEnd)} WIB (${b.durationMinutes}m)${shiftNote}${collisionNote}`;
                  });

                  const label = bucket.blocks.length > 0 ? bucket.blocks.length : "";

                  return (
                    <div
                      key={bucket.hour}
                      title={
                        tooltipLines.length > 0
                          ? `${tl.serverIp} (${tl.botRunnerName}) @ ${String(bucket.hour).padStart(2, "0")}:00 WIB — Used ${bucket.usedMinutes}m / Free ${bucket.freeMinutes}m\n${tooltipLines.join("\n")}`
                          : `${tl.serverIp} @ ${String(bucket.hour).padStart(2, "0")}:00 — 60m Free / Idle`
                      }
                      className={`flex min-h-8 items-center justify-center border-r border-border/30 font-mono text-[10px] tabular-nums transition last:border-r-0 ${cellCls}`}
                    >
                      {hasForced ? `${label}!` : label}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      ) : (
        /* Per 5-Minute Horizontal Per-Job Timeline (0..1,440m, 1 Job = 1 Row) */
        <div className="space-y-3">
          {timelines.map((tl) => {
            const visibleJobs = tl.jobs.filter(
              (j) =>
                j.operationalStatus === BotStatus.ACTIVE ||
                (mode === "WHAT_IF" && j.operationalStatus === BotStatus.PLANNED),
            );
            const blocksByJob = new Map<string, PlacedTimelineBlock[]>();
            for (const b of tl.blocks) {
              const list = blocksByJob.get(b.jobId) ?? [];
              list.push(b);
              blocksByJob.set(b.jobId, list);
            }
            const labelWidth = compact ? 190 : 230;

            return (
              <div key={tl.serverKey} className="overflow-hidden rounded-xl border bg-card">
                {/* Server / Bot Summary Bar (preserves 24h utilization & free minutes) */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/30 px-3 py-2 text-xs">
                  <div className="font-semibold">
                    {tl.botRunnerName}{" "}
                    <span className="font-mono text-[11px] font-normal text-muted-foreground">
                      ({tl.serverIp} • {visibleJobs.length} jobs)
                    </span>
                  </div>
                  <div className="font-mono text-[11px] tabular-nums text-muted-foreground">
                    Used: <strong className="text-foreground">{tl.usedMinutes}m</strong> ({tl.utilizationPct24h}%) • Free:{" "}
                    <strong className="text-[#00A39D]">{tl.freeMinutes}m</strong> ({tl.freePct24h}%)
                  </div>
                </div>

                {/* Horizontally Scrollable 5-Minute Grid (288 x 5m slots across 24h) */}
                <div className="overflow-x-auto">
                  <div className="min-w-[1440px]">
                    {/* 24-Hour Time Axis Header */}
                    <div
                      className="grid border-b bg-muted/20 text-[10px] font-semibold"
                      style={{
                        gridTemplateColumns: `${labelWidth}px minmax(0, 1fr)`,
                      }}
                    >
                      <div className="sticky left-0 z-10 border-r bg-muted/40 px-2.5 py-1.5 backdrop-blur-xs">
                        Job (1 Job = 1 Row • 5m Grid)
                      </div>
                      <div
                        className="grid"
                        style={{
                          gridTemplateColumns: "repeat(24, minmax(0, 1fr))",
                        }}
                      >
                        {HOURS.map((h) => (
                          <div
                            key={h}
                            className="border-r border-border/50 px-1 py-1.5 text-left font-mono tabular-nums last:border-r-0"
                          >
                            {String(h).padStart(2, "0")}:00
                          </div>
                        ))}
                      </div>
                    </div>

                    {visibleJobs.length === 0 ? (
                      <div className="px-3 py-4 text-center text-xs text-muted-foreground">
                        No scheduled jobs for this bot in {mode} mode.
                      </div>
                    ) : (
                      visibleJobs.map((job) => {
                        const jobBlocks = blocksByJob.get(job.id) ?? [];
                        const totalJobMins = jobBlocks.reduce(
                          (sum, b) => sum + b.durationMinutes,
                          0,
                        );
                        const hasCollision = jobBlocks.some(
                          (b) => b.isForcedCollision,
                        );

                        return (
                          <div
                            key={job.id}
                            className="grid items-stretch border-b text-xs last:border-b-0 hover:bg-muted/10"
                            style={{
                              gridTemplateColumns: `${labelWidth}px minmax(0, 1fr)`,
                            }}
                          >
                            {/* Sticky Left Job Label */}
                            <div className="sticky left-0 z-10 flex flex-col justify-center border-r bg-card px-2.5 py-1.5">
                              <div className="flex items-center gap-1 truncate font-medium">
                                {hasCollision && (
                                  <AlertTriangleIcon
                                    className="size-3 shrink-0 text-rose-600"
                                    aria-label="Forced collision"
                                  />
                                )}
                                <span
                                  className="truncate"
                                  title={`${job.robotName} (${job.projectCode})`}
                                >
                                  {job.robotName}
                                </span>
                              </div>
                              <div className="truncate font-mono text-[10px] tabular-nums text-muted-foreground">
                                [{job.projectPriority}] {job.operationalStatus} •{" "}
                                {jobBlocks.length}x ({totalJobMins}m)
                              </div>
                            </div>

                            {/* 24h Track with 5-Minute & 1-Hour Gridlines */}
                            <div className="relative min-h-9 overflow-hidden">
                              {/* 5-minute minor grid + 1-hour major grid */}
                              <div
                                aria-hidden
                                className="pointer-events-none absolute inset-0"
                                style={{
                                  backgroundImage:
                                    "repeating-linear-gradient(to right, rgba(148,163,184,0.14) 0 1px, transparent 1px calc(100% / 288)), repeating-linear-gradient(to right, rgba(148,163,184,0.35) 0 1px, transparent 1px calc(100% / 24))",
                                }}
                              />

                              {jobBlocks.map((b) => {
                                const { leftPct, widthPct } =
                                  getBlockGridGeometry(b);
                                const isSelected =
                                  selectedBlock?.blockId === b.blockId;
                                const barBg =
                                  b.visualState === "FORCED_COLLISION"
                                    ? "bg-rose-600 text-white"
                                    : b.visualState === "PLANNED"
                                      ? "bg-slate-400 text-white dark:bg-slate-600"
                                      : "bg-[#00A39D] text-white";

                                return (
                                  <button
                                    key={b.blockId}
                                    type="button"
                                    onClick={() =>
                                      setSelectedBlock((prev) =>
                                        prev?.blockId === b.blockId ? null : b,
                                      )
                                    }
                                    style={{
                                      left: `${leftPct}%`,
                                      width: `${widthPct}%`,
                                    }}
                                    title={`[${b.projectPriority}] ${b.robotName} (${b.operationalStatus})\nRequested: ${formatMinuteWib(b.requestedStart)} • Effective FIFO: ${formatMinuteWib(b.effectiveStart)}–${formatMinuteWib(b.effectiveEnd)} (${b.durationMinutes}m)${b.isFifoShifted ? `\nShifted +${b.shiftMinutes}m via FIFO` : ""}${b.forcedReason ? `\n⚡ ${b.forcedReason}` : ""}`}
                                    className={`absolute top-1 bottom-1 flex cursor-pointer items-center overflow-hidden rounded-xs px-1 text-left font-mono text-[9px] font-medium shadow-2xs transition hover:brightness-110 ${barBg} ${isSelected ? "ring-2 ring-foreground ring-offset-1" : ""}`}
                                  >
                                    <span className="truncate">
                                      {formatMinuteWib(b.effectiveStart)} ({b.durationMinutes}m)
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            );
          })}

          {selectedBlock && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/25 px-3 py-2 text-xs">
              <div className="space-y-0.5">
                <div className="font-semibold">
                  [{selectedBlock.projectPriority}] {selectedBlock.robotName}{" "}
                  <span className="font-mono text-[11px] font-normal text-muted-foreground">
                    ({selectedBlock.projectCode} • {selectedBlock.visualState})
                  </span>
                </div>
                <div className="font-mono text-[11px] tabular-nums text-muted-foreground">
                  Requested {formatMinuteWib(selectedBlock.requestedStart)} → Effective FIFO{" "}
                  <strong className="text-foreground">
                    {formatMinuteWib(selectedBlock.effectiveStart)}–{formatMinuteWib(selectedBlock.effectiveEnd)} WIB
                  </strong>{" "}
                  ({selectedBlock.durationMinutes}m)
                  {selectedBlock.isFifoShifted && (
                    <span> • Shifted +{selectedBlock.shiftMinutes}m via FIFO</span>
                  )}
                  {selectedBlock.forcedReason && (
                    <span className="font-semibold text-rose-600 dark:text-rose-400">
                      {" "}
                      • {selectedBlock.forcedReason}
                    </span>
                  )}
                </div>
              </div>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                onClick={() => setSelectedBlock(null)}
                aria-label="Close block detail"
              >
                <XIcon className="size-3.5" />
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
