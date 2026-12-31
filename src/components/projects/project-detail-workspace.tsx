"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import {
  BotStatus,
  LifecycleStatus,
  PhaseStatus,
  PhaseType,
  Priority,
  TaskOrigin,
  TaskStatus,
} from "@prisma/client";
import {
  AlertTriangleIcon,
  ArrowLeftIcon,
  CalendarRangeIcon,
  CheckCircle2Icon,
  CheckSquareIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ChevronsDownUpIcon,
  ChevronsUpDownIcon,
  ExternalLinkIcon,
  FolderIcon,
  HistoryIcon,
  InfoIcon,
  NetworkIcon,
  PencilIcon,
  PlusIcon,
  SaveIcon,
  SparklesIcon,
  Trash2Icon,
  TrendingUpIcon,
  UserCheckIcon,
} from "lucide-react";
import { toast } from "sonner";
import {
  BotStatusBadge,
  LifecycleBadge,
  PriorityBadge,
  TaskStatusBadge,
} from "@/components/status-badge";
import {
  TimelineBarDto,
  TimelinePicLaneDto,
  TimelineWorkspace,
} from "@/components/timeline/timeline-workspace";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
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
import type { SessionUser } from "@/lib/auth";
import { formatMinuteWib } from "@/lib/format";
import {
  canCreateOrDeleteProject,
  canEditProject,
  canReassignProjectPic,
} from "@/lib/rbac";
import {
  CORE_ASP_PICS,
  IDG_LABEL,
  isDevelopedByIdg,
  LIFECYCLE_META,
  PHASE_LABELS,
  PRIORITY_META,
  TASK_STATUS_META,
} from "@/lib/tokens";
import {
  createProjectInterconnectionAction,
  createProjectReferenceAction,
  deleteProjectAction,
  deleteProjectInterconnectionAction,
  deleteProjectReferenceAction,
  updateProjectAction,
  updateProjectInterconnectionAction,
  updateProjectPhaseAction,
  updateProjectReferenceAction,
} from "@/server/actions/project-actions";
import {
  createTaskAction,
  deleteTaskAction,
  updateTaskAction,
} from "@/server/actions/task-actions";
import { computePicDailyWorkload } from "@/server/domain/sync-reconciler/workload";

export interface ProjectDetailDto {
  id: string;
  projectCode: string;
  projectName: string;
  businessUnit: string | null;
  lifecycleStatus: LifecycleStatus;
  priority: Priority;
  leadPicId: string | null;
  leadPicName: string | null;
  productOwnerUnit: string | null;
  picUserName: string | null;
  picUserContact: string | null;
  picIdgName: string | null;
  picPmoName: string | null;
  picPmName: string | null;
  crName: string | null;
  crDate: string | null;
  projectRefCode: string | null;
  projectRefRaw: string | null;
  interconnection: string | null;
  requiredSoftware: string | null;
  description: string | null;
  progressNote: string | null;
  costEfficiencyBefore: string | null;
  costEfficiencyAfter: string | null;
  productivityBefore: string | null;
  productivityAfter: string | null;
  processBefore: string | null;
  processAfter: string | null;
  qualityRiskBefore: string | null;
  qualityRiskAfter: string | null;
  packageVersion: string | null;
  startDate: string | null;
  endDate: string | null;
  targetGoLiveDate: string | null;
  goLiveDate: string | null;
  overallProgress: number;
  recommendedStatus: LifecycleStatus | null;
  isUnregistered: boolean;
  references: Array<{
    id: string;
    folderName: string;
    folderUrl: string;
    sortOrder: number;
  }>;
  interconnections: Array<{
    id: string;
    connectionName: string;
    ipAddress: string | null;
    sortOrder: number;
  }>;
  phases: Array<{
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
  }>;
  tasks: Array<{
    id: string;
    taskTitle: string;
    picId: string | null;
    picName: string | null;
    baselinePicName: string | null;
    priority: Priority;
    stage: LifecycleStatus | null;
    status: TaskStatus;
    startDate: string | null;
    dueDate: string | null;
    baselineStart: string | null;
    baselineEnd: string | null;
    isRebaselined: boolean;
    progressPct: number;
    blockerNotes: string | null;
    lastActivity: string | null;
    scheduleWarning: boolean;
    origin: TaskOrigin;
    timelineId: string | null;
    phaseName: PhaseType | null;
    phaseEndDate: string | null;
  }>;
  robots: Array<{
    id: string;
    robotName: string;
    operationalStatus: BotStatus;
    scheduleFrequency: string;
    scheduleText: string | null;
    durationMinutes: number;
    serverHostname: string | null;
    serverIp: string | null;
    licenseCode: string | null;
    runSlots: number[];
  }>;
}

function AutoGrowTaskTextarea({
  initialValue,
  disabled,
  ariaLabel,
  onCommit,
}: {
  initialValue: string;
  disabled: boolean;
  ariaLabel: string;
  onCommit: (nextValue: string) => void;
}) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  const [draft, setDraft] = useState(initialValue);

  const resize = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, []);

  useEffect(() => {
    resize();
  }, [draft, resize]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      resize();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [resize]);

  return (
    <textarea
      ref={ref}
      rows={1}
      value={draft}
      disabled={disabled}
      aria-label={ariaLabel}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          e.currentTarget.blur();
        } else if (e.key === "Escape") {
          e.preventDefault();
          setDraft(initialValue);
          e.currentTarget.blur();
        }
      }}
      onBlur={() => {
        if (disabled) return;
        const trimmed = draft.trim();
        if (trimmed.length < 2) {
          setDraft(initialValue);
          return;
        }
        if (trimmed !== initialValue) {
          onCommit(trimmed);
        } else if (draft !== initialValue) {
          setDraft(initialValue);
        }
      }}
      className="block w-full min-w-0 resize-none overflow-hidden rounded border border-transparent bg-transparent px-1.5 py-1.5 text-xs leading-snug font-medium whitespace-pre-wrap break-words [overflow-wrap:anywhere] outline-none hover:border-border focus:border-ring focus:bg-background disabled:cursor-default disabled:hover:border-transparent"
    />
  );
}

export function ProjectDetailWorkspace({
  project,
  pics,
  todayIso,
  currentUser = null,
}: {
  project: ProjectDetailDto;
  pics: Array<{ id: string; fullName: string; team: string; role: string }>;
  todayIso: string;
  currentUser?: SessionUser | null;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [deleteOpen, setDeleteOpen] = useState(false);

  const canEdit = canEditProject(currentUser, project.leadPicId);
  const canDelete = canCreateOrDeleteProject(currentUser);
  const canChangePic = canReassignProjectPic(currentUser);

  // Overview full editable form state (syncs on save)
  const ovNameInputRef = useRef<HTMLInputElement | null>(null);
  const [expandedOverviewSections, setExpandedOverviewSections] = useState<
    Set<"initiation" | "pic" | "requirement" | "schedule" | "impact">
  >(() => new Set());
  const overviewSectionKeys = [
    "initiation",
    "pic",
    "requirement",
    "schedule",
    "impact",
  ] as const;
  const allOverviewExpanded = overviewSectionKeys.every((k) =>
    expandedOverviewSections.has(k),
  );
  const allOverviewCollapsed = expandedOverviewSections.size === 0;
  const toggleOverviewSection = (
    key: "initiation" | "pic" | "requirement" | "schedule" | "impact",
  ) => {
    setExpandedOverviewSections((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const [ovName, setOvName] = useState(project.projectName);
  const [ovUnit, setOvUnit] = useState(project.businessUnit ?? "");
  const [ovPoUnit, setOvPoUnit] = useState(project.productOwnerUnit ?? "");
  const [ovStatus, setOvStatus] = useState<LifecycleStatus>(project.lifecycleStatus);
  const [ovPriority, setOvPriority] = useState<Priority>(project.priority);
  const [ovLeadPicId, setOvLeadPicId] = useState(project.leadPicId ?? "");
  const [ovPicIdg, setOvPicIdg] = useState(project.picIdgName ?? "");
  const [ovPicPmo, setOvPicPmo] = useState(project.picPmoName ?? "");
  const [ovPicPm, setOvPicPm] = useState(project.picPmName ?? "");
  const [ovPicUserName, setOvPicUserName] = useState(project.picUserName ?? "");
  const [ovPicUserContact, setOvPicUserContact] = useState(project.picUserContact ?? "");
  const [ovCrName, setOvCrName] = useState(project.crName ?? "");
  const [ovCrDate, setOvCrDate] = useState(project.crDate ?? "");
  const [ovRefCode, setOvRefCode] = useState(project.projectRefCode ?? "");
  const [ovRefRaw, setOvRefRaw] = useState(project.projectRefRaw ?? "");
  const [ovStartDate, setOvStartDate] = useState(project.startDate ?? "");
  const [ovEndDate, setOvEndDate] = useState(project.endDate ?? "");
  const [ovTargetGoLive, setOvTargetGoLive] = useState(project.targetGoLiveDate ?? "");
  const [ovGoLiveDate, setOvGoLiveDate] = useState(project.goLiveDate ?? "");
  const [ovPkgVersion, setOvPkgVersion] = useState(project.packageVersion ?? "");
  const [ovSoftware, setOvSoftware] = useState(project.requiredSoftware ?? "");
  const [ovDesc, setOvDesc] = useState(project.description ?? "");
  const [ovProgressNote, setOvProgressNote] = useState(project.progressNote ?? "");
  const [ovCostBefore, setOvCostBefore] = useState(project.costEfficiencyBefore ?? "");
  const [ovCostAfter, setOvCostAfter] = useState(project.costEfficiencyAfter ?? "");
  const [ovProdBefore, setOvProdBefore] = useState(project.productivityBefore ?? "");
  const [ovProdAfter, setOvProdAfter] = useState(project.productivityAfter ?? "");
  const [ovProcBefore, setOvProcBefore] = useState(project.processBefore ?? "");
  const [ovProcAfter, setOvProcAfter] = useState(project.processAfter ?? "");
  const [ovQualBefore, setOvQualBefore] = useState(project.qualityRiskBefore ?? "");
  const [ovQualAfter, setOvQualAfter] = useState(project.qualityRiskAfter ?? "");

  // Baseline snapshot of persisted Overview values (used for dirty-diff Save Overview & anti-rollback)
  const [ovBaseline, setOvBaseline] = useState(() => ({
    projectName: project.projectName,
    businessUnit: project.businessUnit ?? "",
    productOwnerUnit: project.productOwnerUnit ?? "",
    lifecycleStatus: project.lifecycleStatus,
    priority: project.priority,
    leadPicId: project.leadPicId ?? "",
    picIdgName: project.picIdgName ?? "",
    picPmoName: project.picPmoName ?? "",
    picPmName: project.picPmName ?? "",
    picUserName: project.picUserName ?? "",
    picUserContact: project.picUserContact ?? "",
    crName: project.crName ?? "",
    crDate: project.crDate ?? "",
    projectRefCode: project.projectRefCode ?? "",
    projectRefRaw: project.projectRefRaw ?? "",
    startDate: project.startDate ?? "",
    endDate: project.endDate ?? "",
    targetGoLiveDate: project.targetGoLiveDate ?? "",
    goLiveDate: project.goLiveDate ?? "",
    packageVersion: project.packageVersion ?? "",
    requiredSoftware: project.requiredSoftware ?? "",
    description: project.description ?? "",
    progressNote: project.progressNote ?? "",
    costEfficiencyBefore: project.costEfficiencyBefore ?? "",
    costEfficiencyAfter: project.costEfficiencyAfter ?? "",
    productivityBefore: project.productivityBefore ?? "",
    productivityAfter: project.productivityAfter ?? "",
    processBefore: project.processBefore ?? "",
    processAfter: project.processAfter ?? "",
    qualityRiskBefore: project.qualityRiskBefore ?? "",
    qualityRiskAfter: project.qualityRiskAfter ?? "",
  }));

  // Track in-flight header quick-edit requests so Save Overview waits until header auto-save finishes
  const [headerSavingCount, setHeaderSavingCount] = useState(0);
  const isHeaderSaving = headerSavingCount > 0;
  const headerTargetInputRef = useRef<HTMLInputElement | null>(null);

  // Multi-reference form state
  const [newFolderName, setNewFolderName] = useState("");
  const [newFolderUrl, setNewFolderUrl] = useState("");
  const [editingRefId, setEditingRefId] = useState<string | null>(null);
  const [editFolderName, setEditFolderName] = useState("");
  const [editFolderUrl, setEditFolderUrl] = useState("");

  // Multi-interconnection form state
  const [newConnName, setNewConnName] = useState("");
  const [newConnIp, setNewConnIp] = useState("");
  const [editingConnId, setEditingConnId] = useState<string | null>(null);
  const [editConnName, setEditConnName] = useState("");
  const [editConnIp, setEditConnIp] = useState("");

  // Quick Add Task state (inherits single Project PIC automatically, no slider)
  const [taskTitle, setTaskTitle] = useState("");
  const [taskStage, setTaskStage] = useState<LifecycleStatus>("DEVELOPMENT");
  const [taskDateError, setTaskDateError] = useState<string | null>(null);
  const [taskDateNotice, setTaskDateNotice] = useState<string | null>(null);
  const [taskStatus, setTaskStatus] = useState<TaskStatus>("TODO");
  const [taskStart, setTaskStart] = useState(todayIso);
  const [taskDue, setTaskDue] = useState(() => {
    const d = new Date(`${todayIso}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 7);
    return d.toISOString().slice(0, 10);
  });

  const sortedPics = useMemo(() => {
    const coreSet = new Set<string>(CORE_ASP_PICS);
    return [...pics].sort((a, b) => {
      const ac = coreSet.has(a.fullName) ? 0 : 1;
      const bc = coreSet.has(b.fullName) ? 0 : 1;
      if (ac !== bc) return ac - bc;
      return a.fullName.localeCompare(b.fullName);
    });
  }, [pics]);

  // Build project-scoped PIC Timeline lane from tasks (auto-synced two-way)
  const timelineData = useMemo(() => {
    const validStarts = project.tasks
      .map((t) => t.startDate)
      .filter((d): d is string => !!d);
    const validEnds = project.tasks
      .map((t) => t.dueDate ?? t.startDate)
      .filter((d): d is string => !!d);

    const rangeStart =
      validStarts.length > 0
        ? validStarts.reduce((a, b) => (a < b ? a : b))
        : todayIso;
    const rangeEndCandidate =
      validEnds.length > 0
        ? validEnds.reduce((a, b) => (a > b ? a : b))
        : todayIso;
    const minEndObj = new Date(`${rangeStart}T00:00:00Z`);
    minEndObj.setUTCDate(minEndObj.getUTCDate() + 21);
    const minEndIso = minEndObj.toISOString().slice(0, 10);
    const rangeEnd = rangeEndCandidate > minEndIso ? rangeEndCandidate : minEndIso;

    const picKey = project.leadPicId ?? "unassigned";
    const picDisplayName = project.leadPicName ?? "Unassigned Project PIC";
    const wlInput = project.tasks.map((t) => ({
      id: t.id,
      picId: picKey,
      startDate: t.startDate ? new Date(`${t.startDate}T00:00:00Z`) : null,
      dueDate: t.dueDate ? new Date(`${t.dueDate}T00:00:00Z`) : null,
      priority: t.priority,
      status: t.status,
    }));
    const daily = computePicDailyWorkload(
      wlInput,
      picKey,
      new Date(`${rangeStart}T00:00:00Z`),
      new Date(`${rangeEnd}T00:00:00Z`),
    );
    const overloadDays = daily.filter((d) => d.level === "Overload").length;
    const highLoadDays = daily.filter((d) => d.level === "High Load").length;
    const peakLoad = daily.reduce((m, d) => Math.max(m, d.activeCount), 0);

    const bars: TimelineBarDto[] = project.tasks.map((t) => {
      let barHealth: TimelineBarDto["barHealth"] = "On Track";
      if (t.status === "DONE") barHealth = "Completed";
      else if (t.dueDate && t.dueDate < todayIso) barHealth = "Overdue";
      else if (t.dueDate) {
        const diff =
          (new Date(`${t.dueDate}T00:00:00Z`).getTime() -
            new Date(`${todayIso}T00:00:00Z`).getTime()) /
          86_400_000;
        if (diff <= 7) barHealth = "Approaching";
      }
      return {
        id: t.id,
        taskTitle: t.taskTitle,
        projectId: project.id,
        projectCode: project.projectCode,
        projectName: project.projectName,
        priority: t.priority,
        status: t.status,
        progressPct: t.progressPct,
        startDate: t.startDate,
        dueDate: t.dueDate,
        baselineStart: t.baselineStart,
        baselineEnd: t.baselineEnd,
        baselinePicName: t.baselinePicName,
        timelineId: t.timelineId,
        phaseName: t.phaseName,
        phaseEndDate: t.phaseEndDate,
        isRebaselined: t.isRebaselined,
        scheduleWarning: t.scheduleWarning,
        origin: t.origin,
        barHealth,
      };
    });

    const lanes: TimelinePicLaneDto[] =
      bars.length === 0
        ? []
        : [
          {
            picId: picKey,
            fullName: picDisplayName,
            team: "Project PIC",
            peakLoad,
            overloadDays,
            highLoadDays,
            worstLevel:
              overloadDays > 0
                ? "Overload"
                : highLoadDays > 0
                  ? "High Load"
                  : "Normal",
            dailyLoads: daily,
            tasks: bars,
          },
        ];

    return { rangeStart, rangeEnd, lanes };
  }, [project, todayIso]);

  const patchProject = (
    patch: Omit<Parameters<typeof updateProjectAction>[0], "id">,
    onErrorRevert?: () => void,
  ) => {
    setHeaderSavingCount((c) => c + 1);
    startTransition(async () => {
      try {
        const res = await updateProjectAction({ id: project.id, ...patch });
        if (!res.ok) {
          onErrorRevert?.();
          toast.error(res.error ?? "Project update failed");
          return;
        }

        // Sync only the patched duplicate fields into Overview form & baseline (preserve unsaved edits in other fields)
        setOvBaseline((prev) => ({
          ...prev,
          ...(patch.lifecycleStatus !== undefined
            ? { lifecycleStatus: patch.lifecycleStatus }
            : {}),
          ...(patch.priority !== undefined
            ? { priority: patch.priority }
            : {}),
          ...(patch.leadPicId !== undefined
            ? { leadPicId: patch.leadPicId ?? "" }
            : {}),
          ...(patch.targetGoLiveDate !== undefined
            ? { targetGoLiveDate: patch.targetGoLiveDate ?? "" }
            : {}),
        }));
        if (patch.lifecycleStatus !== undefined) {
          setOvStatus(patch.lifecycleStatus);
        }
        if (patch.priority !== undefined) {
          setOvPriority(patch.priority);
        }
        if (patch.leadPicId !== undefined) {
          setOvLeadPicId(patch.leadPicId ?? "");
        }
        if (patch.targetGoLiveDate !== undefined) {
          setOvTargetGoLive(patch.targetGoLiveDate ?? "");
        }

        router.refresh();
        toast.success("Project updated & synced");
      } finally {
        setHeaderSavingCount((c) => Math.max(0, c - 1));
      }
    });
  };

  const handleTaskStartChange = (nextStart: string) => {
    setTaskStart(nextStart);
    if (nextStart && taskDue && nextStart > taskDue) {
      setTaskDue(nextStart);
      setTaskDateError(null);
      setTaskDateNotice("Target Date disesuaikan ke Start Date.");
      return;
    }
    setTaskDateNotice(null);
    if (nextStart && taskDue && taskDue < nextStart) {
      setTaskDateError("Target Date tidak boleh sebelum Start Date.");
    } else {
      setTaskDateError(null);
    }
  };

  const handleTaskDueChange = (nextDue: string) => {
    setTaskDue(nextDue);
    setTaskDateNotice(null);
    if (taskStart && nextDue && nextDue < taskStart) {
      setTaskDateError("Target Date tidak boleh sebelum Start Date.");
    } else {
      setTaskDateError(null);
    }
  };

  const handleCreateTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    const effectiveStart = taskStart || todayIso;
    const effectiveDue = taskDue || effectiveStart;
    if (effectiveStart && effectiveDue && effectiveDue < effectiveStart) {
      const msg = "Target Date tidak boleh sebelum Start Date.";
      setTaskDateError(msg);
      toast.error(msg);
      return;
    }
    setTaskDateError(null);
    setTaskDateNotice(null);
    startTransition(async () => {
      const res = await createTaskAction({
        projectId: project.id,
        picId: project.leadPicId,
        taskTitle: taskTitle.trim(),
        priority: project.priority,
        stage: taskStage,
        status: taskStatus,
        startDate: effectiveStart,
        dueDate: effectiveDue,
      });
      if (!res.ok) {
        toast.error(res.error ?? "Failed to add task");
        return;
      }
      setTaskTitle("");
      toast.success("Task created & synced to PIC Timeline");
    });
  };

  return (
    <div className="-mt-1 space-y-2.5 md:-mt-3">
      <Tabs defaultValue="workspace" className="w-full gap-2.5">
        {/* Project Header Card (scrolls naturally with main content) */}
        <div className="space-y-2 rounded-xl border bg-card px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Link
              href="/projects"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-primary"
            >
              <ArrowLeftIcon className="size-3.5" />
              Back to Manage Usecase
            </Link>

            <div className="flex flex-wrap items-center gap-2">
              {!canEdit && (
                <span className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-800 dark:text-amber-300">
                  Read-Only — PIC: {project.leadPicName ?? "Unassigned"}
                </span>
              )}
              {canEdit && project.isUnregistered && (
                <Button
                  size="xs"
                  variant="outline"
                  disabled={isPending}
                  onClick={() => patchProject({ isUnregistered: false })}
                >
                  <CheckCircle2Icon className="size-3 text-teal-600" />
                  Confirm in Master RPA
                </Button>
              )}
              {canEdit && project.recommendedStatus === "LIVE" && (
                <Button
                  size="xs"
                  variant="outline"
                  disabled={isPending}
                  onClick={() => patchProject({ lifecycleStatus: "LIVE" })}
                >
                  <SparklesIcon className="size-3 text-teal-600" />
                  Promote to Live
                </Button>
              )}
              {canDelete && (
                <Button
                  size="xs"
                  variant="outline"
                  disabled={isPending}
                  onClick={() => setDeleteOpen(true)}
                >
                  <Trash2Icon className="size-3 text-rose-500" />
                  Delete Project
                </Button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="rounded bg-muted px-2 py-0.5 font-mono text-xs font-semibold">
                  {project.projectCode}
                </span>
                <LifecycleBadge status={project.lifecycleStatus} />
                <PriorityBadge priority={project.priority} />
                {project.businessUnit && (
                  <span className="rounded bg-muted/70 px-2 py-0.5 text-[11px] font-medium">
                    {project.businessUnit}
                  </span>
                )}
                {isDevelopedByIdg(project.picIdgName) && (
                  <span className="inline-flex items-center rounded-md border border-slate-300/80 bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300">
                    {IDG_LABEL}
                  </span>
                )}
              </div>
              <h1 className="text-xl leading-tight font-bold tracking-tight md:text-2xl">
                {project.projectName}
              </h1>
              <p className="text-xs leading-snug text-muted-foreground">
                Rule: <strong>1 Project — 1 PIC — Many Tasks</strong> • Overall Weighted Progress:{" "}
                <span className="font-mono font-semibold tabular-nums text-foreground">
                  {project.overallProgress}%
                </span>
              </p>
            </div>

            {/* Primary Controls: Single Project PIC, Status, Priority, Target Go-Live */}
            <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
              <div className="flex flex-col gap-1">
                <label className="block font-medium text-muted-foreground">
                  Project PIC (Single Owner)
                </label>
                <select
                  aria-label="Project PIC"
                  value={project.leadPicId ?? ""}
                  disabled={!canChangePic || isPending}
                  onChange={(e) =>
                    patchProject({ leadPicId: e.target.value || null })
                  }
                  className="h-8 w-full rounded-lg border bg-background px-2 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <option value="">Unassigned</option>
                  {sortedPics.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.fullName} ({p.team})
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <label className="block font-medium text-muted-foreground">
                  Lifecycle Status
                </label>
                <select
                  aria-label="Lifecycle Status"
                  value={project.lifecycleStatus}
                  disabled={!canEdit || isPending}
                  onChange={(e) =>
                    patchProject({
                      lifecycleStatus: e.target.value as LifecycleStatus,
                    })
                  }
                  className="h-8 w-full rounded-lg border bg-background px-2 text-xs disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {(Object.keys(LIFECYCLE_META) as LifecycleStatus[]).map((st) => (
                    <option key={st} value={st}>
                      {LIFECYCLE_META[st].label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <label className="block font-medium text-muted-foreground">
                  Priority
                </label>
                <select
                  aria-label="Priority"
                  value={project.priority}
                  disabled={!canEdit || isPending}
                  onChange={(e) =>
                    patchProject({ priority: e.target.value as Priority })
                  }
                  className="h-8 w-full rounded-lg border bg-background px-2 text-xs disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {(Object.keys(PRIORITY_META) as Priority[]).map((pr) => (
                    <option key={pr} value={pr}>
                      {PRIORITY_META[pr].label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <label className="block font-medium text-muted-foreground">
                  Target Go-Live
                </label>
                <Input
                  ref={headerTargetInputRef}
                  type="date"
                  defaultValue={project.targetGoLiveDate ?? ""}
                  key={`golive-${project.id}-${project.targetGoLiveDate}`}
                  disabled={!canEdit || isPending}
                  onBlur={(e) => {
                    if (!canEdit) return;
                    const next = e.target.value || null;
                    if (next !== project.targetGoLiveDate) {
                      patchProject({ targetGoLiveDate: next }, () => {
                        if (headerTargetInputRef.current) {
                          headerTargetInputRef.current.value =
                            project.targetGoLiveDate ?? "";
                        }
                      });
                    }
                  }}
                  className="h-8 font-mono text-xs"
                />
              </div>
            </div>
          </div>
        </div>

        <TabsList>
          <TabsTrigger value="workspace">
            <CheckSquareIcon className="size-3.5" />
            PIC Workspace ({project.tasks.length})
          </TabsTrigger>
          <TabsTrigger value="timeline">
            <CalendarRangeIcon className="size-3.5" />
            PIC Timeline
          </TabsTrigger>
          <TabsTrigger value="overview">
            <InfoIcon className="size-3.5" />
            Overview &amp; Bots ({project.robots.length})
          </TabsTrigger>
        </TabsList>

        {/* TAB 1: PIC WORKSPACE (1 Project - 1 PIC - Many Tasks, NO Slider) */}
        <TabsContent value="workspace" className="space-y-3 pt-0">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-teal-500/30 bg-teal-500/5 px-3 py-2 text-xs">
            <div className="flex items-center gap-2">
              <UserCheckIcon className="size-4 text-teal-600 dark:text-teal-400" />
              <span>
                Assigned Project PIC:{" "}
                <strong>{project.leadPicName ?? "Unassigned"}</strong> — every task added here automatically inherits this PIC and updates the <strong>PIC Timeline</strong> tab.
              </span>
            </div>
          </div>

          {canEdit && (
            <form
              onSubmit={handleCreateTask}
              className="space-y-2.5 rounded-xl border bg-card px-4 py-3"
            >
              {/* Row 1: Full-width Task Activity */}
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Activity
                </label>
                <Input
                  required
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  placeholder="New task activity for project PIC..."
                  className="h-9 w-full rounded-lg text-sm"
                />
              </div>

              {/* Row 2: Balanced Phase, Status, Start Date, Target Date & + Add */}
              <div className="flex flex-wrap items-end gap-3 lg:flex-nowrap">
                <div className="min-w-[160px] flex-1">
                  <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Phase
                  </label>
                  <select
                    aria-label="Task Stage"
                    value={taskStage}
                    onChange={(e) =>
                      setTaskStage(e.target.value as LifecycleStatus)
                    }
                    className="h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus:border-ring"
                  >
                    <option value="DEVELOPMENT">Development</option>
                    <option value="SIT_UAT">SIT &amp; UAT</option>
                  </select>
                </div>

                <div className="min-w-[140px] flex-1">
                  <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Status
                  </label>
                  <select
                    aria-label="Task Status"
                    value={taskStatus}
                    onChange={(e) =>
                      setTaskStatus(e.target.value as TaskStatus)
                    }
                    className="h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus:border-ring"
                  >
                    {(Object.keys(TASK_STATUS_META) as TaskStatus[]).map(
                      (st) => (
                        <option key={st} value={st}>
                          {TASK_STATUS_META[st].label}
                        </option>
                      ),
                    )}
                  </select>
                </div>

                <div className="w-full shrink-0 sm:w-[172px]">
                  <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Start Date
                  </label>
                  <Input
                    type="date"
                    value={taskStart}
                    onChange={(e) => handleTaskStartChange(e.target.value)}
                    aria-label="Start Date"
                    className="h-9 w-full rounded-lg pr-2.5 pl-3 font-mono text-sm tabular-nums dark:[color-scheme:dark]"
                  />
                </div>

                <span
                  aria-hidden="true"
                  className="hidden shrink-0 pb-2 text-sm text-muted-foreground sm:inline-block"
                >
                  →
                </span>

                <div className="w-full shrink-0 sm:w-[172px]">
                  <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Target Date
                  </label>
                  <Input
                    type="date"
                    value={taskDue}
                    min={taskStart || undefined}
                    onChange={(e) => handleTaskDueChange(e.target.value)}
                    aria-label="Target Date"
                    aria-invalid={Boolean(taskDateError)}
                    className={`h-9 w-full rounded-lg pr-2.5 pl-3 font-mono text-sm tabular-nums dark:[color-scheme:dark] ${
                      taskDateError
                        ? "border-rose-500 focus-visible:border-rose-500 focus-visible:ring-rose-500/20"
                        : ""
                    }`}
                  />
                </div>

                <Button
                  type="submit"
                  size="sm"
                  disabled={isPending}
                  className="h-9 shrink-0 rounded-lg px-5"
                >
                  <PlusIcon className="size-3.5" />
                  Add
                </Button>
              </div>

              {taskDateError ? (
                <p className="text-xs font-medium text-rose-600 dark:text-rose-400">
                  {taskDateError}
                </p>
              ) : taskDateNotice ? (
                <p className="text-xs text-muted-foreground">
                  {taskDateNotice}
                </p>
              ) : null}
            </form>
          )}

          <div className="overflow-hidden rounded-xl border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="min-w-[260px] text-xs">
                    Task Activity
                  </TableHead>
                  <TableHead className="text-xs">Project PIC</TableHead>
                  <TableHead className="text-xs">Priority</TableHead>
                  <TableHead className="text-xs">Start → Target</TableHead>
                  <TableHead className="text-xs">Status</TableHead>
                  <TableHead className="w-10 text-xs" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {project.tasks.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={6}
                      className="py-8 text-center text-xs text-muted-foreground"
                    >
                      No tasks yet. Add a task above to automatically generate a bar on the PIC Timeline.
                    </TableCell>
                  </TableRow>
                ) : (
                  project.tasks.map((t) => (
                    <TableRow key={t.id} className="hover:bg-muted/30">
                      <TableCell className="min-w-[260px] max-w-md py-2 align-top whitespace-normal">
                        <AutoGrowTaskTextarea
                          key={`title-${t.id}-${t.taskTitle}`}
                          initialValue={t.taskTitle}
                          disabled={!canEdit || isPending}
                          ariaLabel={`Task activity ${t.taskTitle}`}
                          onCommit={(v) => {
                            startTransition(async () => {
                              const res = await updateTaskAction({
                                id: t.id,
                                taskTitle: v,
                              });
                              if (!res.ok) {
                                toast.error(res.error ?? "Failed to update task");
                                return;
                              }
                              toast.success("Task updated & synced");
                            });
                          }}
                        />
                        {(t.isRebaselined || t.scheduleWarning) && (
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 px-1.5 text-[11px] text-muted-foreground">
                            {t.isRebaselined && (
                              <span className="inline-flex items-center gap-0.5 rounded bg-blue-500/15 px-1.5 text-[10px] font-medium text-blue-700 dark:text-blue-300">
                                <HistoryIcon className="size-2.5" /> Re-baselined
                              </span>
                            )}
                            {t.scheduleWarning && (
                              <span className="inline-flex items-center gap-0.5 rounded bg-rose-500/15 px-1.5 text-[10px] font-semibold text-rose-700 dark:text-rose-300">
                                <AlertTriangleIcon className="size-2.5" /> Phase Overrun
                              </span>
                            )}
                          </div>
                        )}
                      </TableCell>

                      <TableCell className="py-2.5 align-top text-xs font-medium">
                        {project.leadPicName ?? t.picName ?? "Unassigned"}
                      </TableCell>

                      <TableCell className="py-2 align-top">
                        <select
                          aria-label={`Priority for ${t.taskTitle}`}
                          value={t.priority}
                          disabled={!canEdit || isPending}
                          onChange={(e) => {
                            const next = e.target.value as Priority;
                            startTransition(async () => {
                              await updateTaskAction({ id: t.id, priority: next });
                              toast.success("Priority updated");
                            });
                          }}
                          className="h-7 rounded border bg-background px-1.5 text-xs disabled:opacity-60"
                        >
                          {(Object.keys(PRIORITY_META) as Priority[]).map((pr) => (
                            <option key={pr} value={pr}>
                              {PRIORITY_META[pr].label}
                            </option>
                          ))}
                        </select>
                      </TableCell>

                      <TableCell className="py-2 align-top">
                        <div className="flex items-center gap-1">
                          <input
                            type="date"
                            defaultValue={t.startDate ?? ""}
                            key={`s-${t.id}-${t.startDate}`}
                            disabled={!canEdit || isPending}
                            onBlur={(e) => {
                              if (!canEdit) return;
                              const inputEl = e.currentTarget;
                              const next = inputEl.value || null;
                              if (next !== t.startDate) {
                                const autoAdjustDue =
                                  Boolean(next && t.dueDate && next > t.dueDate);
                                startTransition(async () => {
                                  const res = await updateTaskAction({
                                    id: t.id,
                                    startDate: next,
                                    ...(autoAdjustDue ? { dueDate: next } : {}),
                                  });
                                  if (!res.ok) {
                                    inputEl.value = t.startDate ?? "";
                                    toast.error(
                                      res.error ?? "Failed to update start date",
                                    );
                                    return;
                                  }
                                  toast.success(
                                    autoAdjustDue
                                      ? "Start & Target Date disesuaikan & disinkronkan"
                                      : "Timeline start synced",
                                  );
                                });
                              }
                            }}
                            className="h-7 rounded border bg-background px-1.5 font-mono text-[11px] tabular-nums disabled:opacity-60 dark:[color-scheme:dark]"
                          />
                          <span className="text-muted-foreground">→</span>
                          <input
                            type="date"
                            defaultValue={t.dueDate ?? ""}
                            min={t.startDate ?? undefined}
                            key={`d-${t.id}-${t.dueDate}-${t.startDate}`}
                            disabled={!canEdit || isPending}
                            onBlur={(e) => {
                              if (!canEdit) return;
                              const inputEl = e.currentTarget;
                              const next = inputEl.value || null;
                              if (next && t.startDate && next < t.startDate) {
                                inputEl.value = t.dueDate ?? "";
                                toast.error(
                                  "Target Date tidak boleh sebelum Start Date.",
                                );
                                return;
                              }
                              if (next !== t.dueDate) {
                                startTransition(async () => {
                                  const res = await updateTaskAction({
                                    id: t.id,
                                    dueDate: next,
                                  });
                                  if (!res.ok) {
                                    inputEl.value = t.dueDate ?? "";
                                    toast.error(
                                      res.error ??
                                        "Target Date tidak boleh sebelum Start Date.",
                                    );
                                    return;
                                  }
                                  toast.success("Timeline target synced");
                                });
                              }
                            }}
                            className="h-7 rounded border bg-background px-1.5 font-mono text-[11px] tabular-nums disabled:opacity-60 dark:[color-scheme:dark]"
                          />
                        </div>
                      </TableCell>

                      <TableCell className="py-2 align-top">
                        <div className="flex items-center gap-2">
                          <TaskStatusBadge status={t.status} />
                          {canEdit && (
                            <select
                              aria-label={`Status for ${t.taskTitle}`}
                              value={t.status}
                              disabled={isPending}
                              onChange={(e) => {
                                const next = e.target.value as TaskStatus;
                                startTransition(async () => {
                                  await updateTaskAction({ id: t.id, status: next });
                                  toast.success("Status & progress rolled up");
                                });
                              }}
                              className="h-7 rounded border bg-background px-1.5 text-xs"
                            >
                              {(Object.keys(TASK_STATUS_META) as TaskStatus[]).map((st) => (
                                <option key={st} value={st}>
                                  {TASK_STATUS_META[st].label}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      </TableCell>

                      <TableCell className="py-2 text-right align-top">
                        {canEdit && (
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            disabled={isPending}
                            onClick={() => {
                              startTransition(async () => {
                                await deleteTaskAction(t.id);
                                toast.success("Task removed & timeline updated");
                              });
                            }}
                            aria-label={`Delete ${t.taskTitle}`}
                          >
                            <Trash2Icon className="size-3.5 text-muted-foreground hover:text-rose-600" />
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </TabsContent>

        {/* TAB 2: PIC TIMELINE (Auto-Synced Gantt + SDLC Phase Spans) */}
        <TabsContent value="timeline" className="space-y-3 pt-0">
          {timelineData.lanes.length > 0 ? (
            <TimelineWorkspace
              rangeStart={timelineData.rangeStart}
              rangeEnd={timelineData.rangeEnd}
              todayIso={todayIso}
              lanes={timelineData.lanes}
              readOnly={!canEdit}
            />
          ) : (
            <Card>
              <CardContent className="py-10 text-center text-xs text-muted-foreground">
                No scheduled task bars on this project yet. Create a task in <strong>PIC Workspace</strong> to populate the PIC Timeline automatically.
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold">
                SDLC Phase Timeline Roll-Up (5 Phases)
              </CardTitle>
              <CardDescription className="text-xs">
                Auto-computed from PIC Workspace tasks unless manually date-locked.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-2.5 md:grid-cols-2">
              {project.phases.map((ph) => (
                <div
                  key={ph.id}
                  className="space-y-2 rounded-lg border p-3 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 font-semibold">
                      <span>{PHASE_LABELS[ph.phase]}</span>
                      <span className="font-mono text-[11px] font-normal text-muted-foreground">
                        ({ph.progressPct}%)
                      </span>
                    </div>
                    <label className="flex items-center gap-1.5 text-[11px]">
                      <input
                        type="checkbox"
                        checked={ph.isApplicable}
                        disabled={!canEdit || isPending}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          startTransition(async () => {
                            await updateProjectPhaseAction({
                              timelineId: ph.id,
                              isApplicable: checked,
                            });
                            toast.success("Phase applicability updated");
                          });
                        }}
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
                          disabled={!canEdit || isPending}
                          onBlur={(e) => {
                            if (!canEdit) return;
                            const next = e.target.value || null;
                            if (next !== ph.startDate) {
                              startTransition(async () => {
                                await updateProjectPhaseAction({
                                  timelineId: ph.id,
                                  startDate: next,
                                });
                                toast.success("Phase start updated");
                              });
                            }
                          }}
                          className="h-7 font-mono text-xs"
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
                          disabled={!canEdit || isPending}
                          onBlur={(e) => {
                            if (!canEdit) return;
                            const next = e.target.value || null;
                            if (next !== ph.endDate) {
                              startTransition(async () => {
                                await updateProjectPhaseAction({
                                  timelineId: ph.id,
                                  endDate: next,
                                });
                                toast.success("Phase end updated");
                              });
                            }
                          }}
                          className="h-7 font-mono text-xs"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-muted-foreground">
                          Phase Status
                        </label>
                        <select
                          value={ph.phaseStatus}
                          disabled={!canEdit || isPending}
                          onChange={(e) => {
                            const next = e.target.value as PhaseStatus;
                            startTransition(async () => {
                              await updateProjectPhaseAction({
                                timelineId: ph.id,
                                phaseStatus: next,
                              });
                              toast.success("Phase status updated");
                            });
                          }}
                          className="h-7 w-full rounded-md border bg-background px-1.5 text-xs disabled:opacity-60"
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
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 3: OVERVIEW (ALL USER-EDITABLE FIELDS + MULTI-REFERENCES) & LINKED BOTS */}
        <TabsContent value="overview" className="space-y-3 pt-0">
          <form
            id="project-overview-form"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              if (!canEdit || isHeaderSaving) return;
              if (!ovName.trim()) {
                setExpandedOverviewSections((prev) => {
                  const next = new Set(prev);
                  next.add("initiation");
                  return next;
                });
                toast.error("Project Name * is required");
                requestAnimationFrame(() => {
                  ovNameInputRef.current?.focus();
                });
                return;
              }

              // Build dirty-diff payload so untouched fields (including header auto-saves) are never overwritten
              const currentValues = {
                projectName: ovName.trim(),
                businessUnit: ovUnit.trim(),
                productOwnerUnit: ovPoUnit.trim(),
                lifecycleStatus: ovStatus,
                priority: ovPriority,
                leadPicId: ovLeadPicId,
                picIdgName: ovPicIdg.trim(),
                picPmoName: ovPicPmo.trim(),
                picPmName: ovPicPm.trim(),
                picUserName: ovPicUserName.trim(),
                picUserContact: ovPicUserContact.trim(),
                crName: ovCrName.trim(),
                crDate: ovCrDate,
                projectRefCode: ovRefCode.trim(),
                projectRefRaw: ovRefRaw.trim(),
                startDate: ovStartDate,
                endDate: ovEndDate,
                targetGoLiveDate: ovTargetGoLive,
                goLiveDate: ovGoLiveDate,
                packageVersion: ovPkgVersion.trim(),
                requiredSoftware: ovSoftware.trim(),
                description: ovDesc.trim(),
                progressNote: ovProgressNote.trim(),
                costEfficiencyBefore: ovCostBefore.trim(),
                costEfficiencyAfter: ovCostAfter.trim(),
                productivityBefore: ovProdBefore.trim(),
                productivityAfter: ovProdAfter.trim(),
                processBefore: ovProcBefore.trim(),
                processAfter: ovProcAfter.trim(),
                qualityRiskBefore: ovQualBefore.trim(),
                qualityRiskAfter: ovQualAfter.trim(),
              };

              const dirtyPatch: Omit<
                Parameters<typeof updateProjectAction>[0],
                "id"
              > = {};

              if (currentValues.projectName !== ovBaseline.projectName.trim()) {
                dirtyPatch.projectName = currentValues.projectName;
              }
              if (currentValues.businessUnit !== ovBaseline.businessUnit.trim()) {
                dirtyPatch.businessUnit = currentValues.businessUnit || null;
              }
              if (
                currentValues.productOwnerUnit !==
                ovBaseline.productOwnerUnit.trim()
              ) {
                dirtyPatch.productOwnerUnit =
                  currentValues.productOwnerUnit || null;
              }
              if (currentValues.lifecycleStatus !== ovBaseline.lifecycleStatus) {
                dirtyPatch.lifecycleStatus = currentValues.lifecycleStatus;
              }
              if (currentValues.priority !== ovBaseline.priority) {
                dirtyPatch.priority = currentValues.priority;
              }
              if (currentValues.leadPicId !== ovBaseline.leadPicId) {
                dirtyPatch.leadPicId = currentValues.leadPicId || null;
              }
              if (currentValues.picIdgName !== ovBaseline.picIdgName.trim()) {
                dirtyPatch.picIdgName = currentValues.picIdgName || null;
              }
              if (currentValues.picPmoName !== ovBaseline.picPmoName.trim()) {
                dirtyPatch.picPmoName = currentValues.picPmoName || null;
              }
              if (currentValues.picPmName !== ovBaseline.picPmName.trim()) {
                dirtyPatch.picPmName = currentValues.picPmName || null;
              }
              if (currentValues.picUserName !== ovBaseline.picUserName.trim()) {
                dirtyPatch.picUserName = currentValues.picUserName || null;
              }
              if (
                currentValues.picUserContact !== ovBaseline.picUserContact.trim()
              ) {
                dirtyPatch.picUserContact = currentValues.picUserContact || null;
              }
              if (currentValues.crName !== ovBaseline.crName.trim()) {
                dirtyPatch.crName = currentValues.crName || null;
              }
              if (currentValues.crDate !== ovBaseline.crDate) {
                dirtyPatch.crDate = currentValues.crDate || null;
              }
              if (
                currentValues.projectRefCode !== ovBaseline.projectRefCode.trim()
              ) {
                dirtyPatch.projectRefCode = currentValues.projectRefCode || null;
              }
              if (
                currentValues.projectRefRaw !== ovBaseline.projectRefRaw.trim()
              ) {
                dirtyPatch.projectRefRaw = currentValues.projectRefRaw || null;
              }
              if (currentValues.startDate !== ovBaseline.startDate) {
                dirtyPatch.startDate = currentValues.startDate || null;
              }
              if (currentValues.endDate !== ovBaseline.endDate) {
                dirtyPatch.endDate = currentValues.endDate || null;
              }
              if (
                currentValues.targetGoLiveDate !== ovBaseline.targetGoLiveDate
              ) {
                dirtyPatch.targetGoLiveDate =
                  currentValues.targetGoLiveDate || null;
              }
              if (currentValues.goLiveDate !== ovBaseline.goLiveDate) {
                dirtyPatch.goLiveDate = currentValues.goLiveDate || null;
              }
              if (
                currentValues.packageVersion !== ovBaseline.packageVersion.trim()
              ) {
                dirtyPatch.packageVersion = currentValues.packageVersion || null;
              }
              if (
                currentValues.requiredSoftware !==
                ovBaseline.requiredSoftware.trim()
              ) {
                dirtyPatch.requiredSoftware =
                  currentValues.requiredSoftware || null;
              }
              if (currentValues.description !== ovBaseline.description.trim()) {
                dirtyPatch.description = currentValues.description || null;
              }
              if (currentValues.progressNote !== ovBaseline.progressNote.trim()) {
                dirtyPatch.progressNote = currentValues.progressNote || null;
              }
              if (
                currentValues.costEfficiencyBefore !==
                ovBaseline.costEfficiencyBefore.trim()
              ) {
                dirtyPatch.costEfficiencyBefore =
                  currentValues.costEfficiencyBefore || null;
              }
              if (
                currentValues.costEfficiencyAfter !==
                ovBaseline.costEfficiencyAfter.trim()
              ) {
                dirtyPatch.costEfficiencyAfter =
                  currentValues.costEfficiencyAfter || null;
              }
              if (
                currentValues.productivityBefore !==
                ovBaseline.productivityBefore.trim()
              ) {
                dirtyPatch.productivityBefore =
                  currentValues.productivityBefore || null;
              }
              if (
                currentValues.productivityAfter !==
                ovBaseline.productivityAfter.trim()
              ) {
                dirtyPatch.productivityAfter =
                  currentValues.productivityAfter || null;
              }
              if (
                currentValues.processBefore !== ovBaseline.processBefore.trim()
              ) {
                dirtyPatch.processBefore = currentValues.processBefore || null;
              }
              if (currentValues.processAfter !== ovBaseline.processAfter.trim()) {
                dirtyPatch.processAfter = currentValues.processAfter || null;
              }
              if (
                currentValues.qualityRiskBefore !==
                ovBaseline.qualityRiskBefore.trim()
              ) {
                dirtyPatch.qualityRiskBefore =
                  currentValues.qualityRiskBefore || null;
              }
              if (
                currentValues.qualityRiskAfter !==
                ovBaseline.qualityRiskAfter.trim()
              ) {
                dirtyPatch.qualityRiskAfter =
                  currentValues.qualityRiskAfter || null;
              }

              if (Object.keys(dirtyPatch).length === 0) {
                toast.info("No changes to save");
                return;
              }

              startTransition(async () => {
                const res = await updateProjectAction({
                  id: project.id,
                  ...dirtyPatch,
                });
                if (!res.ok) {
                  toast.error(res.error ?? "Failed to save project details");
                  return;
                }
                setOvBaseline(currentValues);
                router.refresh();
                toast.success("Project overview updated & logged to SyncAuditLog");
              });
            }}
            className="space-y-4"
          >
            <Card>
              <CardHeader className="pb-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="text-xl font-bold text-[#00A39D]">
                      Project Overview &amp; Editable Metadata
                    </CardTitle>
                    <CardDescription className="text-xs">
                      System fields (<code>{project.projectCode}</code>, Overall Progress{" "}
                      <strong>{project.overallProgress}%</strong>) are managed automatically by the reconciler.
                    </CardDescription>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      disabled={allOverviewExpanded}
                      onClick={() =>
                        setExpandedOverviewSections(
                          new Set(overviewSectionKeys),
                        )
                      }
                    >
                      <ChevronsUpDownIcon className="size-3.5" />
                      Expand All
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      disabled={allOverviewCollapsed}
                      onClick={() => setExpandedOverviewSections(new Set())}
                    >
                      <ChevronsDownUpIcon className="size-3.5" />
                      Collapse All
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <fieldset
                  disabled={!canEdit || isPending}
                  className="space-y-2.5 text-xs"
                >
                {/* 1. Project Initiation */}
                <div className="rounded-xl border bg-card">
                  <button
                    type="button"
                    aria-expanded={expandedOverviewSections.has("initiation")}
                    onClick={() => toggleOverviewSection("initiation")}
                    className="flex w-full items-center gap-2 px-4 py-3 text-left text-sm font-bold transition hover:bg-muted/40"
                  >
                    {expandedOverviewSections.has("initiation") ? (
                      <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground" />
                    ) : (
                      <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
                    )}
                    <span>Project Initiation</span>
                  </button>
                  <div
                    className={
                      expandedOverviewSections.has("initiation")
                        ? "space-y-2 border-t px-4 py-3"
                        : "hidden"
                    }
                  >
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="mb-1 block font-bold text-[#00A39D]">Project Name *</label>
                        <Input
                          ref={ovNameInputRef}
                          required
                          value={ovName}
                          onChange={(e) => setOvName(e.target.value)}
                          className="h-8 text-xs"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block font-bold text-[#00A39D]">Business Unit</label>
                        <Input
                          value={ovUnit}
                          onChange={(e) => setOvUnit(e.target.value)}
                          className="h-8 text-xs"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block font-bold text-[#00A39D]">Product Owner Unit</label>
                        <Input
                          value={ovPoUnit}
                          onChange={(e) => setOvPoUnit(e.target.value)}
                          className="h-8 text-xs"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block font-bold text-[#00A39D]">Lifecycle Status</label>
                        <select
                          value={ovStatus}
                          onChange={(e) => setOvStatus(e.target.value as LifecycleStatus)}
                          className="h-8 w-full rounded-lg border bg-background px-2 text-xs"
                        >
                          {(Object.keys(LIFECYCLE_META) as LifecycleStatus[]).map((st) => (
                            <option key={st} value={st}>
                              {LIFECYCLE_META[st].label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="grid gap-2 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block font-bold text-[#00A39D]">Priority</label>
                        <select
                          value={ovPriority}
                          onChange={(e) => setOvPriority(e.target.value as Priority)}
                          className="h-8 w-full rounded-lg border bg-background px-2 text-xs"
                        >
                          {(Object.keys(PRIORITY_META) as Priority[]).map((pr) => (
                            <option key={pr} value={pr}>
                              {PRIORITY_META[pr].label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 2. PIC */}
                <div className="rounded-xl border bg-card">
                  <button
                    type="button"
                    aria-expanded={expandedOverviewSections.has("pic")}
                    onClick={() => toggleOverviewSection("pic")}
                    className="flex w-full items-center gap-2 px-4 py-3 text-left text-sm font-bold transition hover:bg-muted/40"
                  >
                    {expandedOverviewSections.has("pic") ? (
                      <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground" />
                    ) : (
                      <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
                    )}
                    <span>PIC</span>
                  </button>
                  <div
                    className={
                      expandedOverviewSections.has("pic")
                        ? "grid gap-2 border-t px-4 py-3 sm:grid-cols-2"
                        : "hidden"
                    }
                  >
                    <div>
                      <label className="mb-1 block font-bold text-[#00A39D]">
                        Project PIC (Single Owner)
                      </label>
                      <select
                        value={ovLeadPicId}
                        disabled={!canChangePic}
                        onChange={(e) => setOvLeadPicId(e.target.value)}
                        className="h-8 w-full rounded-lg border bg-background px-2 text-xs disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        <option value="">Unassigned</option>
                        {sortedPics.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.fullName} ({p.team})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block font-bold text-[#00A39D]">PIC IDG</label>
                      <Input
                        value={ovPicIdg}
                        onChange={(e) => setOvPicIdg(e.target.value)}
                        className="h-8 text-xs"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-bold text-[#00A39D]">PIC PMO</label>
                      <Input
                        value={ovPicPmo}
                        onChange={(e) => setOvPicPmo(e.target.value)}
                        className="h-8 text-xs"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-bold text-[#00A39D]">PIC PM</label>
                      <Input
                        value={ovPicPm}
                        onChange={(e) => setOvPicPm(e.target.value)}
                        className="h-8 text-xs"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-bold text-[#00A39D]">PIC User Name</label>
                      <Input
                        value={ovPicUserName}
                        onChange={(e) => setOvPicUserName(e.target.value)}
                        placeholder="Business user name"
                        className="h-8 text-xs"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-bold text-[#00A39D]">PIC User Contact</label>
                      <Input
                        value={ovPicUserContact}
                        onChange={(e) => setOvPicUserContact(e.target.value)}
                        className="h-8 text-xs"
                      />
                    </div>
                  </div>
                </div>

                {/* 3. Project Requirement */}
                <div className="rounded-xl border bg-card">
                  <button
                    type="button"
                    aria-expanded={expandedOverviewSections.has("requirement")}
                    onClick={() => toggleOverviewSection("requirement")}
                    className="flex w-full items-center gap-2 px-4 py-3 text-left text-sm font-bold transition hover:bg-muted/40"
                  >
                    {expandedOverviewSections.has("requirement") ? (
                      <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground" />
                    ) : (
                      <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
                    )}
                    <span>Project Requirement</span>
                  </button>
                  <div
                    className={
                      expandedOverviewSections.has("requirement")
                        ? "grid gap-2 border-t px-4 py-3 sm:grid-cols-2"
                        : "hidden"
                    }
                  >
                    <div>
                      <label className="mb-1 block font-bold text-[#00A39D]">CR Name</label>
                      <Input
                        value={ovCrName}
                        onChange={(e) => setOvCrName(e.target.value)}
                        className="h-8 text-xs"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-bold text-[#00A39D]">CR Date</label>
                      <Input
                        type="date"
                        value={ovCrDate}
                        onChange={(e) => setOvCrDate(e.target.value)}
                        className="h-8 font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-bold text-[#00A39D]">Project Ref Code</label>
                      <Input
                        value={ovRefCode}
                        onChange={(e) => setOvRefCode(e.target.value)}
                        className="h-8 font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-bold text-[#00A39D]">Project Ref Raw</label>
                      <Input
                        value={ovRefRaw}
                        onChange={(e) => setOvRefRaw(e.target.value)}
                        className="h-8 text-xs"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-bold text-[#00A39D]">Package Version</label>
                      <Input
                        value={ovPkgVersion}
                        onChange={(e) => setOvPkgVersion(e.target.value)}
                        className="h-8 font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-bold text-[#00A39D]">Required Software</label>
                      <Input
                        value={ovSoftware}
                        onChange={(e) => setOvSoftware(e.target.value)}
                        className="h-8 text-xs"
                      />
                    </div>
                  </div>
                </div>

                {/* 4. Due Date & Project Description */}
                <div className="rounded-xl border bg-card">
                  <button
                    type="button"
                    aria-expanded={expandedOverviewSections.has("schedule")}
                    onClick={() => toggleOverviewSection("schedule")}
                    className="flex w-full items-center gap-2 px-4 py-3 text-left text-sm font-bold transition hover:bg-muted/40"
                  >
                    {expandedOverviewSections.has("schedule") ? (
                      <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground" />
                    ) : (
                      <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
                    )}
                    <span>Due Date &amp; Project Description</span>
                  </button>
                  <div
                    className={
                      expandedOverviewSections.has("schedule")
                        ? "space-y-2 border-t px-4 py-3"
                        : "hidden"
                    }
                  >
                    <div className="grid gap-2 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block font-bold text-[#00A39D]">Start Date</label>
                        <Input
                          type="date"
                          value={ovStartDate}
                          onChange={(e) => setOvStartDate(e.target.value)}
                          className="h-8 font-mono text-xs"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block font-bold text-[#00A39D]">End Date</label>
                        <Input
                          type="date"
                          value={ovEndDate}
                          onChange={(e) => setOvEndDate(e.target.value)}
                          className="h-8 font-mono text-xs"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block font-bold text-[#00A39D]">Target Go-Live</label>
                        <Input
                          type="date"
                          value={ovTargetGoLive}
                          onChange={(e) => setOvTargetGoLive(e.target.value)}
                          className="h-8 font-mono text-xs"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block font-bold text-[#00A39D]">Actual Go-Live</label>
                        <Input
                          type="date"
                          value={ovGoLiveDate}
                          onChange={(e) => setOvGoLiveDate(e.target.value)}
                          className="h-8 font-mono text-xs"
                        />
                      </div>
                    </div>

                    <div className="grid gap-2 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block font-bold text-[#00A39D]">Description / Scope</label>
                        <Textarea
                          rows={3}
                          value={ovDesc}
                          onChange={(e) => setOvDesc(e.target.value)}
                          className="text-xs"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block font-bold text-[#00A39D]">Progress Note</label>
                        <Textarea
                          rows={3}
                          value={ovProgressNote}
                          onChange={(e) => setOvProgressNote(e.target.value)}
                          className="text-xs"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* 5. Business Impact (Before & After) */}
                <div className="rounded-xl border bg-card">
                  <button
                    type="button"
                    aria-expanded={expandedOverviewSections.has("impact")}
                    onClick={() => toggleOverviewSection("impact")}
                    className="flex w-full items-center gap-2 px-4 py-3 text-left text-sm font-bold transition hover:bg-muted/40"
                  >
                    {expandedOverviewSections.has("impact") ? (
                      <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground" />
                    ) : (
                      <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
                    )}
                    <TrendingUpIcon className="size-3.5 shrink-0 text-[#00A39D]" />
                    <span>Business Impact (Before &amp; After)</span>
                  </button>
                  <div
                    className={
                      expandedOverviewSections.has("impact")
                        ? "space-y-2.5 border-t px-4 py-3 font-semibold"
                        : "hidden"
                    }
                  >
                    {(
                      [
                        {
                          label: "Cost Efficiency",
                          before: ovCostBefore,
                          setBefore: setOvCostBefore,
                          after: ovCostAfter,
                          setAfter: setOvCostAfter,
                        },
                        {
                          label: "Productivity",
                          before: ovProdBefore,
                          setBefore: setOvProdBefore,
                          after: ovProdAfter,
                          setAfter: setOvProdAfter,
                        },
                        {
                          label: "Process",
                          before: ovProcBefore,
                          setBefore: setOvProcBefore,
                          after: ovProcAfter,
                          setAfter: setOvProcAfter,
                        },
                        {
                          label: "Quality Risk",
                          before: ovQualBefore,
                          setBefore: setOvQualBefore,
                          after: ovQualAfter,
                          setAfter: setOvQualAfter,
                        },
                      ] as const
                    ).map((impact) => (
                      <div
                        key={impact.label}
                        className="space-y-1.5 rounded-md border bg-background p-2.5"
                      >
                        <div className="text-md font-semibold text-foreground">
                          {impact.label}
                        </div>
                        <div className="grid gap-2 sm:grid-cols-2">
                          <div>
                            <label className="mb-1 block text-md text-[#00A39D]">
                              Before
                            </label>
                            <Textarea
                              rows={3}
                              value={impact.before}
                              onChange={(e) => impact.setBefore(e.target.value)}
                              placeholder={`Kondisi sebelum otomasi (${impact.label})...`}
                              className="text-xs"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-md text-[#00A39D]">
                              After
                            </label>
                            <Textarea
                              rows={3}
                              value={impact.after}
                              onChange={(e) => impact.setAfter(e.target.value)}
                              placeholder={`Dampak sesudah otomasi (${impact.label})...`}
                              className="text-xs"
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
                </fieldset>
              </CardContent>
            </Card>
          </form>

          {/* Multi-Interconnection & Multi-Reference Sections */}
          <div className="grid gap-4 lg:grid-cols-2">
            {/* Multi-Interconnection Section (1 Project -> Many Interconnections) */}
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                  <NetworkIcon className="size-4 text-[#00A39D]" />
                  Interconnections ({project.interconnections.length} Connections)
                </CardTitle>
                <CardDescription className="text-xs">
                  Add, edit, or remove multiple system connections (Nama Connection &amp; IP / Host) for this project.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                {canEdit && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!newConnName.trim()) return;
                      startTransition(async () => {
                        const res = await createProjectInterconnectionAction({
                          projectId: project.id,
                          connectionName: newConnName,
                          ipAddress: newConnIp || null,
                        });
                        if (!res.ok) {
                          toast.error(res.error ?? "Failed to add interconnection");
                          return;
                        }
                        setNewConnName("");
                        setNewConnIp("");
                        toast.success("Interconnection added");
                      });
                    }}
                    className="flex flex-wrap gap-2"
                  >
                    <Input
                      required
                      value={newConnName}
                      onChange={(e) => setNewConnName(e.target.value)}
                      placeholder="Connection name (e.g. FTP, SMTP Email, SFTP)"
                      className="h-8 min-w-36 flex-1 text-xs"
                    />
                    <Input
                      value={newConnIp}
                      onChange={(e) => setNewConnIp(e.target.value)}
                      placeholder="IP / Host (optional, e.g. 10.0.17.45)"
                      className="h-8 min-w-40 flex-1 font-mono text-xs"
                    />
                    <Button type="submit" size="sm" disabled={isPending}>
                      <PlusIcon className="size-3.5" /> Add
                    </Button>
                  </form>
                )}

                {project.interconnections.length === 0 ? (
                  <p className="py-4 text-center text-muted-foreground">
                    No interconnections added yet.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {project.interconnections.map((ic) => {
                      const isEditing = editingConnId === ic.id;
                      return (
                        <div
                          key={ic.id}
                          className="rounded-lg border bg-muted/15 p-2.5"
                        >
                          {isEditing ? (
                            <div className="flex flex-wrap items-center gap-2">
                              <Input
                                value={editConnName}
                                onChange={(e) => setEditConnName(e.target.value)}
                                placeholder="Connection name"
                                className="h-7 flex-1 text-xs"
                              />
                              <Input
                                value={editConnIp}
                                onChange={(e) => setEditConnIp(e.target.value)}
                                placeholder="IP / Host (optional)"
                                className="h-7 flex-1 font-mono text-xs"
                              />
                              <Button
                                type="button"
                                size="xs"
                                disabled={isPending}
                                onClick={() => {
                                  startTransition(async () => {
                                    const res =
                                      await updateProjectInterconnectionAction({
                                        id: ic.id,
                                        connectionName: editConnName,
                                        ipAddress: editConnIp || null,
                                      });
                                    if (!res.ok) {
                                      toast.error(res.error ?? "Update failed");
                                      return;
                                    }
                                    setEditingConnId(null);
                                    toast.success("Interconnection updated");
                                  });
                                }}
                              >
                                Save
                              </Button>
                              <Button
                                type="button"
                                size="xs"
                                variant="ghost"
                                onClick={() => setEditingConnId(null)}
                              >
                                Cancel
                              </Button>
                            </div>
                          ) : (
                            <div className="flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className="truncate font-semibold">
                                  {ic.connectionName}
                                </div>
                                <div className="truncate font-mono text-[11px] tabular-nums text-muted-foreground">
                                  {ic.ipAddress ? ic.ipAddress : "No IP / Host"}
                                </div>
                              </div>
                              {canEdit && (
                                <div className="flex shrink-0 items-center gap-1">
                                  <Button
                                    type="button"
                                    size="icon-xs"
                                    variant="ghost"
                                    onClick={() => {
                                      setEditingConnId(ic.id);
                                      setEditConnName(ic.connectionName);
                                      setEditConnIp(ic.ipAddress ?? "");
                                    }}
                                    aria-label={`Edit interconnection ${ic.connectionName}`}
                                  >
                                    <PencilIcon className="size-3" />
                                  </Button>
                                  <Button
                                    type="button"
                                    size="icon-xs"
                                    variant="ghost"
                                    disabled={isPending}
                                    onClick={() => {
                                      startTransition(async () => {
                                        await deleteProjectInterconnectionAction(
                                          ic.id,
                                        );
                                        toast.success("Interconnection removed");
                                      });
                                    }}
                                    aria-label={`Delete interconnection ${ic.connectionName}`}
                                  >
                                    <Trash2Icon className="size-3 text-rose-500" />
                                  </Button>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Multi-Reference Section (1 Project -> Many Folder References) */}
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                  <FolderIcon className="size-4 text-[#00A39D]" />
                  Project References ({project.references.length} Folders)
                </CardTitle>
                <CardDescription className="text-xs">
                  Add, edit, or remove multiple documentation folders &amp; links for this project.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                {canEdit && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!newFolderName.trim() || !newFolderUrl.trim()) return;
                      startTransition(async () => {
                        const res = await createProjectReferenceAction({
                          projectId: project.id,
                          folderName: newFolderName,
                          folderUrl: newFolderUrl,
                        });
                        if (!res.ok) {
                          toast.error(res.error ?? "Failed to add reference");
                          return;
                        }
                        setNewFolderName("");
                        setNewFolderUrl("");
                        toast.success("Folder reference added");
                      });
                    }}
                    className="flex flex-wrap gap-2"
                  >
                    <Input
                      required
                      value={newFolderName}
                      onChange={(e) => setNewFolderName(e.target.value)}
                      placeholder="Folder name (e.g. BRD & Evidence)"
                      className="h-8 min-w-36 flex-1 text-xs"
                    />
                    <Input
                      required
                      value={newFolderUrl}
                      onChange={(e) => setNewFolderUrl(e.target.value)}
                      placeholder="https://... or \\\\share\\path"
                      className="h-8 min-w-44 flex-1 font-mono text-xs"
                    />
                    <Button type="submit" size="sm" disabled={isPending}>
                      <PlusIcon className="size-3.5" /> Add
                    </Button>
                  </form>
                )}

                {project.references.length === 0 ? (
                  <p className="py-4 text-center text-muted-foreground">
                    No folder references added yet.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {project.references.map((ref) => {
                      const isEditing = editingRefId === ref.id;
                      const isHttp = /^https?:\/\//i.test(ref.folderUrl);
                      return (
                        <div
                          key={ref.id}
                          className="rounded-lg border bg-muted/15 p-2.5"
                        >
                          {isEditing ? (
                            <div className="flex flex-wrap items-center gap-2">
                              <Input
                                value={editFolderName}
                                onChange={(e) => setEditFolderName(e.target.value)}
                                className="h-7 flex-1 text-xs"
                              />
                              <Input
                                value={editFolderUrl}
                                onChange={(e) => setEditFolderUrl(e.target.value)}
                                className="h-7 flex-1 font-mono text-xs"
                              />
                              <Button
                                type="button"
                                size="xs"
                                disabled={isPending}
                                onClick={() => {
                                  startTransition(async () => {
                                    const res = await updateProjectReferenceAction({
                                      id: ref.id,
                                      folderName: editFolderName,
                                      folderUrl: editFolderUrl,
                                    });
                                    if (!res.ok) {
                                      toast.error(res.error ?? "Update failed");
                                      return;
                                    }
                                    setEditingRefId(null);
                                    toast.success("Reference updated");
                                  });
                                }}
                              >
                                Save
                              </Button>
                              <Button
                                type="button"
                                size="xs"
                                variant="ghost"
                                onClick={() => setEditingRefId(null)}
                              >
                                Cancel
                              </Button>
                            </div>
                          ) : (
                            <div className="flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className="truncate font-semibold">
                                  {ref.folderName}
                                </div>
                                {isHttp ? (
                                  <a
                                    href={ref.folderUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex max-w-full items-center gap-1 truncate font-mono text-[11px] text-[#00A39D] hover:underline"
                                  >
                                    <span className="truncate">{ref.folderUrl}</span>
                                    <ExternalLinkIcon className="size-3 shrink-0" />
                                  </a>
                                ) : (
                                  <div className="truncate font-mono text-[11px] text-muted-foreground">
                                    {ref.folderUrl}
                                  </div>
                                )}
                              </div>
                              {canEdit && (
                                <div className="flex shrink-0 items-center gap-1">
                                  <Button
                                    type="button"
                                    size="icon-xs"
                                    variant="ghost"
                                    onClick={() => {
                                      setEditingRefId(ref.id);
                                      setEditFolderName(ref.folderName);
                                      setEditFolderUrl(ref.folderUrl);
                                    }}
                                    aria-label={`Edit reference ${ref.folderName}`}
                                  >
                                    <PencilIcon className="size-3" />
                                  </Button>
                                  <Button
                                    type="button"
                                    size="icon-xs"
                                    variant="ghost"
                                    disabled={isPending}
                                    onClick={() => {
                                      startTransition(async () => {
                                        await deleteProjectReferenceAction(ref.id);
                                        toast.success("Reference removed");
                                      });
                                    }}
                                    aria-label={`Delete reference ${ref.folderName}`}
                                  >
                                    <Trash2Icon className="size-3 text-rose-500" />
                                  </Button>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-semibold">
                  Linked Bot Schedulers ({project.robots.length})
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                {project.robots.length === 0 ? (
                  <p className="py-4 text-center text-muted-foreground">
                    No bot jobs bound to this project yet. Register one in Infrastructure.
                  </p>
                ) : (
                  project.robots.map((r) => (
                    <div
                      key={r.id}
                      className="space-y-1 rounded-lg border p-2.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold">{r.robotName}</span>
                        <BotStatusBadge status={r.operationalStatus} />
                      </div>
                      <div className="font-mono text-[11px] text-muted-foreground">
                        {r.serverHostname ?? "Unassigned"} ({r.serverIp ?? "—"}) • {r.durationMinutes}m
                      </div>
                      {r.runSlots.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {r.runSlots.map((m) => (
                            <span
                              key={m}
                              className="rounded bg-teal-500/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-teal-700 dark:text-teal-300"
                            >
                              {formatMinuteWib(m)} WIB
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
          {canEdit && (
            <div className="w-full py-4">
              <Button
                form="project-overview-form"
                className="px-10 py-5 cursor-pointer w-fit flex items-center ml-auto"
                type="submit"
                size="sm"
                disabled={isPending || isHeaderSaving}
              >
                <SaveIcon className="size-3.5" />
                {isHeaderSaving ? "Syncing header..." : "Save Overview"}
              </Button>
            </div>
          )}

        </TabsContent>
      </Tabs>

      {/* Cascade Delete Confirmation */}
      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent className="sm:max-w-md">
          <div className="space-y-3">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
                <AlertTriangleIcon className="size-4 text-rose-500" />
                Delete Project — {project.projectCode}
              </DialogTitle>
              <DialogDescription className="text-xs">
                Confirm permanent removal of <strong>{project.projectName}</strong>.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs">
              <div className="font-semibold text-rose-700 dark:text-rose-300">
                Cascade Impact Summary:
              </div>
              <ul className="list-inside list-disc font-mono text-[11px] tabular-nums">
                <li>SDLC Timeline Phases: {project.phases.length}</li>
                <li>PIC Tasks: {project.tasks.length}</li>
                <li>Bot Scheduler Jobs: {project.robots.length}</li>
              </ul>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setDeleteOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={isPending}
                onClick={() => {
                  startTransition(async () => {
                    const res = await deleteProjectAction({ id: project.id });
                    if (!res.ok) {
                      toast.error(res.error ?? "Failed to delete project");
                      return;
                    }
                    toast.success(`Project ${project.projectCode} deleted`);
                    router.push("/projects");
                  });
                }}
              >
                Delete Permanently
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
