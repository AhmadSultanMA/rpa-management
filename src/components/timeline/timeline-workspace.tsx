"use client";

import { useMemo, useState, useTransition } from "react";
import { Priority, TaskOrigin, TaskStatus } from "@prisma/client";
import {
  AlertTriangleIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  HistoryIcon,
} from "lucide-react";
import { toast } from "sonner";
import { CapacityLevelBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { updateTaskAction } from "@/server/actions/task-actions";

export interface TimelineBarDto {
  id: string;
  taskTitle: string;
  projectId: string;
  projectCode: string;
  projectName: string;
  priority: Priority;
  status: TaskStatus;
  progressPct: number;
  startDate: string | null;
  dueDate: string | null;
  baselineStart: string | null;
  baselineEnd: string | null;
  isRebaselined: boolean;
  scheduleWarning: boolean;
  origin: TaskOrigin;
  barHealth: "Completed" | "Overdue" | "Approaching" | "On Track";
}

export interface TimelinePicLaneDto {
  picId: string;
  fullName: string;
  team: string;
  peakLoad: number;
  overloadDays: number;
  highLoadDays: number;
  worstLevel: "Normal" | "High Load" | "Overload";
  tasks: TimelineBarDto[];
}

const BAR_HEALTH_CLASS: Record<TimelineBarDto["barHealth"], string> = {
  "On Track": "bg-emerald-500/85 hover:bg-emerald-500 text-white",
  Approaching: "bg-amber-500/90 hover:bg-amber-500 text-white",
  Overdue: "bg-rose-500/90 hover:bg-rose-500 text-white",
  Completed: "bg-blue-500/85 hover:bg-blue-500 text-white",
};

function dayOffset(fromIso: string, targetIso: string): number {
  const a = new Date(`${fromIso}T00:00:00Z`).getTime();
  const b = new Date(`${targetIso}T00:00:00Z`).getTime();
  return Math.round((b - a) / 86_400_000);
}

export function TimelineWorkspace({
  rangeStart,
  rangeEnd,
  todayIso,
  lanes,
}: {
  rangeStart: string;
  rangeEnd: string;
  todayIso: string;
  lanes: TimelinePicLaneDto[];
}) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(lanes.map((l) => [l.picId, true])),
  );
  const [zoom, setZoom] = useState<"month" | "week">("month");
  const [editingTask, setEditingTask] = useState<TimelineBarDto | null>(null);
  const [editStart, setEditStart] = useState("");
  const [editDue, setEditDue] = useState("");
  const [isPending, startTransition] = useTransition();

  const totalDays = Math.max(14, dayOffset(rangeStart, rangeEnd) + 1);
  const pxPerDay = zoom === "week" ? 16 : 7;
  const trackWidth = totalDays * pxPerDay;

  const monthTicks = useMemo(() => {
    const ticks: Array<{ label: string; leftPct: number }> = [];
    const start = new Date(`${rangeStart}T00:00:00Z`);
    const end = new Date(`${rangeEnd}T00:00:00Z`);
    const cur = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1));
    while (cur.getTime() <= end.getTime()) {
      const iso = cur.toISOString().slice(0, 10);
      const off = Math.max(0, dayOffset(rangeStart, iso));
      ticks.push({
        label: cur.toLocaleDateString("en-US", {
          month: "short",
          year: "2-digit",
          timeZone: "UTC",
        }),
        leftPct: (off / totalDays) * 100,
      });
      cur.setUTCMonth(cur.getUTCMonth() + 1);
    }
    return ticks;
  }, [rangeStart, rangeEnd, totalDays]);

  const todayOffset = dayOffset(rangeStart, todayIso);
  const todayPct =
    todayOffset >= 0 && todayOffset <= totalDays
      ? (todayOffset / totalDays) * 100
      : null;

  const openReschedule = (t: TimelineBarDto) => {
    setEditingTask(t);
    setEditStart(t.startDate ?? "");
    setEditDue(t.dueDate ?? "");
  };

  const handleSaveReschedule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTask) return;
    startTransition(async () => {
      const res = await updateTaskAction({
        id: editingTask.id,
        startDate: editStart || null,
        dueDate: editDue || null,
      });
      if (!res.ok) toast.error(res.error ?? "Could not reschedule");
      else {
        toast.success("Timeline bar rescheduled & synced with To-Do List");
        setEditingTask(null);
      }
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">
            PIC Timeline &amp; Capacity (Ongoing Timeline)
          </h1>
          <p className="text-xs text-muted-foreground">
            Dynamic resource Gantt rendered from PIC Tasks • Click any schedule bar to reschedule (two-way sync with To-Do List)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="hidden items-center gap-2 text-[11px] sm:flex">
            <span className="inline-flex items-center gap-1">
              <span className="size-2.5 rounded-xs bg-emerald-500" /> On Track
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="size-2.5 rounded-xs bg-amber-500" /> Approaching
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="size-2.5 rounded-xs bg-rose-500" /> Overdue
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="size-2.5 rounded-xs bg-blue-500" /> Completed
            </span>
          </div>

          <div className="inline-flex rounded-lg border bg-muted/40 p-0.5">
            <Button
              size="xs"
              variant={zoom === "month" ? "default" : "ghost"}
              onClick={() => setZoom("month")}
            >
              Monthly Fit
            </Button>
            <Button
              size="xs"
              variant={zoom === "week" ? "default" : "ghost"}
              onClick={() => setZoom("week")}
            >
              Weekly Zoom
            </Button>
          </div>
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border bg-card">
        <div style={{ minWidth: `${260 + trackWidth}px` }}>
          {/* Axis Header */}
          <div className="sticky top-0 z-10 flex border-b bg-muted/40 text-xs font-semibold">
            <div className="w-64 shrink-0 border-r px-3 py-2">
              PIC &amp; Daily Workload Guard
            </div>
            <div className="relative flex-1 py-2">
              {monthTicks.map((m, i) => (
                <span
                  key={i}
                  style={{ left: `${m.leftPct}%` }}
                  className="absolute top-1.5 border-l border-border/80 pl-1.5 text-[11px] text-muted-foreground"
                >
                  {m.label}
                </span>
              ))}
              <span>&nbsp;</span>
            </div>
          </div>

          {/* PIC Swimlanes */}
          {lanes.length === 0 ? (
            <div className="py-12 text-center text-xs text-muted-foreground">
              No scheduled PIC tasks match active filters.
            </div>
          ) : (
            lanes.map((lane) => {
              const isOpen = expanded[lane.picId] ?? true;
              return (
                <div key={lane.picId} className="border-b last:border-b-0">
                  <div className="flex items-center bg-muted/15">
                    <button
                      type="button"
                      onClick={() =>
                        setExpanded((prev) => ({
                          ...prev,
                          [lane.picId]: !isOpen,
                        }))
                      }
                      className="flex w-64 shrink-0 items-center justify-between gap-2 border-r px-3 py-2 text-left text-xs hover:bg-muted/40"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 truncate font-semibold">
                          {isOpen ? (
                            <ChevronDownIcon className="size-3.5 shrink-0" />
                          ) : (
                            <ChevronRightIcon className="size-3.5 shrink-0" />
                          )}
                          <span className="truncate">{lane.fullName}</span>
                        </div>
                        <div className="pl-5 text-[10px] text-muted-foreground">
                          {lane.tasks.length} tasks • Peak {lane.peakLoad}/day
                          {lane.overloadDays > 0
                            ? ` • ${lane.overloadDays}d overload`
                            : ""}
                        </div>
                      </div>
                      <CapacityLevelBadge level={lane.worstLevel} />
                    </button>
                    <div className="relative h-9 flex-1">
                      {todayPct !== null && (
                        <div
                          style={{ left: `${todayPct}%` }}
                          className="pointer-events-none absolute inset-y-0 w-px bg-rose-500/60"
                        />
                      )}
                    </div>
                  </div>

                  {isOpen &&
                    lane.tasks.map((t) => {
                      const hasDates = !!(t.startDate && t.dueDate);
                      const startOff = hasDates
                        ? Math.max(0, dayOffset(rangeStart, t.startDate!))
                        : 0;
                      const spanDays = hasDates
                        ? Math.max(1, dayOffset(t.startDate!, t.dueDate!) + 1)
                        : 1;
                      const leftPct = (startOff / totalDays) * 100;
                      const widthPct = Math.max(1.2, (spanDays / totalDays) * 100);

                      // Ghost baseline bar when re-baselined
                      const hasBaseline = !!(
                        t.isRebaselined &&
                        t.baselineStart &&
                        t.baselineEnd
                      );
                      const baseLeftPct = hasBaseline
                        ? (Math.max(0, dayOffset(rangeStart, t.baselineStart!)) /
                            totalDays) *
                          100
                        : 0;
                      const baseWidthPct = hasBaseline
                        ? Math.max(
                            1,
                            ((dayOffset(t.baselineStart!, t.baselineEnd!) + 1) /
                              totalDays) *
                              100,
                          )
                        : 0;

                      return (
                        <div
                          key={t.id}
                          className="flex items-center border-t border-border/50 text-xs hover:bg-muted/20"
                        >
                          <div className="w-64 shrink-0 truncate border-r px-3 py-1.5 pl-7">
                            <div
                              className="truncate font-medium"
                              title={t.taskTitle}
                            >
                              {t.taskTitle}
                            </div>
                            <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
                              <span className="font-mono">{t.projectCode}</span>
                              <span>• {t.progressPct}%</span>
                              {t.isRebaselined && (
                                <HistoryIcon
                                  className="size-2.5 text-blue-500"
                                  aria-label="Re-baselined"
                                />
                              )}
                              {t.scheduleWarning && (
                                <AlertTriangleIcon
                                  className="size-2.5 text-rose-500"
                                  aria-label="Schedule warning"
                                />
                              )}
                            </div>
                          </div>

                          <div className="relative h-9 flex-1">
                            {todayPct !== null && (
                              <div
                                style={{ left: `${todayPct}%` }}
                                className="pointer-events-none absolute inset-y-0 w-px bg-rose-500/40"
                              />
                            )}
                            {hasBaseline && (
                              <div
                                style={{
                                  left: `${baseLeftPct}%`,
                                  width: `${baseWidthPct}%`,
                                }}
                                title={`Original Baseline: ${t.baselineStart} → ${t.baselineEnd}`}
                                className="absolute top-1 h-2 rounded border border-dashed border-slate-400/70 bg-slate-400/20"
                              />
                            )}
                            {hasDates ? (
                              <button
                                type="button"
                                onClick={() => openReschedule(t)}
                                style={{
                                  left: `${leftPct}%`,
                                  width: `${widthPct}%`,
                                }}
                                title={`${t.taskTitle} (${t.startDate} → ${t.dueDate}, ${t.progressPct}%) — Click to reschedule`}
                                className={`absolute top-2.5 flex h-5 items-center truncate rounded px-1.5 text-[10px] font-medium shadow-2xs transition ${BAR_HEALTH_CLASS[t.barHealth]}`}
                              >
                                <span className="truncate">{t.taskTitle}</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => openReschedule(t)}
                                className="ml-3 rounded border border-dashed px-2 py-0.5 text-[10px] text-muted-foreground hover:text-foreground"
                              >
                                + Set schedule dates
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                </div>
              );
            })
          )}
        </div>
      </div>

      <Dialog
        open={!!editingTask}
        onOpenChange={(open) => {
          if (!open) setEditingTask(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          {editingTask && (
            <form onSubmit={handleSaveReschedule} className="space-y-3">
              <DialogHeader>
                <DialogTitle className="text-sm font-semibold">
                  Reschedule Task (Two-Way Sync)
                </DialogTitle>
                <DialogDescription className="text-xs">
                  {editingTask.projectCode} — {editingTask.taskTitle}
                </DialogDescription>
              </DialogHeader>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <label className="mb-1 block font-medium">Start Date</label>
                  <Input
                    type="date"
                    value={editStart}
                    onChange={(e) => setEditStart(e.target.value)}
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium">Target / End Date</label>
                  <Input
                    type="date"
                    value={editDue}
                    onChange={(e) => setEditDue(e.target.value)}
                  />
                </div>
              </div>
              {editingTask.isRebaselined && editingTask.baselineStart && (
                <p className="rounded bg-muted p-2 text-[11px] text-muted-foreground">
                  Original Baseline: {editingTask.baselineStart} →{" "}
                  {editingTask.baselineEnd}
                </p>
              )}
              <DialogFooter>
                <Button type="submit" size="sm" disabled={isPending}>
                  Save &amp; Sync To-Do List
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
