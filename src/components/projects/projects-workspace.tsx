"use client";

import { useMemo, useState, useTransition } from "react";
import {
  BotStatus,
  LifecycleStatus,
  PhaseStatus,
  PhaseType,
  Priority,
  TaskStatus,
} from "@prisma/client";
import {
  columnFilteringFeature,
  createColumnHelper,
  createFilteredRowModel,
  createSortedRowModel,
  filterFns,
  rowSortingFeature,
  sortFns,
  tableFeatures,
  useTable,
} from "@tanstack/react-table";
import {
  AlertTriangleIcon,
  ArrowUpDownIcon,
  CheckCircle2Icon,
  KanbanIcon,
  PlusIcon,
  SparklesIcon,
  TableIcon,
  Trash2Icon,
} from "lucide-react";
import { toast } from "sonner";
import {
  BotStatusBadge,
  LifecycleBadge,
  PriorityBadge,
  TaskStatusBadge,
} from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { formatMinuteWib } from "@/lib/format";
import { LIFECYCLE_META, PHASE_LABELS, PRIORITY_META } from "@/lib/tokens";
import {
  createProjectAction,
  deleteProjectAction,
  updateProjectAction,
  updateProjectPhaseAction,
} from "@/server/actions/project-actions";

export interface ProjectPhaseDto {
  id: string;
  phase: PhaseType;
  startDate: string | null;
  endDate: string | null;
  progressPct: number;
  phaseStatus: PhaseStatus;
  timelineStatus: string;
  note: string | null;
  isApplicable: boolean;
  datesLocked: boolean;
}

export interface ProjectTaskDto {
  id: string;
  taskTitle: string;
  picName: string | null;
  status: TaskStatus;
  priority: Priority;
  progressPct: number;
  startDate: string | null;
  dueDate: string | null;
  isRebaselined: boolean;
  scheduleWarning: boolean;
}

export interface ProjectRobotDto {
  id: string;
  robotName: string;
  operationalStatus: BotStatus;
  scheduleFrequency: string;
  scheduleText: string | null;
  durationMinutes: number;
  serverHostname: string | null;
  serverIp: string | null;
  runSlots: number[];
}

export interface ProjectRowDto {
  id: string;
  projectCode: string;
  projectName: string;
  businessUnit: string | null;
  lifecycleStatus: LifecycleStatus;
  priority: Priority;
  leadPicId: string | null;
  leadPicName: string | null;
  picIdgName: string | null;
  picPmoName: string | null;
  picPmName: string | null;
  picUserContact: string | null;
  crName: string | null;
  projectRefCode: string | null;
  interconnection: string | null;
  requiredSoftware: string | null;
  description: string | null;
  progressNote: string | null;
  packageVersion: string | null;
  startDate: string | null;
  endDate: string | null;
  targetGoLiveDate: string | null;
  overallProgress: number;
  recommendedStatus: LifecycleStatus | null;
  isUnregistered: boolean;
  phases: ProjectPhaseDto[];
  tasks: ProjectTaskDto[];
  robots: ProjectRobotDto[];
}

export interface PicOptionDto {
  id: string;
  fullName: string;
  team: string;
}

const projectTableFeatures = tableFeatures({
  rowSortingFeature,
  columnFilteringFeature,
  sortedRowModel: createSortedRowModel(),
  filteredRowModel: createFilteredRowModel(),
  sortFns,
  filterFns,
});

const columnHelper = createColumnHelper<typeof projectTableFeatures, ProjectRowDto>();

const KANBAN_GROUPS: Array<{
  title: string;
  statuses: LifecycleStatus[];
  targetStatus: LifecycleStatus;
}> = [
  {
    title: "Ideation & Intake",
    statuses: ["NOT_STARTED", "FS_MEETING", "WAITING_CR"],
    targetStatus: "NOT_STARTED",
  },
  {
    title: "Development",
    statuses: ["DEVELOPMENT"],
    targetStatus: "DEVELOPMENT",
  },
  {
    title: "SIT, UAT & RCB",
    statuses: ["TMP", "SIT_UAT", "RCB", "DEPLOYMENT", "PTR"],
    targetStatus: "SIT_UAT",
  },
  {
    title: "Live / Production",
    statuses: ["LIVE"],
    targetStatus: "LIVE",
  },
  {
    title: "On Hold",
    statuses: ["ON_HOLD"],
    targetStatus: "ON_HOLD",
  },
];

export function ProjectsWorkspace({
  projects,
  pics,
}: {
  projects: ProjectRowDto[];
  pics: PicOptionDto[];
}) {
  const [view, setView] = useState<"table" | "kanban">("table");
  const [showRetired, setShowRetired] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ProjectRowDto | null>(null);
  const [isPending, startTransition] = useTransition();

  // New Project dialog state
  const [newName, setNewName] = useState("");
  const [newUnit, setNewUnit] = useState("CTG");
  const [newStatus, setNewStatus] = useState<LifecycleStatus>("DEVELOPMENT");
  const [newPriority, setNewPriority] = useState<Priority>("MEDIUM");
  const [newLeadId, setNewLeadId] = useState("");
  const [newTargetDate, setNewTargetDate] = useState("");
  const [newDesc, setNewDesc] = useState("");

  const visibleProjects = useMemo(
    () =>
      showRetired
        ? projects
        : projects.filter((p) => p.lifecycleStatus !== "RETIRED"),
    [projects, showRetired],
  );

  const selectedProject = useMemo(
    () => projects.find((p) => p.id === selectedId) ?? null,
    [projects, selectedId],
  );

  const quickUpdate = (id: string, patch: Parameters<typeof updateProjectAction>[0]) => {
    startTransition(async () => {
      const res = await updateProjectAction({ ...patch, id });
      if (!res.ok) toast.error(res.error ?? "Update failed");
      else toast.success("Project updated");
    });
  };

  const columns = useMemo(
    () =>
      columnHelper.columns([
        columnHelper.accessor("projectCode", {
        header: "Code",
        cell: (info) => (
          <div className="font-mono text-xs font-semibold">
            {info.getValue()}
          </div>
        ),
      }),
      columnHelper.accessor("projectName", {
        header: "Project / Process",
        cell: ({ row }) => {
          const p = row.original;
          return (
            <div className="max-w-xs space-y-0.5">
              <button
                type="button"
                onClick={() => setSelectedId(p.id)}
                className="text-left font-medium hover:text-primary hover:underline"
              >
                {p.projectName}
              </button>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                {p.businessUnit && <span>{p.businessUnit}</span>}
                {p.projectRefCode && (
                  <span className="rounded bg-muted px-1 font-mono">
                    {p.projectRefCode}
                  </span>
                )}
                {p.isUnregistered && (
                  <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                    <AlertTriangleIcon className="size-2.5" /> Unregistered
                  </span>
                )}
                {p.recommendedStatus === "LIVE" && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      quickUpdate(p.id, { id: p.id, lifecycleStatus: "LIVE" });
                    }}
                    className="inline-flex items-center gap-0.5 rounded bg-emerald-500/15 px-1.5 text-[10px] font-semibold text-emerald-700 hover:bg-emerald-500/25 dark:text-emerald-300"
                  >
                    <SparklesIcon className="size-2.5" /> Promote to Live
                  </button>
                )}
              </div>
            </div>
          );
        },
      }),
      columnHelper.accessor("lifecycleStatus", {
        header: "Lifecycle Status",
        cell: ({ row }) => {
          const p = row.original;
          return (
            <select
              aria-label={`Status for ${p.projectName}`}
              value={p.lifecycleStatus}
              disabled={isPending}
              onChange={(e) =>
                quickUpdate(p.id, {
                  id: p.id,
                  lifecycleStatus: e.target.value as LifecycleStatus,
                })
              }
              className="h-7 rounded-md border bg-background px-1.5 text-xs outline-none"
            >
              {(Object.keys(LIFECYCLE_META) as LifecycleStatus[]).map((st) => (
                <option key={st} value={st}>
                  {LIFECYCLE_META[st].label}
                </option>
              ))}
            </select>
          );
        },
      }),
      columnHelper.accessor("priority", {
        header: "Priority",
        cell: ({ row }) => {
          const p = row.original;
          return (
            <select
              aria-label={`Priority for ${p.projectName}`}
              value={p.priority}
              disabled={isPending}
              onChange={(e) =>
                quickUpdate(p.id, {
                  id: p.id,
                  priority: e.target.value as Priority,
                })
              }
              className="h-7 rounded-md border bg-background px-1.5 text-xs outline-none"
            >
              {(Object.keys(PRIORITY_META) as Priority[]).map((pr) => (
                <option key={pr} value={pr}>
                  {PRIORITY_META[pr].label}
                </option>
              ))}
            </select>
          );
        },
      }),
      columnHelper.accessor("leadPicName", {
        header: "Lead PIC",
        cell: ({ row }) => (
          <span className="text-xs">
            {row.original.leadPicName ?? row.original.picIdgName ?? "—"}
          </span>
        ),
      }),
      columnHelper.accessor("overallProgress", {
        header: "Progress",
        cell: ({ row }) => {
          const pct = row.original.overallProgress;
          return (
            <div className="flex w-28 items-center gap-2">
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all"
                  style={{ width: `${pct}%` }}
                />
              </div>
              <span className="w-9 text-right font-mono text-xs font-medium tabular-nums">
                {pct}%
              </span>
            </div>
          );
        },
      }),
      columnHelper.accessor("targetGoLiveDate", {
        header: "Target Go-Live",
        cell: (info) => (
          <span className="font-mono text-xs tabular-nums text-muted-foreground">
            {info.getValue() ?? "—"}
          </span>
        ),
      }),
      columnHelper.display({
        id: "counts",
        header: "Tasks / Bots",
        cell: ({ row }) => (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedId(row.original.id)}
              className="rounded border px-2 py-0.5 text-xs hover:bg-muted"
            >
              {row.original.tasks.length} tasks • {row.original.robots.length} bots
            </button>
            <Button
              variant="ghost"
              size="icon-xs"
              disabled={isPending}
              onClick={() => setDeleteTarget(row.original)}
              aria-label={`Delete project ${row.original.projectName}`}
            >
              <Trash2Icon className="size-3.5 text-muted-foreground hover:text-rose-600" />
            </Button>
          </div>
        ),
      }),
    ]),
    [isPending],
  );

  const table = useTable({
    features: projectTableFeatures,
    data: visibleProjects,
    columns,
  });

  const handleCreateProject = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await createProjectAction({
        projectName: newName,
        businessUnit: newUnit,
        lifecycleStatus: newStatus,
        priority: newPriority,
        leadPicId: newLeadId || null,
        targetGoLiveDate: newTargetDate || null,
        description: newDesc || null,
      });
      if (!res.ok) {
        toast.error(res.error ?? "Failed to create project");
        return;
      }
      toast.success("Project registered in Master Repository");
      setNewName("");
      setNewDesc("");
      setCreateOpen(false);
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Master Projects (Manage RPA)
          </h1>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            <span className="font-mono font-medium tabular-nums">{visibleProjects.length}</span> projects displayed • Click any project to open the 4-tab contextual drawer
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={showRetired}
              onChange={(e) => setShowRetired(e.target.checked)}
              className="rounded"
            />
            Show Retired
          </label>

          <div className="inline-flex rounded-lg border bg-muted/40 p-0.5">
            <Button
              variant={view === "table" ? "default" : "ghost"}
              size="xs"
              onClick={() => setView("table")}
            >
              <TableIcon className="size-3.5" />
              Data Table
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

          <Dialog open={createOpen} onOpenChange={setCreateOpen}>
            <DialogTrigger render={<Button size="sm" />}>
              <PlusIcon className="size-4" />
              New Project
            </DialogTrigger>
            <DialogContent className="sm:max-w-lg">
              <form onSubmit={handleCreateProject} className="space-y-3">
                <DialogHeader>
                  <DialogTitle>Register New RPA Project</DialogTitle>
                  <DialogDescription>
                    Creates a Master Project along with its 5 SDLC timeline phases.
                  </DialogDescription>
                </DialogHeader>
                <div className="space-y-2">
                  <label className="block text-xs font-medium">Project Name *</label>
                  <Input
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="e.g. Otomasi Rekonsiliasi QRIS..."
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-medium">Business Unit</label>
                    <Input
                      value={newUnit}
                      onChange={(e) => setNewUnit(e.target.value)}
                      placeholder="CTG / DBO / FCG"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium">Target Go-Live</label>
                    <Input
                      type="date"
                      value={newTargetDate}
                      onChange={(e) => setNewTargetDate(e.target.value)}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-xs font-medium">Status</label>
                    <select
                      value={newStatus}
                      onChange={(e) => setNewStatus(e.target.value as LifecycleStatus)}
                      className="h-8 w-full rounded-lg border bg-background px-2 text-xs"
                    >
                      {(Object.keys(LIFECYCLE_META) as LifecycleStatus[]).map((st) => (
                        <option key={st} value={st}>
                          {LIFECYCLE_META[st].label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium">Priority</label>
                    <select
                      value={newPriority}
                      onChange={(e) => setNewPriority(e.target.value as Priority)}
                      className="h-8 w-full rounded-lg border bg-background px-2 text-xs"
                    >
                      {(Object.keys(PRIORITY_META) as Priority[]).map((pr) => (
                        <option key={pr} value={pr}>
                          {PRIORITY_META[pr].label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium">Lead PIC</label>
                    <select
                      value={newLeadId}
                      onChange={(e) => setNewLeadId(e.target.value)}
                      className="h-8 w-full rounded-lg border bg-background px-2 text-xs"
                    >
                      <option value="">Unassigned</option>
                      {pics.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.fullName}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium">Scope / Notes</label>
                  <Textarea
                    rows={3}
                    value={newDesc}
                    onChange={(e) => setNewDesc(e.target.value)}
                  />
                </div>
                <DialogFooter>
                  <Button type="submit" disabled={isPending}>
                    Create Project
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      {view === "table" ? (
        <div className="overflow-hidden rounded-xl border bg-card">
          <Table>
            <TableHeader>
              {table.getHeaderGroups().map((hg) => (
                <TableRow key={hg.id}>
                  {hg.headers.map((header) => (
                    <TableHead key={header.id} className="text-xs">
                      {header.isPlaceholder ? null : header.column.getCanSort() ? (
                        <button
                          type="button"
                          onClick={header.column.getToggleSortingHandler()}
                          className="inline-flex items-center gap-1 font-semibold hover:text-foreground"
                        >
                          <table.FlexRender header={header} />
                          <ArrowUpDownIcon className="size-3 opacity-60" />
                        </button>
                      ) : (
                        <table.FlexRender header={header} />
                      )}
                    </TableHead>
                  ))}
                </TableRow>
              ))}
            </TableHeader>
            <TableBody>
              <table.Subscribe selector={(s) => ({ sorting: s.sorting })}>
                {() => {
                  const rows = table.getRowModel().rows;
                  if (rows.length === 0) {
                    return (
                      <TableRow>
                        <TableCell
                          colSpan={columns.length}
                          className="py-10 text-center text-xs text-muted-foreground"
                        >
                          No projects match active filters.
                        </TableCell>
                      </TableRow>
                    );
                  }
                  return rows.map((row) => (
                    <TableRow key={row.id} className="hover:bg-muted/40">
                      {row.getAllCells().map((cell) => (
                        <TableCell key={cell.id} className="py-2 align-middle">
                          <table.FlexRender cell={cell} />
                        </TableCell>
                      ))}
                    </TableRow>
                  ));
                }}
              </table.Subscribe>
            </TableBody>
          </Table>
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-5">
          {KANBAN_GROUPS.map((col) => {
            const cards = visibleProjects.filter((p) =>
              col.statuses.includes(p.lifecycleStatus),
            );
            return (
              <div
                key={col.title}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  const pid = e.dataTransfer.getData("text/project-id");
                  if (pid) {
                    quickUpdate(pid, {
                      id: pid,
                      lifecycleStatus: col.targetStatus,
                    });
                  }
                }}
                className="flex flex-col gap-2 rounded-xl border bg-muted/25 p-2.5"
              >
                <div className="flex items-center justify-between px-1">
                  <span className="text-xs font-semibold">{col.title}</span>
                  <span className="rounded-full bg-background px-2 py-0.5 text-[11px] font-medium">
                    {cards.length}
                  </span>
                </div>
                <div className="flex max-h-[68vh] flex-col gap-2 overflow-y-auto">
                  {cards.map((p) => (
                    <div
                      key={p.id}
                      draggable
                      onDragStart={(e) =>
                        e.dataTransfer.setData("text/project-id", p.id)
                      }
                      onClick={() => setSelectedId(p.id)}
                      className="cursor-pointer space-y-2 rounded-lg border bg-card p-2.5 shadow-2xs transition hover:border-primary/50"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-mono text-[11px] text-muted-foreground">
                          {p.projectCode}
                        </span>
                        <PriorityBadge priority={p.priority} />
                      </div>
                      <div className="text-xs font-medium leading-snug">
                        {p.projectName}
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                        <span>{p.leadPicName ?? "Unassigned"}</span>
                        <span className="font-semibold">{p.overallProgress}%</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Contextual 4-Tab Project Slide-Over Drawer (Skill rpa-web-ui-ux §3.2) */}
      <Sheet
        open={!!selectedProject}
        onOpenChange={(open) => {
          if (!open) setSelectedId(null);
        }}
      >
        <SheetContent
          side="right"
          className="w-full overflow-y-auto sm:max-w-2xl"
        >
          {selectedProject && (
            <ProjectDrawerBody
              project={selectedProject}
              pics={pics}
              isPending={isPending}
              onUpdateProject={(patch) =>
                quickUpdate(selectedProject.id, {
                  ...patch,
                  id: selectedProject.id,
                })
              }
              onUpdatePhase={(timelineId, patch) => {
                startTransition(async () => {
                  const res = await updateProjectPhaseAction({
                    timelineId,
                    ...patch,
                  });
                  if (!res.ok) toast.error(res.error ?? "Phase update failed");
                  else toast.success("SDLC phase updated & rolled up");
                });
              }}
              onRequestDelete={() => setDeleteTarget(selectedProject)}
            />
          )}
        </SheetContent>
      </Sheet>

      {/* Project Cascade Delete Confirmation Dialog */}
      <Dialog
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          {deleteTarget && (
            <div className="space-y-3">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
                  <AlertTriangleIcon className="size-4 text-rose-500" />
                  Delete Project — {deleteTarget.projectCode}
                </DialogTitle>
                <DialogDescription className="text-xs">
                  Confirm permanent removal of <strong>{deleteTarget.projectName}</strong> from the Master RPA Repository.
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs">
                <div className="font-semibold text-rose-700 dark:text-rose-300">
                  Cascade Impact Summary (will be deleted together):
                </div>
                <ul className="list-inside list-disc font-mono text-[11px] tabular-nums">
                  <li>SDLC Timeline Phases: {deleteTarget.phases.length}</li>
                  <li>PIC To-Do Tasks: {deleteTarget.tasks.length}</li>
                  <li>Bot Scheduler Jobs (incl. Run Slots): {deleteTarget.robots.length}</li>
                </ul>
                {deleteTarget.isUnregistered && (
                  <p className="text-[11px] text-amber-700 dark:text-amber-300">
                    Note: This entry is an Unregistered fallback stub.
                  </p>
                )}
              </div>

              <DialogFooter className="gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setDeleteTarget(null)}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={isPending}
                  onClick={() => {
                    const target = deleteTarget;
                    startTransition(async () => {
                      const res = await deleteProjectAction({ id: target.id });
                      if (!res.ok) {
                        toast.error(res.error ?? "Failed to delete project");
                        return;
                      }
                      toast.success(
                        `Deleted ${target.projectCode} (${res.data?.deletedCounts.tasks ?? 0} tasks, ${res.data?.deletedCounts.robots ?? 0} bots)`,
                      );
                      if (selectedId === target.id) setSelectedId(null);
                      setDeleteTarget(null);
                    });
                  }}
                >
                  Delete Project &amp; Linked Records
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ProjectDrawerBody({
  project,
  pics,
  isPending,
  onUpdateProject,
  onUpdatePhase,
  onRequestDelete,
}: {
  project: ProjectRowDto;
  pics: PicOptionDto[];
  isPending: boolean;
  onUpdateProject: (patch: Omit<Parameters<typeof updateProjectAction>[0], "id">) => void;
  onUpdatePhase: (
    timelineId: string,
    patch: Omit<Parameters<typeof updateProjectPhaseAction>[0], "timelineId">,
  ) => void;
  onRequestDelete: () => void;
}) {
  return (
    <div className="flex flex-col gap-4 p-4">
      <SheetHeader className="p-0 pr-8">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs font-semibold">
            {project.projectCode}
          </span>
          <LifecycleBadge status={project.lifecycleStatus} />
          <PriorityBadge priority={project.priority} />
          {project.isUnregistered && (
            <Button
              size="xs"
              variant="outline"
              disabled={isPending}
              onClick={() => onUpdateProject({ isUnregistered: false })}
            >
              <CheckCircle2Icon className="size-3 text-emerald-500" />
              Confirm in Master RPA
            </Button>
          )}
          <Button
            size="xs"
            variant="outline"
            disabled={isPending}
            onClick={onRequestDelete}
          >
            <Trash2Icon className="size-3 text-rose-500" />
            Delete Project
          </Button>
        </div>
        <SheetTitle className="mt-1 text-base font-semibold">
          {project.projectName}
        </SheetTitle>
        <SheetDescription className="text-xs">
          Overall Weighted Progress: <strong>{project.overallProgress}%</strong>
          {project.businessUnit ? ` • Unit: ${project.businessUnit}` : ""}
        </SheetDescription>
      </SheetHeader>

      <Tabs defaultValue="overview" className="w-full">
        <TabsList className="grid w-full grid-cols-4">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="tasks">
            PIC Tasks ({project.tasks.length})
          </TabsTrigger>
          <TabsTrigger value="timeline">Timeline</TabsTrigger>
          <TabsTrigger value="robots">
            Robots ({project.robots.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-3 pt-3">
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <label className="mb-1 block font-medium text-muted-foreground">
                Lead PIC (ASP/Dev)
              </label>
              <select
                value={project.leadPicId ?? ""}
                disabled={isPending}
                onChange={(e) =>
                  onUpdateProject({ leadPicId: e.target.value || null })
                }
                className="h-8 w-full rounded-lg border bg-background px-2 text-xs"
              >
                <option value="">Unassigned</option>
                {pics.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.fullName} ({p.team})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-muted-foreground">
                Target Go-Live Date
              </label>
              <Input
                type="date"
                defaultValue={project.targetGoLiveDate ?? ""}
                key={`golive-${project.id}-${project.targetGoLiveDate}`}
                onBlur={(e) =>
                  onUpdateProject({
                    targetGoLiveDate: e.target.value || null,
                  })
                }
                className="h-8 text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 rounded-lg border bg-muted/20 p-3 text-xs">
            <div>
              <span className="text-muted-foreground">PIC IDG:</span>{" "}
              <span className="font-medium">{project.picIdgName ?? "—"}</span>
            </div>
            <div>
              <span className="text-muted-foreground">PMO / PM:</span>{" "}
              <span className="font-medium">
                {project.picPmoName ?? project.picPmName ?? "—"}
              </span>
            </div>
            <div>
              <span className="text-muted-foreground">CR / Ref Code:</span>{" "}
              <span className="font-medium">
                {project.projectRefCode ?? project.crName ?? "—"}
              </span>
            </div>
            <div>
              <span className="text-muted-foreground">Live Package:</span>{" "}
              <span className="font-mono font-medium">
                {project.packageVersion ?? "—"}
              </span>
            </div>
            <div className="col-span-2">
              <span className="text-muted-foreground">Business User:</span>{" "}
              <span className="font-medium">{project.picUserContact ?? "—"}</span>
            </div>
          </div>

          {project.description && (
            <div className="space-y-1 text-xs">
              <div className="font-semibold">Scope &amp; Description</div>
              <p className="whitespace-pre-line rounded-lg border p-2.5 text-muted-foreground">
                {project.description}
              </p>
            </div>
          )}

          {(project.interconnection || project.requiredSoftware) && (
            <div className="grid gap-2 sm:grid-cols-2 text-xs">
              <div className="rounded-lg border p-2.5">
                <div className="font-semibold">Interconnections</div>
                <p className="mt-1 whitespace-pre-line text-muted-foreground">
                  {project.interconnection ?? "—"}
                </p>
              </div>
              <div className="rounded-lg border p-2.5">
                <div className="font-semibold">Required Software</div>
                <p className="mt-1 whitespace-pre-line text-muted-foreground">
                  {project.requiredSoftware ?? "—"}
                </p>
              </div>
            </div>
          )}
        </TabsContent>

        <TabsContent value="tasks" className="space-y-2 pt-3">
          {project.tasks.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted-foreground">
              No PIC tasks linked to this project yet.
            </p>
          ) : (
            project.tasks.map((t) => (
              <div
                key={t.id}
                className="space-y-1.5 rounded-lg border p-2.5 text-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="font-medium">{t.taskTitle}</div>
                  <TaskStatusBadge status={t.status} />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                  <span>
                    PIC: <strong>{t.picName ?? "Unassigned"}</strong> •{" "}
                    {t.startDate ?? "?"} → {t.dueDate ?? "?"}
                  </span>
                  <span className="font-semibold text-foreground">
                    {t.progressPct}%
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {t.isRebaselined && (
                    <span className="rounded bg-blue-500/15 px-1.5 py-0.5 text-[10px] font-medium text-blue-700 dark:text-blue-300">
                      Re-baselined
                    </span>
                  )}
                  {t.scheduleWarning && (
                    <span className="inline-flex items-center gap-1 rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700 dark:text-rose-300">
                      <AlertTriangleIcon className="size-2.5" /> Exceeds Phase End Date
                    </span>
                  )}
                </div>
              </div>
            ))
          )}
        </TabsContent>

        <TabsContent value="timeline" className="space-y-2.5 pt-3">
          <p className="text-[11px] text-muted-foreground">
            Adjusting a phase end date earlier than an active task flags{" "}
            <code>scheduleWarning</code> without deleting task records. Toggle{" "}
            <em>Applicable</em> off on TMP to auto-normalize remaining weights.
          </p>
          {project.phases.map((ph) => (
            <div
              key={ph.id}
              className="space-y-2 rounded-lg border p-2.5 text-xs"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 font-semibold">
                  <span>{PHASE_LABELS[ph.phase]}</span>
                  <span className="text-[11px] font-normal text-muted-foreground">
                    ({ph.progressPct}%)
                  </span>
                </div>
                <label className="flex items-center gap-1.5 text-[11px]">
                  <input
                    type="checkbox"
                    checked={ph.isApplicable}
                    disabled={isPending}
                    onChange={(e) =>
                      onUpdatePhase(ph.id, { isApplicable: e.target.checked })
                    }
                  />
                  Applicable
                </label>
              </div>
              {ph.isApplicable && (
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="text-[10px] text-muted-foreground">
                      Start
                    </label>
                    <Input
                      type="date"
                      defaultValue={ph.startDate ?? ""}
                      key={`ps-${ph.id}-${ph.startDate}`}
                      onBlur={(e) => {
                        if ((e.target.value || null) !== ph.startDate) {
                          onUpdatePhase(ph.id, {
                            startDate: e.target.value || null,
                          });
                        }
                      }}
                      className="h-7 text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-muted-foreground">
                      End
                    </label>
                    <Input
                      type="date"
                      defaultValue={ph.endDate ?? ""}
                      key={`pe-${ph.id}-${ph.endDate}`}
                      onBlur={(e) => {
                        if ((e.target.value || null) !== ph.endDate) {
                          onUpdatePhase(ph.id, {
                            endDate: e.target.value || null,
                          });
                        }
                      }}
                      className="h-7 text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-muted-foreground">
                      Phase Status
                    </label>
                    <select
                      value={ph.phaseStatus}
                      disabled={isPending}
                      onChange={(e) =>
                        onUpdatePhase(ph.id, {
                          phaseStatus: e.target.value as PhaseStatus,
                        })
                      }
                      className="h-7 w-full rounded-md border bg-background px-1.5 text-xs"
                    >
                      <option value="NONE">None</option>
                      <option value="ON_PROGRESS">On Progress</option>
                      <option value="DONE">Done</option>
                      <option value="ON_HOLD">On Hold</option>
                    </select>
                  </div>
                </div>
              )}
            </div>
          ))}
        </TabsContent>

        <TabsContent value="robots" className="space-y-2.5 pt-3">
          {project.robots.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted-foreground">
              No bot schedulers mapped to this project yet.
            </p>
          ) : (
            project.robots.map((r) => (
              <div
                key={r.id}
                className="space-y-1.5 rounded-lg border p-2.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold">{r.robotName}</span>
                  <BotStatusBadge status={r.operationalStatus} />
                </div>
                <div className="text-[11px] text-muted-foreground">
                  Server:{" "}
                  <strong className="text-foreground">
                    {r.serverHostname ?? "Unassigned"}
                  </strong>{" "}
                  ({r.serverIp ?? "—"}) • Duration: {r.durationMinutes} min
                </div>
                <div className="text-[11px] text-muted-foreground">
                  Schedule: {r.scheduleText ?? r.scheduleFrequency}
                </div>
                {r.runSlots.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {r.runSlots.map((m) => (
                      <span
                        key={m}
                        className="rounded bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-emerald-700 dark:text-emerald-300"
                      >
                        {formatMinuteWib(m)} WIB
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
