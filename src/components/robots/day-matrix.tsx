"use client";

import { useMemo } from "react";
import { BotStatus, ScheduleFreq } from "@prisma/client";
import { AlertTriangleIcon, ClockIcon } from "lucide-react";
import { formatMinuteWib } from "@/lib/format";
import {
  detectScheduleCollisions,
  SchedulableRobot,
} from "@/server/domain/capacity-guard/collision";
import type { DayCode } from "@/server/excel/normalize/schedule";

export interface MatrixRobotInput {
  id: string;
  robotName: string;
  serverId: string | null;
  serverIp: string | null;
  serverHostname: string | null;
  serverDisplayName?: string | null;
  operationalStatus: BotStatus;
  scheduleFrequency?: ScheduleFreq | string;
  activeDays?: string[];
  durationMinutes: number;
  runSlots: number[];
  scheduleText?: string | null;
}

const HOURS = Array.from({ length: 24 }, (_, h) => h);
const BUFFER_MINUTES = 5;

export function DayMatrix({
  robots,
  mode = "LIVE",
  compact = false,
}: {
  robots: MatrixRobotInput[];
  mode?: "LIVE" | "WHAT_IF";
  compact?: boolean;
}) {
  const schedulables: SchedulableRobot[] = useMemo(
    () =>
      robots.map((r) => ({
        id: r.id,
        robotName: r.robotName,
        serverId: r.serverId,
        serverIp: r.serverIp,
        serverHostname: r.serverHostname,
        operationalStatus: r.operationalStatus,
        scheduleFrequency:
          (r.scheduleFrequency as ScheduleFreq | undefined) ??
          ScheduleFreq.DAILY,
        activeDays: ((r.activeDays && r.activeDays.length > 0
          ? r.activeDays
          : ["ALL"]) as unknown) as DayCode[],
        durationMinutes: r.durationMinutes,
        runSlots: r.runSlots,
      })),
    [robots],
  );

  const collisions = useMemo(
    () => detectScheduleCollisions(schedulables, mode),
    [schedulables, mode],
  );

  const serverRows = useMemo(() => {
    const filtered = robots.filter((r) => {
      if (!r.serverIp && !r.serverHostname) return false;
      if (mode === "LIVE") return r.operationalStatus === "ACTIVE";
      return (
        r.operationalStatus === "ACTIVE" || r.operationalStatus === "PLANNED"
      );
    });

    const grouped = new Map<
      string,
      {
        key: string;
        ip: string;
        hostname: string;
        displayName: string;
        jobs: MatrixRobotInput[];
      }
    >();

    for (const r of filtered) {
      const key = r.serverIp ?? r.serverHostname ?? "unassigned";
      const existing = grouped.get(key) ?? {
        key,
        ip: r.serverIp ?? "—",
        hostname: r.serverHostname ?? "—",
        displayName: r.serverDisplayName ?? r.serverHostname ?? key,
        jobs: [],
      };
      existing.jobs.push(r);
      grouped.set(key, existing);
    }

    return Array.from(grouped.values()).sort((a, b) =>
      a.ip.localeCompare(b.ip),
    );
  }, [robots, mode]);

  if (serverRows.length === 0) {
    return (
      <div className="rounded-xl border bg-card py-8 text-center text-xs text-muted-foreground">
        No scheduled robot slots for the selected mode ({mode}).
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5 font-semibold">
          <ClockIcon className="size-3.5 text-emerald-600" />
          <span>24-Hour WIB Execution Matrix (00:00 – 23:59, +5m guard buffer)</span>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px]">
          <span className="inline-flex items-center gap-1">
            <span className="size-2.5 rounded-xs bg-emerald-500" /> Active Slot
          </span>
          {mode === "WHAT_IF" && (
            <span className="inline-flex items-center gap-1">
              <span className="size-2.5 rounded-xs bg-blue-500" /> Planned Slot
            </span>
          )}
          <span className="inline-flex items-center gap-1">
            <span className="size-2.5 rounded-xs bg-teal-500/40" /> Interval
          </span>
          <span className="inline-flex items-center gap-1 font-semibold text-rose-600 dark:text-rose-400">
            <span className="size-2.5 rounded-xs bg-rose-600" /> Collision ({collisions.length})
          </span>
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border bg-card">
        <div className={compact ? "min-w-[680px]" : "min-w-[900px]"}>
          {/* Header Row: Server + 00..23 */}
          <div
            className="grid border-b bg-muted/40 text-[10px] font-semibold"
            style={{
              gridTemplateColumns: `${compact ? "160px" : "220px"} repeat(24, minmax(26px, 1fr))`,
            }}
          >
            <div className="border-r px-2.5 py-1.5">Server IP / Host</div>
            {HOURS.map((h) => (
              <div
                key={h}
                className="border-r border-border/40 py-1.5 text-center font-mono last:border-r-0"
              >
                {String(h).padStart(2, "0")}
              </div>
            ))}
          </div>

          {/* One Row per Server IP */}
          {serverRows.map((srv) => {
            const serverCollisions = collisions.filter(
              (c) => c.serverIp === srv.ip,
            );

            return (
              <div
                key={srv.key}
                className="grid items-stretch border-b text-xs last:border-b-0 hover:bg-muted/15"
                style={{
                  gridTemplateColumns: `${compact ? "160px" : "220px"} repeat(24, minmax(26px, 1fr))`,
                }}
              >
                <div className="flex flex-col justify-center truncate border-r px-2.5 py-1.5">
                  <div className="flex items-center gap-1 truncate font-semibold">
                    {serverCollisions.length > 0 && (
                      <AlertTriangleIcon
                        className="size-3 shrink-0 text-rose-600"
                        aria-label="Collision on server"
                      />
                    )}
                    <span className="truncate">{srv.displayName}</span>
                  </div>
                  <div className="truncate font-mono text-[10px] text-muted-foreground">
                    {srv.ip} • {srv.jobs.length} job{srv.jobs.length > 1 ? "s" : ""}
                  </div>
                </div>

                {HOURS.map((h) => {
                  const hourStart = h * 60;
                  const hourEnd = (h + 1) * 60;

                  const entries: Array<{
                    robotName: string;
                    status: BotStatus;
                    start: number;
                    end: number;
                    duration: number;
                    isInterval: boolean;
                  }> = [];

                  for (const job of srv.jobs) {
                    if (job.runSlots.length > 0) {
                      for (const slot of job.runSlots) {
                        const slotEnd = slot + job.durationMinutes + BUFFER_MINUTES;
                        if (slot < hourEnd && slotEnd > hourStart) {
                          entries.push({
                            robotName: job.robotName,
                            status: job.operationalStatus,
                            start: slot,
                            end: slotEnd,
                            duration: job.durationMinutes,
                            isInterval: false,
                          });
                        }
                      }
                    } else if (
                      job.scheduleFrequency === "INTERVAL" ||
                      /every\s+\d+\s*(min|hour)|24\s*jam/i.test(
                        job.scheduleText ?? "",
                      )
                    ) {
                      entries.push({
                        robotName: job.robotName,
                        status: job.operationalStatus,
                        start: hourStart,
                        end: hourEnd,
                        duration: job.durationMinutes,
                        isInterval: true,
                      });
                    }
                  }

                  const hourCollisions = serverCollisions.filter((c) => {
                    const overlapStart = Math.max(c.slotAStart, c.slotBStart);
                    const overlapEnd = Math.min(c.slotAEnd, c.slotBEnd);
                    return overlapStart < hourEnd && overlapEnd > hourStart;
                  });

                  const hasCollision = hourCollisions.length > 0;
                  const hasActive = entries.some(
                    (e) => e.status === "ACTIVE" && !e.isInterval,
                  );
                  const hasPlanned = entries.some(
                    (e) => e.status === "PLANNED" && !e.isInterval,
                  );
                  const hasInterval = entries.some((e) => e.isInterval);

                  let cellCls = "";
                  if (hasCollision) {
                    cellCls =
                      "bg-rose-600 text-white font-bold ring-1 ring-inset ring-rose-800";
                  } else if (hasActive) {
                    cellCls = "bg-emerald-500/80 text-white font-semibold";
                  } else if (hasPlanned) {
                    cellCls = "bg-blue-500/70 text-white font-medium";
                  } else if (hasInterval) {
                    cellCls =
                      "bg-teal-500/25 text-teal-800 dark:text-teal-200";
                  }

                  const tooltipLines = entries.map((e) =>
                    e.isInterval
                      ? `• ${e.robotName} [Interval, ${e.duration}m]`
                      : `• ${e.robotName}: ${formatMinuteWib(e.start)}–${formatMinuteWib(e.end)} WIB (${e.duration}m + 5m buf)`,
                  );
                  if (hasCollision) {
                    for (const hc of hourCollisions) {
                      tooltipLines.push(`⚡ COLLISION: ${hc.summary}`);
                    }
                  }

                  return (
                    <div
                      key={h}
                      title={
                        tooltipLines.length > 0
                          ? `${srv.ip} @ ${String(h).padStart(2, "0")}:00 WIB\n${tooltipLines.join("\n")}`
                          : `${srv.ip} @ ${String(h).padStart(2, "0")}:00 — Idle`
                      }
                      className={`flex min-h-8 items-center justify-center border-r border-border/30 text-[10px] transition last:border-r-0 ${cellCls}`}
                    >
                      {hasCollision
                        ? `${entries.length}!`
                        : entries.length > 0
                          ? entries.length
                          : ""}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
