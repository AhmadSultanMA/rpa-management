"use client";

import { useMemo, useState, useTransition } from "react";
import { Priority, TaskOrigin, TaskStatus } from "@prisma/client";
import {
  AlertTriangleIcon,
  HistoryIcon,
  KanbanIcon,
  PlusIcon,
  TableIcon,
  Trash2Icon,
} from "lucide-react";
import { toast } from "sonner";
import { PriorityBadge, TaskStatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { PRIORITY_META, TASK_STATUS_META } from "@/lib/tokens";
import {
  createTaskAction,
  deleteTaskAction,
  updateTaskAction,
} from "@/server/actions/task-actions";

export interface TaskRowDto {
  id: string;
  taskTitle: string;
  projectId: string;
  projectCode: string;
  projectName: string;
  picId: string | null;
  picName: string | null;
  baselinePicName: string | null;
  priority: Priority;
  status: TaskStatus;
  startDate: string | null;
  dueDate: string | null;
  baselineStart: string | null;
  baselineEnd: string | null;
  isRebaselined: boolean;
  progressPct: number;
  lastActivity: string | null;
  blockerNotes: string | null;
  scheduleWarning: boolean;
  origin: TaskOrigin;
}

const STATUS_COLUMNS: TaskStatus[] = [
  "TODO",
  "IN_PROGRESS",
  "REVIEW",
  "BLOCKED",
  "DONE",
];

export function TasksWorkspace({
  tasks,
  projects,
  pics,
}: {
  tasks: TaskRowDto[];
  projects: Array<{ id: string; projectCode: string; projectName: string }>;
  pics: Array<{ id: string; fullName: string; team: string }>;
}) {
  const [view, setView] = useState<"grid" | "kanban">("grid");
  const [groupBy, setGroupBy] = useState<"none" | "pic" | "project">("pic");
  const [isPending, startTransition] = useTransition();

  // Quick Add Task state
  const [quickTitle, setQuickTitle] = useState("");
  const [quickProjectId, setQuickProjectId] = useState(projects[0]?.id ?? "");
  const [quickPicId, setQuickPicId] = useState(pics[0]?.id ?? "");
  const [quickStart, setQuickStart] = useState("");
  const [quickDue, setQuickDue] = useState("");
  const [quickPriority, setQuickPriority] = useState<Priority>("MEDIUM");

  const patchTask = (id: string, patch: Omit<Parameters<typeof updateTaskAction>[0], "id">) => {
    startTransition(async () => {
      const res = await updateTaskAction({ id, ...patch });
      if (!res.ok) toast.error(res.error ?? "Task update failed");
      else toast.success("Task synced (Timeline & Project rolled up)");
    });
  };

  const handleQuickAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickTitle.trim() || !quickProjectId) return;
    startTransition(async () => {
      const res = await createTaskAction({
        projectId: quickProjectId,
        picId: quickPicId || null,
        taskTitle: quickTitle.trim(),
        priority: quickPriority,
        startDate: quickStart || null,
        dueDate: quickDue || null,
      });
      if (!res.ok) {
        toast.error(res.error ?? "Could not add task");
        return;
      }
      setQuickTitle("");
      toast.success("Task added & rolled up to Timeline");
    });
  };

  const groups = useMemo(() => {
    if (groupBy === "none") {
      return [{ key: "all", title: `All Tasks (${tasks.length})`, items: tasks }];
    }
    const map = new Map<string, { title: string; items: TaskRowDto[] }>();
    for (const t of tasks) {
      const key =
        groupBy === "pic"
          ? (t.picId ?? "unassigned")
          : t.projectId;
      const title =
        groupBy === "pic"
          ? (t.picName ?? "Unassigned PIC")
          : `${t.projectCode} — ${t.projectName}`;
      const bucket = map.get(key) ?? { title, items: [] };
      bucket.items.push(t);
      map.set(key, bucket);
    }
    return Array.from(map.entries()).map(([key, v]) => ({
      key,
      title: `${v.title} (${v.items.length})`,
      items: v.items,
    }));
  }, [tasks, groupBy]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            PIC Workspace &amp; To-Do (To Do List RPA)
          </h1>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            <span className="font-mono font-medium tabular-nums">{tasks.length}</span> tasks • Inline edits &amp; progress sliders auto-sync with Ongoing Timeline &amp; Master Projects
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {view === "grid" && (
            <select
              aria-label="Group tasks by"
              value={groupBy}
              onChange={(e) =>
                setGroupBy(e.target.value as "none" | "pic" | "project")
              }
              className="h-8 rounded-lg border bg-background px-2 text-xs"
            >
              <option value="pic">Group by PIC</option>
              <option value="project">Group by Project</option>
              <option value="none">Flat Spreadsheet</option>
            </select>
          )}

          <div className="inline-flex rounded-lg border bg-muted/40 p-0.5">
            <Button
              variant={view === "grid" ? "default" : "ghost"}
              size="xs"
              onClick={() => setView("grid")}
            >
              <TableIcon className="size-3.5" />
              Spreadsheet Grid
            </Button>
            <Button
              variant={view === "kanban" ? "default" : "ghost"}
              size="xs"
              onClick={() => setView("kanban")}
            >
              <KanbanIcon className="size-3.5" />
              Kanban Board
            </Button>
          </div>
        </div>
      </div>

      {/* Quick Add Task Bar */}
      <form
        onSubmit={handleQuickAdd}
        className="grid gap-2 rounded-xl border bg-card p-3 sm:grid-cols-12"
      >
        <Input
          placeholder="Quick add task / module activity..."
          value={quickTitle}
          onChange={(e) => setQuickTitle(e.target.value)}
          className="h-8 text-xs sm:col-span-3"
          required
        />
        <select
          value={quickProjectId}
          onChange={(e) => setQuickProjectId(e.target.value)}
          className="h-8 rounded-lg border bg-background px-2 text-xs sm:col-span-3"
        >
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.projectCode} — {p.projectName}
            </option>
          ))}
        </select>
        <select
          value={quickPicId}
          onChange={(e) => setQuickPicId(e.target.value)}
          className="h-8 rounded-lg border bg-background px-2 text-xs sm:col-span-2"
        >
          <option value="">Unassigned</option>
          {pics.map((p) => (
            <option key={p.id} value={p.id}>
              {p.fullName}
            </option>
          ))}
        </select>
        <Input
          type="date"
          value={quickStart}
          onChange={(e) => setQuickStart(e.target.value)}
          className="h-8 text-xs sm:col-span-1"
          title="Start Date"
        />
        <Input
          type="date"
          value={quickDue}
          onChange={(e) => setQuickDue(e.target.value)}
          className="h-8 text-xs sm:col-span-2"
          title="Target / Due Date"
        />
        <select
          value={quickPriority}
          onChange={(e) => setQuickPriority(e.target.value as Priority)}
          className="hidden"
        />
        <Button
          type="submit"
          size="sm"
          disabled={isPending}
          className="h-8 sm:col-span-1"
        >
          <PlusIcon className="size-3.5" />
          Add
        </Button>
      </form>

      {view === "grid" ? (
        tasks.length === 0 ? (
          <div className="rounded-xl border bg-card py-12 text-center text-xs text-muted-foreground">
            No PIC tasks match active filters. Use Quick Add above to create one.
          </div>
        ) : (
          <div
            className="space-y-4"
            onKeyDown={(e) => {
              // Spreadsheet keyboard navigation: Alt+ArrowDown / Alt+ArrowUp moves focus vertically in the same column
              if (!e.altKey || (e.key !== "ArrowDown" && e.key !== "ArrowUp")) {
                return;
              }
              const target = e.target as HTMLElement;
              const col = target.getAttribute("data-grid-col");
              if (!col) return;
              const allInCol = Array.from(
                e.currentTarget.querySelectorAll<HTMLElement>(
                  `[data-grid-col="${col}"]`,
                ),
              );
              const idx = allInCol.indexOf(target);
              if (idx < 0) return;
              const nextIdx = e.key === "ArrowDown" ? idx + 1 : idx - 1;
              if (nextIdx >= 0 && nextIdx < allInCol.length) {
                e.preventDefault();
                allInCol[nextIdx].focus();
              }
            }}
          >
            <p className="text-[11px] text-muted-foreground">
              Keyboard tip: press <kbd className="rounded border bg-muted px-1 font-mono">Alt + ↑/↓</kbd> inside any cell to move across rows in the same column, or <kbd className="rounded border bg-muted px-1 font-mono">Enter</kbd> to commit edits.
            </p>
            {groups.map((grp) => (
              <div
                key={grp.key}
                className="overflow-hidden rounded-xl border bg-card"
              >
                <div className="border-b bg-muted/35 px-3 py-2 text-xs font-semibold">
                  {grp.title}
                </div>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="text-xs">Task &amp; Project</TableHead>
                      <TableHead className="text-xs">PIC</TableHead>
                      <TableHead className="text-xs">Priority</TableHead>
                      <TableHead className="text-xs">Start → Target</TableHead>
                      <TableHead className="w-48 text-xs">
                        Progress (Slider)
                      </TableHead>
                      <TableHead className="text-xs">Status</TableHead>
                      <TableHead className="w-10 text-xs" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {grp.items.map((t) => (
                      <TaskGridRow
                        key={t.id}
                        task={t}
                        pics={pics}
                        disabled={isPending}
                        onPatch={(patch) => patchTask(t.id, patch)}
                        onDelete={() => {
                          startTransition(async () => {
                            await deleteTaskAction(t.id);
                            toast.success("Task deleted");
                          });
                        }}
                      />
                    ))}
                  </TableBody>
                </Table>
              </div>
            ))}
          </div>
        )
      ) : (
        <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-5">
          {STATUS_COLUMNS.map((st) => {
            const colTasks = tasks.filter((t) => t.status === st);
            return (
              <div
                key={st}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  const tid = e.dataTransfer.getData("text/task-id");
                  if (tid) patchTask(tid, { status: st });
                }}
                className="flex flex-col gap-2 rounded-xl border bg-muted/25 p-2.5"
              >
                <div className="flex items-center justify-between px-1">
                  <TaskStatusBadge status={st} />
                  <span className="text-xs font-semibold tabular-nums">
                    {colTasks.length}
                  </span>
                </div>
                <div className="flex max-h-[68vh] flex-col gap-2 overflow-y-auto">
                  {colTasks.map((t) => (
                    <div
                      key={t.id}
                      draggable
                      onDragStart={(e) =>
                        e.dataTransfer.setData("text/task-id", t.id)
                      }
                      className="space-y-2 rounded-lg border bg-card p-2.5 text-xs shadow-2xs"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate font-mono text-[10px] text-muted-foreground">
                          {t.projectCode}
                        </span>
                        <PriorityBadge priority={t.priority} />
                      </div>
                      <div className="font-medium leading-snug">
                        {t.taskTitle}
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        {t.picName ?? "Unassigned"} • {t.dueDate ?? "No due"}
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full rounded-full bg-primary"
                            style={{ width: `${t.progressPct}%` }}
                          />
                        </div>
                        <span className="text-[11px] font-semibold tabular-nums">
                          {t.progressPct}%
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function TaskGridRow({
  task,
  pics,
  disabled,
  onPatch,
  onDelete,
}: {
  task: TaskRowDto;
  pics: Array<{ id: string; fullName: string }>;
  disabled: boolean;
  onPatch: (patch: Omit<Parameters<typeof updateTaskAction>[0], "id">) => void;
  onDelete: () => void;
}) {
  const [pct, setPct] = useState(task.progressPct);

  return (
    <TableRow className="hover:bg-muted/35">
      <TableCell className="max-w-xs py-2">
        <input
          type="text"
          data-grid-col="title"
          defaultValue={task.taskTitle}
          key={`title-${task.id}-${task.taskTitle}`}
          disabled={disabled}
          aria-label={`Task title for ${task.taskTitle}`}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          }}
          onBlur={(e) => {
            const v = e.target.value.trim();
            if (v.length >= 2 && v !== task.taskTitle) {
              onPatch({ taskTitle: v });
            }
          }}
          className="w-full rounded border border-transparent bg-transparent px-1 py-0.5 text-xs font-medium outline-none hover:border-border focus:border-ring focus:bg-background"
        />
        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
          <span className="font-mono">{task.projectCode}</span>
          {task.isRebaselined && (
            <span
              title={`Baseline: ${task.baselinePicName ?? "-"} (${task.baselineStart ?? "-"} → ${task.baselineEnd ?? "-"})`}
              className="inline-flex items-center gap-0.5 rounded bg-blue-500/15 px-1.5 text-[10px] font-medium text-blue-700 dark:text-blue-300"
            >
              <HistoryIcon className="size-2.5" /> Re-baselined
            </span>
          )}
          {task.origin === "TIMELINE_FALLBACK" && (
            <span className="rounded bg-purple-500/15 px-1.5 text-[10px] font-medium text-purple-700 dark:text-purple-300">
              Timeline Fallback
            </span>
          )}
          {task.scheduleWarning && (
            <span className="inline-flex items-center gap-0.5 rounded bg-rose-500/15 px-1.5 text-[10px] font-semibold text-rose-700 dark:text-rose-300">
              <AlertTriangleIcon className="size-2.5" /> Phase Overrun
            </span>
          )}
        </div>
      </TableCell>

      <TableCell className="py-2">
        <select
          data-grid-col="pic"
          aria-label={`PIC for ${task.taskTitle}`}
          value={task.picId ?? ""}
          disabled={disabled}
          onChange={(e) => onPatch({ picId: e.target.value || null })}
          className="h-7 max-w-36 rounded border bg-background px-1.5 text-xs"
        >
          <option value="">Unassigned</option>
          {pics.map((p) => (
            <option key={p.id} value={p.id}>
              {p.fullName}
            </option>
          ))}
        </select>
      </TableCell>

      <TableCell className="py-2">
        <select
          data-grid-col="priority"
          aria-label={`Priority for ${task.taskTitle}`}
          value={task.priority}
          disabled={disabled}
          onChange={(e) => onPatch({ priority: e.target.value as Priority })}
          className="h-7 rounded border bg-background px-1.5 text-xs"
        >
          {(Object.keys(PRIORITY_META) as Priority[]).map((pr) => (
            <option key={pr} value={pr}>
              {PRIORITY_META[pr].label}
            </option>
          ))}
        </select>
      </TableCell>

      <TableCell className="py-2">
        <div className="flex items-center gap-1">
          <input
            type="date"
            data-grid-col="start"
            defaultValue={task.startDate ?? ""}
            key={`s-${task.id}-${task.startDate}`}
            disabled={disabled}
            onKeyDown={(e) => {
              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            }}
            onBlur={(e) => {
              if ((e.target.value || null) !== task.startDate) {
                onPatch({ startDate: e.target.value || null });
              }
            }}
            className="h-7 rounded border bg-background px-1.5 text-[11px]"
          />
          <span className="text-muted-foreground">→</span>
          <input
            type="date"
            data-grid-col="due"
            defaultValue={task.dueDate ?? ""}
            key={`d-${task.id}-${task.dueDate}`}
            disabled={disabled}
            onKeyDown={(e) => {
              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            }}
            onBlur={(e) => {
              if ((e.target.value || null) !== task.dueDate) {
                onPatch({ dueDate: e.target.value || null });
              }
            }}
            className="h-7 rounded border bg-background px-1.5 text-[11px]"
          />
        </div>
      </TableCell>

      <TableCell className="py-2">
        <div className="flex items-center gap-2">
          <input
            type="range"
            data-grid-col="progress"
            min={0}
            max={100}
            step={5}
            value={pct}
            disabled={disabled}
            onChange={(e) => setPct(Number(e.target.value))}
            onKeyUp={(e) => {
              if (
                (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "Enter") &&
                pct !== task.progressPct
              ) {
                onPatch({ progressPct: pct });
              }
            }}
            onMouseUp={() => {
              if (pct !== task.progressPct) onPatch({ progressPct: pct });
            }}
            onTouchEnd={() => {
              if (pct !== task.progressPct) onPatch({ progressPct: pct });
            }}
            aria-label={`Progress for ${task.taskTitle}`}
            className="h-1.5 w-24 cursor-pointer accent-emerald-600"
          />
          <span className="w-10 text-right font-mono text-xs font-semibold tabular-nums">
            {pct}%
          </span>
        </div>
      </TableCell>

      <TableCell className="py-2">
        <select
          data-grid-col="status"
          aria-label={`Status for ${task.taskTitle}`}
          value={task.status}
          disabled={disabled}
          onChange={(e) => onPatch({ status: e.target.value as TaskStatus })}
          className="h-7 rounded border bg-background px-1.5 text-xs"
        >
          {(Object.keys(TASK_STATUS_META) as TaskStatus[]).map((st) => (
            <option key={st} value={st}>
              {TASK_STATUS_META[st].label}
            </option>
          ))}
        </select>
      </TableCell>

      <TableCell className="py-2">
        <Button
          variant="ghost"
          size="icon-xs"
          disabled={disabled}
          onClick={onDelete}
          aria-label={`Delete ${task.taskTitle}`}
        >
          <Trash2Icon className="size-3.5 text-muted-foreground hover:text-rose-600" />
        </Button>
      </TableCell>
    </TableRow>
  );
}
