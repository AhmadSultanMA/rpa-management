"use client";

import { useMemo, useState } from "react";
import { BotStatus, Priority, ScheduleFreq } from "@prisma/client";
import { AlertTriangleIcon, ClockIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatMinuteWib } from "@/lib/format";
import {
  buildFleetBotTimelines,
  MINUTES_PER_DAY,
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

export function DayMatrix({
  robots,
  mode = "WHAT_IF",
  compact = false,
}: {
  robots: MatrixRobotInput[];
  mode?: "LIVE" | "WHAT_IF";
  compact?: boolean;
}) {
  const [granularity, setGranularity] = useState<"hour" | "minute">("hour");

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
              variant={granularity === "minute" ? "default" : "ghost"}
              onClick={() => setGranularity("minute")}
            >
              Per Menit (1.440m)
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
        /* Per-Minute Proportional 24h View (0..1,440m) */
        <div className="space-y-2 rounded-xl border bg-card p-3">
          <div className="flex justify-between font-mono text-[10px] text-muted-foreground">
            <span>00:00</span>
            <span>06:00 (360m)</span>
            <span>12:00 (720m)</span>
            <span>18:00 (1.080m)</span>
            <span>24:00 (1.440m)</span>
          </div>

          {timelines.map((tl) => (
            <div key={tl.serverKey} className="space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="font-semibold">
                  {tl.botRunnerName}{" "}
                  <span className="font-mono text-[11px] font-normal text-muted-foreground">
                    ({tl.serverIp} • {tl.jobs.length} jobs)
                  </span>
                </div>
                <div className="font-mono text-[11px] tabular-nums text-muted-foreground">
                  Used: <strong className="text-foreground">{tl.usedMinutes}m</strong> ({tl.utilizationPct24h}%) • Free:{" "}
                  <strong className="text-[#00A39D]">{tl.freeMinutes}m</strong> ({tl.freePct24h}%)
                </div>
              </div>

              <div className="relative h-7 w-full overflow-hidden rounded-md border bg-muted/35">
                {tl.blocks.map((b) => {
                  const leftPct =
                    (Math.max(0, Math.min(MINUTES_PER_DAY, b.effectiveStart)) /
                      MINUTES_PER_DAY) *
                    100;
                  const clippedEnd = Math.min(MINUTES_PER_DAY, b.effectiveEnd);
                  const widthPct = Math.max(
                    0.4,
                    ((clippedEnd - Math.max(0, b.effectiveStart)) /
                      MINUTES_PER_DAY) *
                      100,
                  );

                  const barBg =
                    b.visualState === "FORCED_COLLISION"
                      ? "bg-rose-600 text-white"
                      : b.visualState === "PLANNED"
                        ? "bg-slate-400 text-white dark:bg-slate-600"
                        : "bg-[#00A39D] text-white";

                  return (
                    <div
                      key={b.blockId}
                      style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                      title={`[${b.projectPriority}] ${b.robotName} (${b.operationalStatus})\nRequested: ${formatMinuteWib(b.requestedStart)} • Effective FIFO: ${formatMinuteWib(b.effectiveStart)}–${formatMinuteWib(b.effectiveEnd)} (${b.durationMinutes}m)${b.isFifoShifted ? `\nShifted +${b.shiftMinutes}m via FIFO` : ""}${b.forcedReason ? `\n⚡ ${b.forcedReason}` : ""}`}
                      className={`absolute top-0.5 bottom-0.5 flex items-center overflow-hidden rounded-xs px-1 font-mono text-[9px] font-medium shadow-2xs ${barBg}`}
                    >
                      <span className="truncate">{b.robotName}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
