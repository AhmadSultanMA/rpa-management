"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { LifecycleStatus, Priority } from "@prisma/client";
import {
  AlertTriangleIcon,
  ArrowRightIcon,
  DownloadIcon,
  EyeIcon,
  FolderPlusIcon,
  NetworkIcon,
  PlusIcon,
  SparklesIcon,
  Trash2Icon,
  TrendingUpIcon,
} from "lucide-react";
import { toast } from "sonner";
import { LifecycleBadge } from "@/components/status-badge";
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import type { SessionUser } from "@/lib/auth";
import { canCreateOrDeleteProject, canEditProject } from "@/lib/rbac";
import {
  CORE_ASP_PICS,
  IDG_LABEL,
  isDevelopedByIdg,
  LIFECYCLE_META,
  PRIORITY_META,
} from "@/lib/tokens";
import {
  createProjectAction,
  updateProjectAction,
} from "@/server/actions/project-actions";
import {
  TargetYearStatsDto,
  UsecaseFilterBar,
  UsecaseProjectOptionDto,
} from "./usecase-filter-bar";

export type { TargetYearStatsDto, UsecaseProjectOptionDto };

export interface ProjectPhaseDto {
  id: string;
  phase: import("@prisma/client").PhaseType;
  startDate: string | null;
  endDate: string | null;
  progressPct: number;
  phaseStatus: import("@prisma/client").PhaseStatus;
  timelineStatus: string;
  note: string | null;
  isApplicable: boolean;
  datesLocked: boolean;
}

export interface ProjectTaskDto {
  id: string;
  taskTitle: string;
  picName: string | null;
  status: import("@prisma/client").TaskStatus;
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
  operationalStatus: import("@prisma/client").BotStatus;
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
  goLiveDate: string | null;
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

const VALID_LIFECYCLE_SET = new Set<string>(Object.keys(LIFECYCLE_META));

export function ProjectsWorkspace({
  projects,
  projectOptions,
  unitOptions,
  targetYearStats,
  pics,
  currentUser,
}: {
  projects: ProjectRowDto[];
  projectOptions: UsecaseProjectOptionDto[];
  unitOptions: string[];
  targetYearStats: TargetYearStatsDto;
  pics: PicOptionDto[];
  currentUser?: SessionUser | null;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [isPending, startTransition] = useTransition();
  const canCreateProject = canCreateOrDeleteProject(currentUser);

  // Read strictly local /projects query params (ignoring legacy pic, env, goLiveYear)
  const q =
    searchParams.get("q")?.trim() ||
    searchParams.get("search")?.trim() ||
    "";
  const projectFilter = searchParams.get("project")?.trim() ?? "";
  const rawStatus = searchParams.get("status")?.trim() ?? "";
  const statusFilter = VALID_LIFECYCLE_SET.has(rawStatus)
    ? (rawStatus as LifecycleStatus)
    : "";
  const unitFilter = searchParams.get("unit")?.trim() ?? "";
  const rawTargetYear = searchParams.get("targetYear")?.trim() ?? "";
  const targetYear =
    rawTargetYear.toLowerCase() === "none"
      ? "none"
      : /^\d{4}$/.test(rawTargetYear)
        ? rawTargetYear
        : "";
  const rawShowRetired =
    searchParams.get("showRetired")?.trim().toLowerCase() ?? "";
  const showRetired = !(rawShowRetired === "0" || rawShowRetired === "false");

  const hasActiveLocalFilter = Boolean(
    q || projectFilter || statusFilter || unitFilter || targetYear,
  );
  const hasAnyFilterOrRetiredHidden = hasActiveLocalFilter || !showRetired;

  const sortedPics = useMemo(() => {
    const coreSet = new Set<string>(CORE_ASP_PICS);
    return [...pics].sort((a, b) => {
      const ac = coreSet.has(a.fullName) ? 0 : 1;
      const bc = coreSet.has(b.fullName) ? 0 : 1;
      if (ac !== bc) return ac - bc;
      return a.fullName.localeCompare(b.fullName);
    });
  }, [pics]);

  // New Project dialog state (all user-editable fields + optional multi-references)
  const [newName, setNewName] = useState("");
  const [newUnit, setNewUnit] = useState("CTG");
  const [newPoUnit, setNewPoUnit] = useState("");
  const [newStatus, setNewStatus] = useState<LifecycleStatus>("DEVELOPMENT");
  const [newPriority, setNewPriority] = useState<Priority>("MEDIUM");
  const [newLeadId, setNewLeadId] = useState(sortedPics[0]?.id ?? "");
  const [newPicIdg, setNewPicIdg] = useState("");
  const [newPicPmo, setNewPicPmo] = useState("");
  const [newPicPm, setNewPicPm] = useState("");
  const [newPicUserName, setNewPicUserName] = useState("");
  const [newPicUserContact, setNewPicUserContact] = useState("");
  const [newCrName, setNewCrName] = useState("");
  const [newCrDate, setNewCrDate] = useState("");
  const [newRefCode, setNewRefCode] = useState("");
  const [newRefRaw, setNewRefRaw] = useState("");
  const [newStartDate, setNewStartDate] = useState("");
  const [newEndDate, setNewEndDate] = useState("");
  const [newTargetDate, setNewTargetDate] = useState("");
  const [newGoLiveDate, setNewGoLiveDate] = useState("");
  const [newPkgVersion, setNewPkgVersion] = useState("");
  const [newSoftware, setNewSoftware] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newProgressNote, setNewProgressNote] = useState("");
  const [newCostBefore, setNewCostBefore] = useState("");
  const [newCostAfter, setNewCostAfter] = useState("");
  const [newProdBefore, setNewProdBefore] = useState("");
  const [newProdAfter, setNewProdAfter] = useState("");
  const [newProcBefore, setNewProcBefore] = useState("");
  const [newProcAfter, setNewProcAfter] = useState("");
  const [newQualBefore, setNewQualBefore] = useState("");
  const [newQualAfter, setNewQualAfter] = useState("");
  const [newInterconns, setNewInterconns] = useState<
    Array<{ connectionName: string; ipAddress: string }>
  >([]);
  const [newRefs, setNewRefs] = useState<
    Array<{ folderName: string; folderUrl: string }>
  >([]);

  const buildCleanLocalParams = (
    overrides: Partial<{
      q: string;
      project: string;
      status: string;
      unit: string;
      targetYear: string;
      showRetired: boolean;
    }> = {},
  ) => {
    const nextQ = overrides.q !== undefined ? overrides.q.trim() : q;
    const nextProject =
      overrides.project !== undefined ? overrides.project : projectFilter;
    const nextStatus =
      overrides.status !== undefined ? overrides.status : statusFilter;
    const nextUnit = overrides.unit !== undefined ? overrides.unit : unitFilter;
    const nextTargetYear =
      overrides.targetYear !== undefined ? overrides.targetYear : targetYear;
    const nextShowRetired =
      overrides.showRetired !== undefined ? overrides.showRetired : showRetired;

    const sp = new URLSearchParams();
    if (nextQ) sp.set("q", nextQ);
    if (nextProject && nextProject !== "ALL") sp.set("project", nextProject);
    if (nextStatus && nextStatus !== "ALL") sp.set("status", nextStatus);
    if (nextUnit && nextUnit !== "ALL") sp.set("unit", nextUnit);
    if (nextTargetYear && nextTargetYear !== "ALL") {
      sp.set("targetYear", nextTargetYear);
    }
    if (!nextShowRetired) sp.set("showRetired", "0");
    return sp;
  };

  const applyLocalFilterChange = (
    overrides: Partial<{
      q: string;
      project: string;
      status: string;
      unit: string;
      targetYear: string;
      showRetired: boolean;
    }>,
  ) => {
    // Clear checklist selection when filter changes so preview/export never includes hidden rows
    setSelectedIds(new Set());
    const qs = buildCleanLocalParams(overrides).toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  const resetAllLocalFilters = (includeShowRetired = false) => {
    setSelectedIds(new Set());
    const sp = new URLSearchParams();
    if (!includeShowRetired && !showRetired) {
      sp.set("showRetired", "0");
    }
    const qs = sp.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  const visibleProjects = projects;

  const visibleSelectedIds = useMemo(
    () =>
      visibleProjects
        .filter((p) => selectedIds.has(p.id))
        .map((p) => p.id),
    [visibleProjects, selectedIds],
  );
  const allVisibleSelected =
    visibleProjects.length > 0 &&
    visibleSelectedIds.length === visibleProjects.length;

  const buildReviewQuery = (overrideIds?: string[]) => {
    const next = buildCleanLocalParams();
    const idsToUse = overrideIds ?? visibleSelectedIds;
    if (idsToUse.length > 0) {
      next.set("ids", idsToUse.join(","));
    }
    return next.toString();
  };

  const reviewHref = (() => {
    const qs = buildReviewQuery();
    return qs
      ? `/reports/print/usecase-review?${qs}`
      : "/reports/print/usecase-review";
  })();

  const exportExcelHref = (() => {
    const qs = buildReviewQuery();
    return qs
      ? `/api/export/usecase-review?${qs}`
      : "/api/export/usecase-review";
  })();

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(visibleProjects.map((p) => p.id)));
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const resetCreateForm = () => {
    setNewName("");
    setNewUnit("CTG");
    setNewPoUnit("");
    setNewStatus("DEVELOPMENT");
    setNewPriority("MEDIUM");
    setNewLeadId(sortedPics[0]?.id ?? "");
    setNewPicIdg("");
    setNewPicPmo("");
    setNewPicPm("");
    setNewPicUserName("");
    setNewPicUserContact("");
    setNewCrName("");
    setNewCrDate("");
    setNewRefCode("");
    setNewRefRaw("");
    setNewStartDate("");
    setNewEndDate("");
    setNewTargetDate("");
    setNewGoLiveDate("");
    setNewPkgVersion("");
    setNewSoftware("");
    setNewDesc("");
    setNewProgressNote("");
    setNewCostBefore("");
    setNewCostAfter("");
    setNewProdBefore("");
    setNewProdAfter("");
    setNewProcBefore("");
    setNewProcAfter("");
    setNewQualBefore("");
    setNewQualAfter("");
    setNewInterconns([]);
    setNewRefs([]);
  };

  const handleCreateProject = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLeadId) {
      toast.error("Select 1 primary PIC for this project");
      return;
    }
    const cleanRefs = newRefs.filter(
      (r) => r.folderName.trim().length > 0 && r.folderUrl.trim().length > 0,
    );
    const cleanInterconns = newInterconns
      .filter((ic) => ic.connectionName.trim().length > 0)
      .map((ic) => ({
        connectionName: ic.connectionName.trim(),
        ipAddress: ic.ipAddress.trim() || null,
      }));
    startTransition(async () => {
      const res = await createProjectAction({
        projectName: newName,
        businessUnit: newUnit || null,
        productOwnerUnit: newPoUnit || null,
        lifecycleStatus: newStatus,
        priority: newPriority,
        leadPicId: newLeadId,
        picIdgName: newPicIdg || null,
        picPmoName: newPicPmo || null,
        picPmName: newPicPm || null,
        picUserName: newPicUserName || null,
        picUserContact: newPicUserContact || null,
        crName: newCrName || null,
        crDate: newCrDate || null,
        projectRefCode: newRefCode || null,
        projectRefRaw: newRefRaw || null,
        startDate: newStartDate || null,
        endDate: newEndDate || null,
        targetGoLiveDate: newTargetDate || null,
        goLiveDate: newGoLiveDate || null,
        packageVersion: newPkgVersion || null,
        requiredSoftware: newSoftware || null,
        description: newDesc || null,
        progressNote: newProgressNote || null,
        costEfficiencyBefore: newCostBefore || null,
        costEfficiencyAfter: newCostAfter || null,
        productivityBefore: newProdBefore || null,
        productivityAfter: newProdAfter || null,
        processBefore: newProcBefore || null,
        processAfter: newProcAfter || null,
        qualityRiskBefore: newQualBefore || null,
        qualityRiskAfter: newQualAfter || null,
        interconnections: cleanInterconns,
        references: cleanRefs,
      });
      if (!res.ok) {
        toast.error(res.error ?? "Failed to create project");
        return;
      }
      toast.success("Project registered (1 Project — 1 PIC)");
      resetCreateForm();
      setCreateOpen(false);
    });
  };

  return (
    <div className="space-y-4">
      {/* Sticky Top Block: Row 1 = UsecaseFilterBar (flush below TopNavbar) + Row 2 = Title & Action Toolbar */}
      <div className="sticky -top-4 z-20 -mx-4 -mt-4 bg-background md:-top-6 md:-mx-6 md:-mt-6">
        <UsecaseFilterBar
          q={q}
          projectFilter={projectFilter}
          statusFilter={statusFilter}
          unitFilter={unitFilter}
          targetYear={targetYear}
          projectOptions={projectOptions}
          unitOptions={unitOptions}
          targetYearStats={targetYearStats}
          hasActiveFilter={hasActiveLocalFilter}
          onFilterChange={applyLocalFilterChange}
          onReset={() => resetAllLocalFilters(false)}
        />

        {/* 2. Page Title & Action Toolbar */}
        <div className="space-y-2.5 border-b bg-background px-4 py-3 md:px-6">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Manage Usecase</h1>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
              <span className="font-mono font-medium tabular-nums">
                {visibleProjects.length}
              </span>{" "}
              usecases
              {visibleSelectedIds.length > 0 && (
                <span>
                  {" "}
                  •{" "}
                  <strong className="font-mono text-[#00A39D]">
                    {visibleSelectedIds.length} terpilih
                  </strong>
                </span>
              )}{" "}
              • Centang untuk preview/ekspor terpadu atau klik nama usecase untuk detail (1 Usecase — 1 PIC — Banyak Task)
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={reviewHref}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#00A39D]/40 bg-[#00A39D]/10 px-3 text-xs font-medium text-[#006D68] hover:bg-[#00A39D]/20 dark:text-[#5eead4]"
              >
                <EyeIcon className="size-3.5" />
                {visibleSelectedIds.length > 0
                  ? `Preview Terpadu (${visibleSelectedIds.length})`
                  : `Preview Semua (${visibleProjects.length})`}
              </Link>
              <a
                href={exportExcelHref}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border bg-card px-3 text-xs font-medium hover:bg-muted"
              >
                <DownloadIcon className="size-3.5" />
                {visibleSelectedIds.length > 0
                  ? `Export Excel (${visibleSelectedIds.length})`
                  : "Export Excel (Filter)"}
              </a>
              <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={showRetired}
                  onChange={(e) =>
                    applyLocalFilterChange({ showRetired: e.target.checked })
                  }
                  className="rounded accent-[#00A39D]"
                />
                Show Retired
              </label>
            </div>

          {canCreateProject && (
          <div className="ml-auto shrink-0">
          <Dialog open={createOpen} onOpenChange={setCreateOpen}>
            <DialogTrigger render={<Button size="sm" />}>
              <PlusIcon className="size-4" />
              New Project
            </DialogTrigger>
            <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
              <form onSubmit={handleCreateProject} className="space-y-3 text-xs">
                <DialogHeader>
                  <DialogTitle>Register New RPA Project</DialogTitle>
                  <DialogDescription className="text-xs">
                    Project Name &amp; 1 Project PIC are required. Metadata, dates, and folder references are optional.
                  </DialogDescription>
                </DialogHeader>

                {/* Core Identification */}
                <div className="grid grid-cols-3 gap-2">
                  <div className="col-span-2">
                    <label className="mb-1 block font-medium">
                      Main Project / Process *
                    </label>
                    <Input
                      required
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder="e.g. Otomasi Rekonsiliasi QRIS..."
                      className="h-8 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium">
                      Project PIC (1 Owner) *
                    </label>
                    <select
                      required
                      value={newLeadId}
                      onChange={(e) => setNewLeadId(e.target.value)}
                      className="h-8 w-full rounded-lg border bg-background px-2 text-xs"
                    >
                      <option value="">Select 1 PIC...</option>
                      {sortedPics.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.fullName} ({p.team})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-4 gap-2">
                  <div>
                    <label className="mb-1 block font-medium">Status</label>
                    <select
                      value={newStatus}
                      onChange={(e) =>
                        setNewStatus(e.target.value as LifecycleStatus)
                      }
                      className="h-8 w-full rounded-lg border bg-background px-2 text-xs"
                    >
                      {(Object.keys(LIFECYCLE_META) as LifecycleStatus[]).map(
                        (st) => (
                          <option key={st} value={st}>
                            {LIFECYCLE_META[st].label}
                          </option>
                        ),
                      )}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block font-medium">Priority</label>
                    <select
                      value={newPriority}
                      onChange={(e) =>
                        setNewPriority(e.target.value as Priority)
                      }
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
                    <label className="mb-1 block font-medium">Business Unit</label>
                    <Input
                      value={newUnit}
                      onChange={(e) => setNewUnit(e.target.value)}
                      placeholder="CTG / DBO"
                      className="h-8 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium">
                      Product Owner Unit
                    </label>
                    <Input
                      value={newPoUnit}
                      onChange={(e) => setNewPoUnit(e.target.value)}
                      placeholder="Unit owner..."
                      className="h-8 text-xs"
                    />
                  </div>
                </div>

                {/* Stakeholders */}
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="mb-1 block font-medium">PIC IDG</label>
                    <Input
                      value={newPicIdg}
                      onChange={(e) => setNewPicIdg(e.target.value)}
                      className="h-8 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium">PIC PMO</label>
                    <Input
                      value={newPicPmo}
                      onChange={(e) => setNewPicPmo(e.target.value)}
                      className="h-8 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium">PIC PM</label>
                    <Input
                      value={newPicPm}
                      onChange={(e) => setNewPicPm(e.target.value)}
                      className="h-8 text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block font-medium">
                      PIC User Name
                    </label>
                    <Input
                      value={newPicUserName}
                      onChange={(e) => setNewPicUserName(e.target.value)}
                      placeholder="Business user full name"
                      className="h-8 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium">
                      PIC User Contact
                    </label>
                    <Input
                      value={newPicUserContact}
                      onChange={(e) => setNewPicUserContact(e.target.value)}
                      placeholder="Phone / Email / Ext"
                      className="h-8 text-xs"
                    />
                  </div>
                </div>

                {/* CR, Ref & Dates */}
                <div className="grid grid-cols-4 gap-2">
                  <div>
                    <label className="mb-1 block font-medium">CR Name</label>
                    <Input
                      value={newCrName}
                      onChange={(e) => setNewCrName(e.target.value)}
                      className="h-8 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium">CR Date</label>
                    <Input
                      type="date"
                      value={newCrDate}
                      onChange={(e) => setNewCrDate(e.target.value)}
                      className="h-8 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium">Ref Code</label>
                    <Input
                      value={newRefCode}
                      onChange={(e) => setNewRefCode(e.target.value)}
                      placeholder="INP-xxxx"
                      className="h-8 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium">
                      Package Version
                    </label>
                    <Input
                      value={newPkgVersion}
                      onChange={(e) => setNewPkgVersion(e.target.value)}
                      placeholder="1.0.0"
                      className="h-8 font-mono text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-4 gap-2">
                  <div>
                    <label className="mb-1 block font-medium">Start Date</label>
                    <Input
                      type="date"
                      value={newStartDate}
                      onChange={(e) => setNewStartDate(e.target.value)}
                      className="h-8 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium">End Date</label>
                    <Input
                      type="date"
                      value={newEndDate}
                      onChange={(e) => setNewEndDate(e.target.value)}
                      className="h-8 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium">
                      Target Go-Live
                    </label>
                    <Input
                      type="date"
                      value={newTargetDate}
                      onChange={(e) => setNewTargetDate(e.target.value)}
                      className="h-8 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium">
                      Actual Go-Live
                    </label>
                    <Input
                      type="date"
                      value={newGoLiveDate}
                      onChange={(e) => setNewGoLiveDate(e.target.value)}
                      className="h-8 font-mono text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block font-medium">
                      Project Ref Raw
                    </label>
                    <Input
                      value={newRefRaw}
                      onChange={(e) => setNewRefRaw(e.target.value)}
                      className="h-8 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium">
                      Required Software
                    </label>
                    <Input
                      value={newSoftware}
                      onChange={(e) => setNewSoftware(e.target.value)}
                      className="h-8 text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block font-medium">
                      Description / Scope
                    </label>
                    <Textarea
                      rows={2}
                      value={newDesc}
                      onChange={(e) => setNewDesc(e.target.value)}
                      className="text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium">
                      Progress Note
                    </label>
                    <Textarea
                      rows={2}
                      value={newProgressNote}
                      onChange={(e) => setNewProgressNote(e.target.value)}
                      className="text-xs"
                    />
                  </div>
                </div>

                {/* Optional Business Impact (Before & After) */}
                <div className="space-y-2 rounded-lg border bg-muted/20 p-2.5">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <TrendingUpIcon className="size-3.5 text-[#00A39D]" />
                    Business Impact (Before &amp; After — Optional)
                  </div>
                  <div className="space-y-2">
                    {(
                      [
                        {
                          label: "Cost Efficiency",
                          before: newCostBefore,
                          setBefore: setNewCostBefore,
                          after: newCostAfter,
                          setAfter: setNewCostAfter,
                        },
                        {
                          label: "Productivity",
                          before: newProdBefore,
                          setBefore: setNewProdBefore,
                          after: newProdAfter,
                          setAfter: setNewProdAfter,
                        },
                        {
                          label: "Process",
                          before: newProcBefore,
                          setBefore: setNewProcBefore,
                          after: newProcAfter,
                          setAfter: setNewProcAfter,
                        },
                        {
                          label: "Quality Risk",
                          before: newQualBefore,
                          setBefore: setNewQualBefore,
                          after: newQualAfter,
                          setAfter: setNewQualAfter,
                        },
                      ] as const
                    ).map((impact) => (
                      <div
                        key={impact.label}
                        className="rounded-md border bg-background p-2 space-y-1"
                      >
                        <div className="text-[11px] font-semibold">
                          {impact.label}
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="mb-0.5 block text-[10px] text-muted-foreground">
                              Before
                            </label>
                            <Textarea
                              rows={2}
                              value={impact.before}
                              onChange={(e) => impact.setBefore(e.target.value)}
                              placeholder={`Before (${impact.label})...`}
                              className="text-xs"
                            />
                          </div>
                          <div>
                            <label className="mb-0.5 block text-[10px] text-muted-foreground">
                              After
                            </label>
                            <Textarea
                              rows={2}
                              value={impact.after}
                              onChange={(e) => impact.setAfter(e.target.value)}
                              placeholder={`After (${impact.label})...`}
                              className="text-xs"
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Optional Multi-Interconnection Builder */}
                <div className="space-y-2 rounded-lg border bg-muted/20 p-2.5">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 font-semibold">
                      <NetworkIcon className="size-3.5 text-[#00A39D]" />
                      Interconnections (Optional, {newInterconns.length})
                    </span>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() =>
                        setNewInterconns((prev) => [
                          ...prev,
                          { connectionName: "", ipAddress: "" },
                        ])
                      }
                    >
                      <PlusIcon className="size-3" /> Add Connection
                    </Button>
                  </div>
                  {newInterconns.map((ic, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <Input
                        value={ic.connectionName}
                        onChange={(e) =>
                          setNewInterconns((prev) =>
                            prev.map((item, i) =>
                              i === idx
                                ? { ...item, connectionName: e.target.value }
                                : item,
                            ),
                          )
                        }
                        placeholder="Connection name (e.g. FTP, SMTP Email)"
                        className="h-7 flex-1 text-xs"
                      />
                      <Input
                        value={ic.ipAddress}
                        onChange={(e) =>
                          setNewInterconns((prev) =>
                            prev.map((item, i) =>
                              i === idx
                                ? { ...item, ipAddress: e.target.value }
                                : item,
                            ),
                          )
                        }
                        placeholder="IP / Host (optional, e.g. 10.0.17.45)"
                        className="h-7 flex-1 font-mono text-xs"
                      />
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        onClick={() =>
                          setNewInterconns((prev) =>
                            prev.filter((_, i) => i !== idx),
                          )
                        }
                        aria-label="Remove interconnection row"
                      >
                        <Trash2Icon className="size-3.5 text-rose-500" />
                      </Button>
                    </div>
                  ))}
                </div>

                {/* Optional Multi-Reference Builder */}
                <div className="space-y-2 rounded-lg border bg-muted/20 p-2.5">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 font-semibold">
                      <FolderPlusIcon className="size-3.5 text-[#00A39D]" />
                      Project Folder References (Optional, {newRefs.length})
                    </span>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() =>
                        setNewRefs((prev) => [
                          ...prev,
                          { folderName: "", folderUrl: "" },
                        ])
                      }
                    >
                      <PlusIcon className="size-3" /> Add Reference
                    </Button>
                  </div>
                  {newRefs.map((ref, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <Input
                        value={ref.folderName}
                        onChange={(e) =>
                          setNewRefs((prev) =>
                            prev.map((item, i) =>
                              i === idx
                                ? { ...item, folderName: e.target.value }
                                : item,
                            ),
                          )
                        }
                        placeholder="Folder name (e.g. BRD & UAT Docs)"
                        className="h-7 flex-1 text-xs"
                      />
                      <Input
                        value={ref.folderUrl}
                        onChange={(e) =>
                          setNewRefs((prev) =>
                            prev.map((item, i) =>
                              i === idx
                                ? { ...item, folderUrl: e.target.value }
                                : item,
                            ),
                          )
                        }
                        placeholder="https://drive.google.com/... or \\\\server\\share"
                        className="h-7 flex-1 font-mono text-xs"
                      />
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        onClick={() =>
                          setNewRefs((prev) => prev.filter((_, i) => i !== idx))
                        }
                        aria-label="Remove reference row"
                      >
                        <Trash2Icon className="size-3.5 text-rose-500" />
                      </Button>
                    </div>
                  ))}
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
          )}
          </div>
        </div>
      </div>

      {/* Compact Usecase Directory with Checklist Preview & Export */}
      <div className="overflow-hidden rounded-xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10 text-center">
                <input
                  type="checkbox"
                  aria-label="Select all visible usecases"
                  checked={allVisibleSelected}
                  onChange={toggleSelectAllVisible}
                  className="size-3.5 accent-[#00A39D]"
                />
              </TableHead>
              <TableHead className="min-w-0">Main Project / Process</TableHead>
              <TableHead className="w-[180px]">Business Unit</TableHead>
              <TableHead className="w-56 whitespace-nowrap">Status</TableHead>
              <TableHead className="w-44 text-right whitespace-nowrap">
                Actions
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visibleProjects.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={5}
                  className="py-10 text-center text-xs text-muted-foreground"
                >
                  <div className="flex flex-col items-center justify-center gap-2">
                    <span>No usecases match active filters.</span>
                    {hasAnyFilterOrRetiredHidden && (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => resetAllLocalFilters(true)}
                      >
                        Reset Filter
                      </Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              visibleProjects.map((p) => {
                const isChecked = selectedIds.has(p.id);
                const unitText = p.businessUnit?.trim() ?? "";
                const hasBusinessUnit =
                  unitText.length > 0 &&
                  !["-", "—", "–", "n/a", "na", "none", "null"].includes(
                    unitText.toLowerCase(),
                  );
                return (
                  <TableRow
                    key={p.id}
                    className={`group hover:bg-muted/40 ${isChecked ? "bg-[#00A39D]/5" : ""}`}
                  >
                    <TableCell className="py-2.5 text-center">
                      <input
                        type="checkbox"
                        aria-label={`Select ${p.projectName}`}
                        checked={isChecked}
                        onChange={() => toggleSelectOne(p.id)}
                        className="size-3.5 accent-[#00A39D]"
                      />
                    </TableCell>
                    <TableCell className="min-w-0 py-2.5 whitespace-normal">
                      <Link
                        href={`/projects/${p.id}`}
                        className="flex min-w-0 flex-wrap items-center gap-2 font-medium text-foreground hover:text-primary"
                      >
                        <span>{p.projectName}</span>
                        {isDevelopedByIdg(p.picIdgName) && (
                          <span className="inline-flex items-center rounded-md border border-slate-300/80 bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300">
                            {IDG_LABEL}
                          </span>
                        )}
                        {p.isUnregistered && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                            <AlertTriangleIcon className="size-2.5" /> Unregistered
                          </span>
                        )}
                        {p.recommendedStatus === "LIVE" &&
                          canEditProject(currentUser, p.leadPicId) && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              startTransition(async () => {
                                const res = await updateProjectAction({
                                  id: p.id,
                                  lifecycleStatus: "LIVE",
                                });
                                if (res.ok) toast.success("Project promoted to Live");
                              });
                            }}
                            className="inline-flex items-center gap-0.5 rounded bg-teal-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-teal-700 hover:bg-teal-500/25 dark:text-teal-300"
                          >
                            <SparklesIcon className="size-2.5" /> Promote to Live
                          </button>
                        )}
                      </Link>
                    </TableCell>

                    <TableCell className="w-[180px] py-2.5">
                      {hasBusinessUnit ? (
                        <span
                          title={unitText}
                          className="inline-block max-w-[164px] truncate rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 align-middle text-[11px] font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        >
                          {unitText}
                        </span>
                      ) : (
                        <span className="text-xs text-slate-400 dark:text-slate-500">
                          -
                        </span>
                      )}
                    </TableCell>

                    <TableCell className="py-2.5 whitespace-nowrap">
                      <LifecycleBadge status={p.lifecycleStatus} />
                    </TableCell>

                    <TableCell className="py-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <Link
                          href={`/reports/print/usecase-review?${buildReviewQuery([p.id])}`}
                          className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium text-muted-foreground transition hover:border-[#00A39D]/40 hover:text-[#00A39D]"
                        >
                          <EyeIcon className="size-3" />
                          Preview
                        </Link>
                        <Link
                          href={`/projects/${p.id}`}
                          className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium text-muted-foreground transition group-hover:border-primary/40 group-hover:text-primary"
                        >
                          Detail
                          <ArrowRightIcon className="size-3" />
                        </Link>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
