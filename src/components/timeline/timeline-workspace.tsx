"use client";

import { useMemo, useState, useTransition } from "react";
import {
  DndContext,
  DragEndEvent,
  DragMoveEvent,
  PointerSensor,
  useDraggable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { PhaseType, Priority, TaskOrigin, TaskStatus } from "@prisma/client";
import {
  AlertTriangleIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  GripHorizontalIcon,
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
import { PHASE_LABELS } from "@/lib/tokens";
import { updateProjectPhaseAction } from "@/server/actions/project-actions";
import { updateTaskAction } from "@/server/actions/task-actions";
import type { DailyPicLoad } from "@/server/domain/sync-reconciler/workload";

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
  baselinePicName?: string | null;
  timelineId?: string | null;
  phaseName?: PhaseType | null;
  phaseEndDate?: string | null;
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
  dailyLoads: DailyPicLoad[];
  tasks: TimelineBarDto[];
}

type ZoomLevel = "day" | "week" | "month";
type DragKind = "move" | "resize-start" | "resize-end";

interface ActiveDragState {
  taskId: string;
  kind: DragKind;
  deltaDays: number;
}

const ZOOM_PX: Record<ZoomLevel, number> = {
  day: 26,
  week: 13,
  month: 6,
};

const BAR_HEALTH_CLASS: Record<TimelineBarDto["barHealth"], string> = {
  "On Track": "bg-emerald-600/90 hover:bg-emerald-600 text-white",
  Approaching: "bg-amber-500/95 hover:bg-amber-500 text-white",
  Overdue: "bg-rose-600/90 hover:bg-rose-600 text-white",
  Completed: "bg-blue-600/85 hover:bg-blue-600 text-white",
};

const HEATMAP_CELL_CLASS: Record<DailyPicLoad["level"], string> = {
  Idle: "bg-transparent",
  Normal: "bg-emerald-500/25",
  "High Load": "bg-amber-500/45",
  Overload: "bg-rose-500/70",
};

function dayOffset(fromIso: string, targetIso: string): number {
  const a = new Date(`${fromIso}T00:00:00Z`).getTime();
  const b = new Date(`${targetIso}T00:00:00Z`).getTime();
  return Math.round((b - a) / 86_400_000);
}

function shiftIsoDays(iso: string, deltaDays: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

function computeAdjustedDates(
  startIso: string,
  dueIso: string,
  kind: DragKind,
  deltaDays: number,
): { nextStart: string; nextDue: string } {
  if (kind === "move") {
    return {
      nextStart: shiftIsoDays(startIso, deltaDays),
      nextDue: shiftIsoDays(dueIso, deltaDays),
    };
  }
  if (kind === "resize-start") {
    const candidate = shiftIsoDays(startIso, deltaDays);
    return {
      nextStart: candidate > dueIso ? dueIso : candidate,
      nextDue: dueIso,
    };
  }
  const candidate = shiftIsoDays(dueIso, deltaDays);
  return {
    nextStart: startIso,
    nextDue: candidate < startIso ? startIso : candidate,
  };
}

export function TimelineWorkspace({
  rangeStart,
  rangeEnd,
  todayIso,
  lanes,
  readOnly = false,
}: {
  rangeStart: string;
  rangeEnd: string;
  todayIso: string;
  lanes: TimelinePicLaneDto[];
  readOnly?: boolean;
}) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(lanes.map((l) => [l.picId, true])),
  );
  const [zoom, setZoom] = useState<ZoomLevel>("week");
  const [activeDrag, setActiveDrag] = useState<ActiveDragState | null>(null);
  const [editingTask, setEditingTask] = useState<TimelineBarDto | null>(null);
  const [editStart, setEditStart] = useState("");
  const [editDue, setEditDue] = useState("");
  const [editPhaseEnd, setEditPhaseEnd] = useState("");
  const [isPending, startTransition] = useTransition();

  const pxPerDay = ZOOM_PX[zoom];
  const totalDays = Math.max(14, dayOffset(rangeStart, rangeEnd) + 1);
  const trackWidth = totalDays * pxPerDay;

  // Require a 4px drag threshold so normal clicks still open the detail modal
  const activeSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
  );
  const emptySensors = useSensors();
  const sensors = readOnly ? emptySensors : activeSensors;

  const calendarDays = useMemo(() => {
    const out: Array<{
      iso: string;
      dayOfMonth: number;
      isWeekend: boolean;
      isMonday: boolean;
      isFirstOfMonth: boolean;
      monthLabel: string;
      shortDate: string;
    }> = [];
    const base = new Date(`${rangeStart}T00:00:00Z`);
    for (let i = 0; i < totalDays; i++) {
      const cur = new Date(base.getTime() + i * 86_400_000);
      const dow = cur.getUTCDay();
      out.push({
        iso: cur.toISOString().slice(0, 10),
        dayOfMonth: cur.getUTCDate(),
        isWeekend: dow === 0 || dow === 6,
        isMonday: dow === 1,
        isFirstOfMonth: cur.getUTCDate() === 1 || i === 0,
        monthLabel: cur.toLocaleDateString("id-ID", {
          month: "short",
          year: "numeric",
          timeZone: "UTC",
        }),
        shortDate: cur.toLocaleDateString("id-ID", {
          day: "2-digit",
          month: "short",
          timeZone: "UTC",
        }),
      });
    }
    return out;
  }, [rangeStart, totalDays]);

  const taskLookup = useMemo(() => {
    const map = new Map<string, TimelineBarDto>();
    for (const lane of lanes) {
      for (const t of lane.tasks) map.set(t.id, t);
    }
    return map;
  }, [lanes]);

  const todayOffset = dayOffset(rangeStart, todayIso);
  const todayPx =
    todayOffset >= 0 && todayOffset < totalDays
      ? todayOffset * pxPerDay + pxPerDay / 2
      : null;

  const parseDragId = (
    rawId: string | number,
  ): { kind: DragKind; taskId: string } | null => {
    const s = String(rawId);
    const sep = s.indexOf(":");
    if (sep < 0) return null;
    const kind = s.slice(0, sep) as DragKind;
    const taskId = s.slice(sep + 1);
    if (kind !== "move" && kind !== "resize-start" && kind !== "resize-end") {
      return null;
    }
    return { kind, taskId };
  };

  const handleDragMove = (event: DragMoveEvent) => {
    const parsed = parseDragId(event.active.id);
    if (!parsed) return;
    const deltaDays = Math.round(event.delta.x / pxPerDay);
    setActiveDrag({
      taskId: parsed.taskId,
      kind: parsed.kind,
      deltaDays,
    });
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const parsed = parseDragId(event.active.id);
    setActiveDrag(null);
    if (!parsed) return;
    const deltaDays = Math.round(event.delta.x / pxPerDay);
    if (deltaDays === 0) return;

    const task = taskLookup.get(parsed.taskId);
    if (!task?.startDate || !task?.dueDate) return;

    const { nextStart, nextDue } = computeAdjustedDates(
      task.startDate,
      task.dueDate,
      parsed.kind,
      deltaDays,
    );
    if (nextStart === task.startDate && nextDue === task.dueDate) return;

    startTransition(async () => {
      const res = await updateTaskAction({
        id: task.id,
        startDate: nextStart,
        dueDate: nextDue,
      });
      if (!res.ok) {
        toast.error(res.error ?? "Reschedule failed");
      } else {
        toast.success(
          `Synced "${task.taskTitle}" → ${nextStart} .. ${nextDue}`,
        );
      }
    });
  };

  const openRescheduleModal = (t: TimelineBarDto) => {
    if (readOnly) return;
    setEditingTask(t);
    setEditStart(t.startDate ?? "");
    setEditDue(t.dueDate ?? "");
    setEditPhaseEnd(t.phaseEndDate ?? "");
  };

  const handleSaveModal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTask) return;
    startTransition(async () => {
      const res = await updateTaskAction({
        id: editingTask.id,
        startDate: editStart || null,
        dueDate: editDue || null,
      });
      if (!res.ok) {
        toast.error(res.error ?? "Could not reschedule task");
        return;
      }
      if (
        editingTask.timelineId &&
        (editPhaseEnd || null) !== (editingTask.phaseEndDate ?? null)
      ) {
        const pRes = await updateProjectPhaseAction({
          timelineId: editingTask.timelineId,
          endDate: editPhaseEnd || null,
        });
        if (!pRes.ok) {
          toast.error(pRes.error ?? "Phase update failed");
          return;
        }
      }
      toast.success("Schedule & SDLC phase updated (two-way sync complete)");
      setEditingTask(null);
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            PIC Timeline &amp; Capacity (Ongoing Timeline)
          </h1>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            Interactive CSS-Grid + <code>@dnd-kit</code> Gantt • Drag bar to shift, drag left/right edges to resize, click for SDLC phase guard
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="hidden flex-wrap items-center gap-2.5 text-[11px] md:flex">
            <span className="inline-flex items-center gap-1">
              <span className="size-2.5 rounded-xs bg-emerald-600" /> On Track
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="size-2.5 rounded-xs bg-amber-500" /> Approaching
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="size-2.5 rounded-xs bg-rose-600" /> Overdue
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="size-2.5 rounded-xs bg-blue-600" /> Completed
            </span>
            <span className="inline-flex items-center gap-1 text-muted-foreground">
              <span className="h-2 w-4 rounded-xs border border-dashed border-slate-400 bg-slate-400/20" />{" "}
              Baseline
            </span>
          </div>

          {/* 3-Level Zoom Switcher */}
          <div className="inline-flex rounded-lg border bg-muted/40 p-0.5">
            <Button
              size="xs"
              variant={zoom === "day" ? "default" : "ghost"}
              onClick={() => setZoom("day")}
            >
              Harian
            </Button>
            <Button
              size="xs"
              variant={zoom === "week" ? "default" : "ghost"}
              onClick={() => setZoom("week")}
            >
              Mingguan
            </Button>
            <Button
              size="xs"
              variant={zoom === "month" ? "default" : "ghost"}
              onClick={() => setZoom("month")}
            >
              Bulanan
            </Button>
          </div>
        </div>
      </div>

      <DndContext
        sensors={sensors}
        onDragMove={handleDragMove}
        onDragEnd={handleDragEnd}
        onDragCancel={() => setActiveDrag(null)}
      >
        <div className="overflow-x-auto rounded-xl border bg-card">
          <div style={{ minWidth: `${272 + trackWidth}px` }}>
            {/* Top Calendar Axis (Months + Days/Weeks + Today Pill) */}
            <div className="sticky top-0 z-20 flex border-b bg-muted/50 text-xs backdrop-blur-xs">
              <div className="w-68 shrink-0 border-r px-3 py-2 font-semibold">
                PIC Swimlane &amp; Daily Heatmap
              </div>
              <div
                className="relative"
                style={{ width: `${trackWidth}px` }}
              >
                {/* Row 1: Month Headers */}
                <div className="relative h-6 border-b border-border/60">
                  {calendarDays.map((d, idx) =>
                    d.isFirstOfMonth ? (
                      <span
                        key={d.iso}
                        style={{ left: `${idx * pxPerDay}px` }}
                        className="absolute top-1 border-l border-border pl-1.5 text-[11px] font-semibold text-foreground"
                      >
                        {d.monthLabel}
                      </span>
                    ) : null,
                  )}
                  {todayPx !== null && (
                    <span
                      style={{ left: `${todayPx}px` }}
                      className="absolute top-0.5 z-30 -translate-x-1/2 rounded bg-rose-600 px-1.5 py-0.5 text-[9px] font-bold text-white shadow-xs"
                    >
                      TODAY
                    </span>
                  )}
                </div>

                {/* Row 2: Day / Week Ticks with Weekend Shading */}
                <div
                  className="grid h-5 items-center"
                  style={{
                    gridTemplateColumns: `repeat(${totalDays}, ${pxPerDay}px)`,
                  }}
                >
                  {calendarDays.map((d) => (
                    <div
                      key={d.iso}
                      className={`h-full border-r border-border/30 text-center text-[9px] leading-5 select-none ${
                        d.isWeekend
                          ? "bg-rose-500/10 text-rose-600 dark:text-rose-300"
                          : "text-muted-foreground"
                      }`}
                    >
                      {zoom === "day"
                        ? d.dayOfMonth
                        : zoom === "week" && d.isMonday
                          ? d.dayOfMonth
                          : ""}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Swimlanes */}
            {lanes.length === 0 ? (
              <div className="py-12 text-center text-xs text-muted-foreground">
                No scheduled PIC tasks match active filters.
              </div>
            ) : (
              lanes.map((lane) => {
                const isOpen = expanded[lane.picId] ?? true;
                return (
                  <div key={lane.picId} className="border-b last:border-b-0">
                    {/* PIC Header + Daily Workload Heatmap Row */}
                    <div className="flex items-stretch bg-muted/20">
                      <button
                        type="button"
                        onClick={() =>
                          setExpanded((prev) => ({
                            ...prev,
                            [lane.picId]: !isOpen,
                          }))
                        }
                        className="flex w-68 shrink-0 items-center justify-between gap-2 border-r px-3 py-2 text-left text-xs hover:bg-muted/40"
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

                      {/* Daily Heatmap Cells */}
                      <div
                        className="relative grid items-center"
                        style={{
                          width: `${trackWidth}px`,
                          gridTemplateColumns: `repeat(${totalDays}, ${pxPerDay}px)`,
                        }}
                      >
                        {lane.dailyLoads.map((dl, idx) => {
                          const wknd = calendarDays[idx]?.isWeekend;
                          return (
                            <div
                              key={dl.date}
                              title={`${lane.fullName} — ${dl.date}: ${dl.activeCount} active (${dl.highPriorityCount} High/Crit) → ${dl.level}`}
                              className={`h-full border-r border-border/20 ${
                                dl.level !== "Idle"
                                  ? HEATMAP_CELL_CLASS[dl.level]
                                  : wknd
                                    ? "bg-rose-500/5"
                                    : ""
                              }`}
                            />
                          );
                        })}
                        {todayPx !== null && (
                          <div
                            style={{ left: `${todayPx}px` }}
                            className="pointer-events-none absolute inset-y-0 z-10 w-0.5 bg-rose-600/75"
                          />
                        )}
                      </div>
                    </div>

                    {/* Task Bars inside PIC Swimlane */}
                    {isOpen &&
                      lane.tasks.map((t) => (
                        <GanttTaskRow
                          key={t.id}
                          task={t}
                          rangeStart={rangeStart}
                          totalDays={totalDays}
                          pxPerDay={pxPerDay}
                          trackWidth={trackWidth}
                          todayPx={todayPx}
                          calendarDays={calendarDays}
                          activeDrag={
                            activeDrag?.taskId === t.id ? activeDrag : null
                          }
                          disabled={isPending}
                          onOpenModal={() => openRescheduleModal(t)}
                        />
                      ))}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </DndContext>

      {/* Click-to-Reschedule + SDLC Phase Deadline Modal */}
      <Dialog
        open={!!editingTask}
        onOpenChange={(open) => {
          if (!open) setEditingTask(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          {editingTask && (
            <form onSubmit={handleSaveModal} className="space-y-3">
              <DialogHeader>
                <DialogTitle className="text-sm font-semibold">
                  Reschedule Task &amp; SDLC Phase Guard
                </DialogTitle>
                <DialogDescription className="text-xs">
                  {editingTask.projectCode} — {editingTask.taskTitle}
                </DialogDescription>
              </DialogHeader>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <label className="mb-1 block font-medium">
                    Task Start Date
                  </label>
                  <Input
                    type="date"
                    value={editStart}
                    onChange={(e) => setEditStart(e.target.value)}
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium">
                    Task Target / Due Date
                  </label>
                  <Input
                    type="date"
                    value={editDue}
                    onChange={(e) => setEditDue(e.target.value)}
                  />
                </div>
              </div>

              {editingTask.timelineId && editingTask.phaseName && (
                <div className="space-y-1 rounded-lg border bg-muted/25 p-2.5 text-xs">
                  <label className="block font-semibold">
                    SDLC Phase End ({PHASE_LABELS[editingTask.phaseName]})
                  </label>
                  <p className="text-[11px] text-muted-foreground">
                    Pulling the phase end date earlier than an active task&apos;s due date sets{" "}
                    <code>scheduleWarning = true</code> without deleting task data.
                  </p>
                  <Input
                    type="date"
                    value={editPhaseEnd}
                    onChange={(e) => setEditPhaseEnd(e.target.value)}
                    className="mt-1 h-8 text-xs"
                  />
                </div>
              )}

              {editingTask.isRebaselined && editingTask.baselineStart && (
                <p className="rounded bg-blue-500/10 p-2 text-[11px] text-blue-700 dark:text-blue-300">
                  Baseline History: {editingTask.baselineStart} →{" "}
                  {editingTask.baselineEnd}
                  {editingTask.baselinePicName
                    ? ` (PIC: ${editingTask.baselinePicName})`
                    : ""}
                </p>
              )}

              <DialogFooter>
                <Button type="submit" size="sm" disabled={isPending}>
                  Save &amp; Sync Two-Way
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function GanttTaskRow({
  task,
  rangeStart,
  totalDays,
  pxPerDay,
  trackWidth,
  todayPx,
  calendarDays,
  activeDrag,
  disabled,
  onOpenModal,
}: {
  task: TimelineBarDto;
  rangeStart: string;
  totalDays: number;
  pxPerDay: number;
  trackWidth: number;
  todayPx: number | null;
  calendarDays: Array<{ iso: string; isWeekend: boolean }>;
  activeDrag: ActiveDragState | null;
  disabled: boolean;
  onOpenModal: () => void;
}) {
  const {
    setNodeRef: setMoveRef,
    listeners: moveListeners,
    attributes: moveAttributes,
  } = useDraggable({
    id: `move:${task.id}`,
    disabled: disabled || !task.startDate || !task.dueDate,
  });
  const {
    setNodeRef: setLeftRef,
    listeners: leftListeners,
    attributes: leftAttributes,
  } = useDraggable({
    id: `resize-start:${task.id}`,
    disabled: disabled || !task.startDate || !task.dueDate,
  });
  const {
    setNodeRef: setRightRef,
    listeners: rightListeners,
    attributes: rightAttributes,
  } = useDraggable({
    id: `resize-end:${task.id}`,
    disabled: disabled || !task.startDate || !task.dueDate,
  });

  const hasDates = !!(task.startDate && task.dueDate);
  const preview =
    hasDates && activeDrag
      ? computeAdjustedDates(
          task.startDate!,
          task.dueDate!,
          activeDrag.kind,
          activeDrag.deltaDays,
        )
      : { nextStart: task.startDate, nextDue: task.dueDate };

  const startOff =
    hasDates && preview.nextStart
      ? Math.max(0, dayOffset(rangeStart, preview.nextStart))
      : 0;
  const spanDays =
    hasDates && preview.nextStart && preview.nextDue
      ? Math.max(1, dayOffset(preview.nextStart, preview.nextDue) + 1)
      : 1;

  const leftPx = startOff * pxPerDay;
  const widthPx = Math.max(14, spanDays * pxPerDay);

  const hasBaseline = !!(
    task.isRebaselined &&
    task.baselineStart &&
    task.baselineEnd
  );
  const baseLeftPx = hasBaseline
    ? Math.max(0, dayOffset(rangeStart, task.baselineStart!)) * pxPerDay
    : 0;
  const baseWidthPx = hasBaseline
    ? Math.max(
        8,
        (dayOffset(task.baselineStart!, task.baselineEnd!) + 1) * pxPerDay,
      )
    : 0;

  const phaseEndPx =
    task.phaseEndDate
      ? (() => {
          const off = dayOffset(rangeStart, task.phaseEndDate);
          return off >= 0 && off < totalDays ? (off + 1) * pxPerDay : null;
        })()
      : null;

  return (
    <div className="flex items-center border-t border-border/50 text-xs hover:bg-muted/15">
      <div className="w-68 shrink-0 truncate border-r px-3 py-1.5 pl-7">
        <button
          type="button"
          onClick={onOpenModal}
          className="block max-w-full truncate text-left font-medium hover:text-primary hover:underline"
          title={task.taskTitle}
        >
          {task.taskTitle}
        </button>
        <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
          <span className="font-mono">{task.projectCode}</span>
          <span>• {task.progressPct}%</span>
          {task.isRebaselined && (
            <span className="inline-flex items-center gap-0.5 text-blue-600 dark:text-blue-400">
              <HistoryIcon className="size-2.5" /> Re-base
            </span>
          )}
          {task.scheduleWarning && (
            <span className="inline-flex items-center gap-0.5 font-semibold text-rose-600 dark:text-rose-400">
              <AlertTriangleIcon className="size-2.5" /> Overrun
            </span>
          )}
        </div>
      </div>

      <div
        className="relative h-10"
        style={{ width: `${trackWidth}px` }}
      >
        {/* Subtle weekend background columns */}
        <div
          className="pointer-events-none absolute inset-0 grid"
          style={{
            gridTemplateColumns: `repeat(${totalDays}, ${pxPerDay}px)`,
          }}
        >
          {calendarDays.map((d) => (
            <div
              key={d.iso}
              className={
                d.isWeekend
                  ? "border-r border-border/15 bg-rose-500/5"
                  : "border-r border-border/15"
              }
            />
          ))}
        </div>

        {/* Today line */}
        {todayPx !== null && (
          <div
            style={{ left: `${todayPx}px` }}
            className="pointer-events-none absolute inset-y-0 z-10 w-0.5 bg-rose-600/60"
          />
        )}

        {/* Phase End Marker */}
        {phaseEndPx !== null && task.scheduleWarning && (
          <div
            style={{ left: `${phaseEndPx}px` }}
            title={`Locked Phase End: ${task.phaseEndDate}`}
            className="pointer-events-none absolute inset-y-0 z-10 w-0.5 border-l border-dashed border-amber-500"
          />
        )}

        {/* Ghost Baseline Bar */}
        {hasBaseline && (
          <div
            style={{ left: `${baseLeftPx}px`, width: `${baseWidthPx}px` }}
            title={`Original Baseline: ${task.baselineStart} → ${task.baselineEnd}${
              task.baselinePicName ? ` (${task.baselinePicName})` : ""
            }`}
            className="absolute top-1 h-2 rounded border border-dashed border-slate-400/80 bg-slate-400/25"
          />
        )}

        {hasDates ? (
          <div
            style={{ left: `${leftPx}px`, width: `${widthPx}px` }}
            className={`group absolute top-3.5 z-10 flex h-5 items-center rounded shadow-xs ${
              BAR_HEALTH_CLASS[task.barHealth]
            } ${
              task.scheduleWarning ? "ring-2 ring-rose-500 ring-offset-1" : ""
            }`}
          >
            {/* Left Resize Handle */}
            <div
              ref={setLeftRef}
              {...leftListeners}
              {...leftAttributes}
              title="Drag left edge to adjust start date"
              className="h-full w-2 shrink-0 cursor-ew-resize rounded-l bg-black/20 opacity-0 transition group-hover:opacity-100"
            />

            {/* Main Draggable Bar Body */}
            <div
              ref={setMoveRef}
              {...moveListeners}
              {...moveAttributes}
              onClick={onOpenModal}
              title={`${task.taskTitle} (${preview.nextStart} → ${preview.nextDue}, ${task.progressPct}%) — Drag to shift or click to edit`}
              className="flex min-w-0 flex-1 cursor-grab items-center gap-1 truncate px-1 text-[10px] font-medium active:cursor-grabbing"
            >
              <GripHorizontalIcon className="size-2.5 shrink-0 opacity-70" />
              <span className="truncate">{task.taskTitle}</span>
            </div>

            {/* Right Resize Handle */}
            <div
              ref={setRightRef}
              {...rightListeners}
              {...rightAttributes}
              title="Drag right edge to adjust target date"
              className="h-full w-2 shrink-0 cursor-ew-resize rounded-r bg-black/20 opacity-0 transition group-hover:opacity-100"
            />

            {/* Live Drag Delta Pill */}
            {activeDrag && activeDrag.deltaDays !== 0 && (
              <span className="pointer-events-none absolute -top-5 left-1/2 -translate-x-1/2 rounded bg-foreground px-1.5 py-0.5 font-mono text-[9px] text-background whitespace-nowrap shadow">
                {activeDrag.deltaDays > 0
                  ? `+${activeDrag.deltaDays}d`
                  : `${activeDrag.deltaDays}d`}{" "}
                ({preview.nextStart}..{preview.nextDue})
              </span>
            )}
          </div>
        ) : (
          <button
            type="button"
            onClick={onOpenModal}
            className="relative z-10 ml-3 mt-2 rounded border border-dashed bg-background/80 px-2 py-0.5 text-[10px] text-muted-foreground hover:text-foreground"
          >
            + Set schedule dates
          </button>
        )}
      </div>
    </div>
  );
}
