"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { PicRole, PicTeam } from "@prisma/client";
import {
  AlertTriangleIcon,
  CheckCircle2Icon,
  ChevronRightIcon,
  Loader2Icon,
  PencilIcon,
  PlusIcon,
  PowerIcon,
  SearchIcon,
  Trash2Icon,
  UsersIcon,
} from "lucide-react";
import { toast } from "sonner";
import { LIFECYCLE_META, TASK_STATUS_META } from "@/lib/tokens";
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
import {
  createPicAction,
  deletePicAction,
  getPicDeleteReferencesAction,
  PicDeleteBlockers,
  PicDeleteReferencesDto,
  togglePicActiveAction,
  updatePicAction,
} from "@/server/actions/pic-actions";

export interface PicDirectoryItemDto {
  id: string;
  fullName: string;
  email: string | null;
  role: PicRole;
  team: PicTeam;
  isActive: boolean;
  aliasesCount: number;
  counts: {
    tasks: number;
    baselineTasks: number;
    ledProjects: number;
    timelines: number;
    servers: number;
  };
}

const PIC_ROLES: PicRole[] = [
  "DEVELOPER",
  "RPA_LEAD",
  "PMO",
  "PROJECT_MANAGER",
  "INFRA_ADMIN",
  "BUSINESS_USER",
  "VIEWER",
];

const PIC_TEAMS: PicTeam[] = ["ASP", "IDG", "BUSINESS", "PMO", "OTHER"];

export function PicDirectory({ pics }: { pics: PicDirectoryItemDto[] }) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTIVE" | "INACTIVE">("ALL");
  const [teamFilter, setTeamFilter] = useState<string>("ALL");
  const [isPending, startTransition] = useTransition();

  // Create / Edit modal state
  const [formOpen, setFormOpen] = useState(false);
  const [editingPic, setEditingPic] = useState<PicDirectoryItemDto | null>(null);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<PicRole>("DEVELOPER");
  const [team, setTeam] = useState<PicTeam>("ASP");

  // Delete confirmation modal state
  const [deleteTarget, setDeleteTarget] = useState<PicDirectoryItemDto | null>(null);
  const [serverBlockers, setServerBlockers] = useState<PicDeleteBlockers | null>(null);
  const [refDetails, setRefDetails] = useState<PicDeleteReferencesDto | null>(null);
  const [refLoading, setRefLoading] = useState(false);
  const [refError, setRefError] = useState<string | null>(null);
  const [expandedSections, setExpandedSections] = useState<Set<string>>(
    () => new Set(),
  );

  const openCreate = () => {
    setEditingPic(null);
    setFullName("");
    setEmail("");
    setRole("DEVELOPER");
    setTeam("ASP");
    setFormOpen(true);
  };

  const openEdit = (pic: PicDirectoryItemDto) => {
    setEditingPic(pic);
    setFullName(pic.fullName);
    setEmail(pic.email ?? "");
    setRole(pic.role);
    setTeam(pic.team);
    setFormOpen(true);
  };

  const openDelete = (pic: PicDirectoryItemDto) => {
    setDeleteTarget(pic);
    const total =
      pic.counts.tasks +
      pic.counts.baselineTasks +
      pic.counts.ledProjects +
      pic.counts.timelines +
      pic.counts.servers;
    setServerBlockers({
      ...pic.counts,
      total,
    });
    setRefDetails(null);
    setRefError(null);
    setExpandedSections(new Set());
    setRefLoading(true);
    void getPicDeleteReferencesAction(pic.id)
      .then((res) => {
        if (!res.ok || !res.data) {
          setRefError(res.error ?? "Gagal memuat detail relasi PIC.");
          return;
        }
        setRefDetails(res.data);
        setServerBlockers(res.data.blockers);
      })
      .catch(() => {
        setRefError("Gagal memuat detail relasi PIC.");
      })
      .finally(() => {
        setRefLoading(false);
      });
  };

  const toggleExpandSection = (key: string) => {
    setExpandedSections((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const groupedTimelines = useMemo(() => {
    if (!refDetails) return [];
    const map = new Map<
      string,
      {
        projectId: string;
        projectCode: string;
        projectName: string;
        phases: string[];
      }
    >();
    for (const tl of refDetails.timelines) {
      const existing = map.get(tl.project.id);
      if (existing) {
        if (!existing.phases.includes(tl.phase)) existing.phases.push(tl.phase);
      } else {
        map.set(tl.project.id, {
          projectId: tl.project.id,
          projectCode: tl.project.projectCode,
          projectName: tl.project.projectName,
          phases: [tl.phase],
        });
      }
    }
    return Array.from(map.values());
  }, [refDetails]);

  const filteredPics = useMemo(() => {
    const q = search.trim().toLowerCase();
    return pics.filter((p) => {
      if (statusFilter === "ACTIVE" && !p.isActive) return false;
      if (statusFilter === "INACTIVE" && p.isActive) return false;
      if (teamFilter !== "ALL" && p.team !== teamFilter) return false;
      if (q) {
        const hay = `${p.fullName} ${p.email ?? ""} ${p.role} ${p.team}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [pics, search, statusFilter, teamFilter]);

  const activeCount = pics.filter((p) => p.isActive).length;

  const handleSubmitForm = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      if (editingPic) {
        const res = await updatePicAction({
          id: editingPic.id,
          fullName,
          email: email || null,
          role,
          team,
        });
        if (!res.ok) {
          toast.error(res.error ?? "Failed to update PIC");
          return;
        }
        toast.success(`PIC "${fullName}" updated`);
      } else {
        const res = await createPicAction({
          fullName,
          email: email || null,
          role,
          team,
          isActive: true,
        });
        if (!res.ok) {
          toast.error(res.error ?? "Failed to create PIC");
          return;
        }
        toast.success(`PIC "${fullName}" added to directory`);
      }
      setFormOpen(false);
    });
  };

  const handleToggleActive = (pic: PicDirectoryItemDto) => {
    startTransition(async () => {
      const next = !pic.isActive;
      const res = await togglePicActiveAction({ id: pic.id, isActive: next });
      if (!res.ok) {
        toast.error(res.error ?? "Could not change PIC status");
        return;
      }
      toast.success(
        next
          ? `"${pic.fullName}" re-activated`
          : `"${pic.fullName}" set to Inactive (historical records preserved)`,
      );
    });
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    startTransition(async () => {
      const res = await deletePicAction({ id: deleteTarget.id });
      if (!res.ok) {
        if (res.data?.blockers) {
          setServerBlockers(res.data.blockers);
        }
        toast.error(res.error ?? "PIC deletion blocked due to active relations");
        return;
      }
      toast.success(`PIC "${deleteTarget.fullName}" permanently deleted`);
      setDeleteTarget(null);
      setServerBlockers(null);
    });
  };

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2 text-base font-semibold">
              <UsersIcon className="size-4 text-emerald-600 dark:text-emerald-400" />
              PIC Directory ({activeCount} Active / {pics.length} Total)
            </CardTitle>
            <CardDescription className="text-xs">
              Manage canonical RPA developers, PMO, project leads &amp; infrastructure PICs. Inactive PICs remain intact on historical tasks, projects &amp; audit logs.
            </CardDescription>
          </div>
          <Button size="sm" onClick={openCreate}>
            <PlusIcon className="size-4" />
            Add PIC
          </Button>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <div className="relative min-w-52 flex-1">
            <SearchIcon className="pointer-events-none absolute top-2 left-2.5 size-3.5 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, email, role..."
              className="h-8 pl-8 text-xs"
            />
          </div>

          <div className="inline-flex rounded-lg border bg-muted/40 p-0.5">
            {(["ALL", "ACTIVE", "INACTIVE"] as const).map((st) => (
              <Button
                key={st}
                size="xs"
                variant={statusFilter === st ? "default" : "ghost"}
                onClick={() => setStatusFilter(st)}
              >
                {st === "ALL" ? "All" : st === "ACTIVE" ? "Active" : "Inactive"}
              </Button>
            ))}
          </div>

          <select
            aria-label="Filter PIC team"
            value={teamFilter}
            onChange={(e) => setTeamFilter(e.target.value)}
            className="h-8 rounded-lg border bg-background px-2 text-xs"
          >
            <option value="ALL">All Teams</option>
            {PIC_TEAMS.map((tm) => (
              <option key={tm} value={tm}>
                {tm}
              </option>
            ))}
          </select>
        </div>
      </CardHeader>

      <CardContent>
        <div className="overflow-hidden rounded-xl border bg-background">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-xs">Full Name &amp; Email</TableHead>
                <TableHead className="text-xs">Role &amp; Team</TableHead>
                <TableHead className="text-xs">Status</TableHead>
                <TableHead className="text-xs">Linked Records</TableHead>
                <TableHead className="text-right text-xs">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredPics.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={5}
                    className="py-8 text-center text-xs text-muted-foreground"
                  >
                    No PICs match the current filter.
                  </TableCell>
                </TableRow>
              ) : (
                filteredPics.map((pic) => {
                  const totalRefs =
                    pic.counts.tasks +
                    pic.counts.baselineTasks +
                    pic.counts.ledProjects +
                    pic.counts.timelines +
                    pic.counts.servers;

                  const mutedCls = !pic.isActive ? "opacity-65" : "";
                  return (
                    <TableRow key={pic.id}>
                      <TableCell className={`py-2 text-xs ${mutedCls}`}>
                        <div className="font-semibold">{pic.fullName}</div>
                        <div className="font-mono text-[11px] text-muted-foreground">
                          {pic.email ?? "No email set"}
                        </div>
                      </TableCell>

                      <TableCell className={`py-2 text-xs ${mutedCls}`}>
                        <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] font-medium">
                          {pic.team}
                        </span>{" "}
                        <span className="text-muted-foreground">{pic.role}</span>
                      </TableCell>

                      <TableCell className={`py-2 text-xs ${mutedCls}`}>
                        {pic.isActive ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                            <CheckCircle2Icon className="size-3" />
                            Active
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-slate-500/15 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:text-slate-400">
                            Inactive
                          </span>
                        )}
                      </TableCell>

                      <TableCell
                        className={`py-2 font-mono text-[11px] tabular-nums text-muted-foreground ${mutedCls}`}
                      >
                        {totalRefs === 0 ? (
                          <span>0 relations</span>
                        ) : (
                          <span>
                            {pic.counts.tasks + pic.counts.baselineTasks} tasks •{" "}
                            {pic.counts.ledProjects} proj • {pic.counts.servers} srv
                          </span>
                        )}
                      </TableCell>

                      <TableCell className="py-2 text-right opacity-100">
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            size="xs"
                            variant="outline"
                            disabled={isPending}
                            onClick={() => openEdit(pic)}
                          >
                            <PencilIcon className="size-3" />
                            Edit
                          </Button>
                          <Button
                            size="xs"
                            disabled={isPending}
                            onClick={() => handleToggleActive(pic)}
                            className={
                              pic.isActive
                                ? "w-[108px] justify-center border border-rose-600 bg-rose-600 text-white hover:bg-rose-700 active:bg-rose-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 dark:border-rose-500 dark:bg-rose-600 dark:hover:bg-rose-500"
                                : "w-[108px] justify-center border border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700 active:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 dark:border-emerald-500 dark:bg-emerald-600 dark:hover:bg-emerald-500"
                            }
                          >
                            <PowerIcon className="size-3" />
                            {pic.isActive ? "Deactivate" : "Activate"}
                          </Button>
                          <Button
                            size="icon-xs"
                            variant="ghost"
                            disabled={isPending}
                            onClick={() => openDelete(pic)}
                            aria-label={`Delete ${pic.fullName}`}
                          >
                            <Trash2Icon className="size-3.5 text-muted-foreground hover:text-rose-600" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
      </CardContent>

      {/* Add / Edit PIC Modal */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={handleSubmitForm} className="space-y-3">
            <DialogHeader>
              <DialogTitle>
                {editingPic ? `Edit PIC — ${editingPic.fullName}` : "Add New PIC"}
              </DialogTitle>
              <DialogDescription className="text-xs">
                Changes are recorded in SyncAuditLog and protected against Excel re-import overwrites.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-1 text-xs">
              <label className="font-medium">Full Name *</label>
              <Input
                required
                minLength={2}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. Irza"
              />
            </div>

            <div className="space-y-1 text-xs">
              <label className="font-medium">Email (Optional, Unique)</label>
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="irza@bankbsi.co.id"
              />
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <label className="mb-1 block font-medium">Role</label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as PicRole)}
                  className="h-8 w-full rounded-lg border bg-background px-2 text-xs"
                >
                  {PIC_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block font-medium">Team</label>
                <select
                  value={team}
                  onChange={(e) => setTeam(e.target.value as PicTeam)}
                  className="h-8 w-full rounded-lg border bg-background px-2 text-xs"
                >
                  {PIC_TEAMS.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setFormOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={isPending}>
                {editingPic ? "Save Changes" : "Create PIC"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Conditional Permanent Delete Dialog */}
      <Dialog
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteTarget(null);
            setServerBlockers(null);
            setRefDetails(null);
            setRefError(null);
            setExpandedSections(new Set());
          }
        }}
      >
        <DialogContent
          className={
            serverBlockers && serverBlockers.total > 0
              ? "sm:max-w-xl"
              : "sm:max-w-md"
          }
        >
          {deleteTarget && (
            <div className="space-y-3">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
                  <AlertTriangleIcon className="size-4 text-rose-500" />
                  Permanent Delete — {deleteTarget.fullName}
                </DialogTitle>
                <DialogDescription className="text-xs">
                  Permanent deletion is only permitted when a PIC has zero linked records across projects, tasks, timelines, and servers.
                </DialogDescription>
              </DialogHeader>

              {serverBlockers && serverBlockers.total > 0 ? (
                <div className="space-y-2.5 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs">
                  <div className="font-semibold text-rose-700 dark:text-rose-300">
                    Deletion Blocked ({serverBlockers.total} active references):
                  </div>

                  {refLoading ? (
                    <div className="flex items-center gap-2 py-2 text-[11px] text-muted-foreground">
                      <Loader2Icon className="size-3.5 animate-spin" />
                      Memuat detail relasi...
                    </div>
                  ) : refError ? (
                    <div className="rounded border border-rose-500/40 bg-background/80 px-2.5 py-2 text-[11px] text-rose-700 dark:text-rose-300">
                      {refError}
                    </div>
                  ) : null}

                  <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                    {/* 1. Assigned To-Do Tasks */}
                    <div>
                      <div className="font-mono text-[11px] font-medium tabular-nums">
                        • Assigned To-Do Tasks: {serverBlockers.tasks}
                      </div>
                      {refDetails && refDetails.tasks.length > 0 && (() => {
                        const isExpanded = expandedSections.has("tasks");
                        const items = isExpanded
                          ? refDetails.tasks
                          : refDetails.tasks.slice(0, 10);
                        return (
                          <div className="mt-1 ml-3 space-y-1 border-l border-rose-500/25 pl-2.5">
                            {items.map((t) => (
                              <Link
                                key={t.id}
                                href={`/projects/${t.project.id}`}
                                className="flex items-start justify-between gap-2 rounded-md border border-border/60 bg-background/80 px-2 py-1 text-[11px] transition hover:border-[#00A39D]/50 hover:bg-background"
                              >
                                <span className="min-w-0">
                                  <span className="font-medium text-foreground">
                                    {t.taskTitle}
                                  </span>
                                  <span className="block truncate font-mono text-[10px] text-muted-foreground">
                                    {t.project.projectCode} · {t.project.projectName}
                                  </span>
                                </span>
                                <span className="flex shrink-0 items-center gap-1">
                                  <span
                                    className={`rounded-full border px-1.5 py-0.5 text-[10px] leading-none ${TASK_STATUS_META[t.status]?.badgeClass ?? ""}`}
                                  >
                                    {TASK_STATUS_META[t.status]?.label ?? t.status}
                                  </span>
                                  <ChevronRightIcon className="size-3 text-muted-foreground" />
                                </span>
                              </Link>
                            ))}
                            {refDetails.tasks.length > 10 && (
                              <button
                                type="button"
                                onClick={() => toggleExpandSection("tasks")}
                                className="text-[11px] font-medium text-[#00A39D] hover:underline"
                              >
                                {isExpanded
                                  ? "Tampilkan ringkas"
                                  : `Lihat semua (${refDetails.tasks.length})`}
                              </button>
                            )}
                          </div>
                        );
                      })()}
                    </div>

                    {/* 2. Baseline Tasks */}
                    <div>
                      <div className="font-mono text-[11px] font-medium tabular-nums">
                        • Baseline Tasks: {serverBlockers.baselineTasks}
                      </div>
                      {refDetails && refDetails.baselineTasks.length > 0 && (() => {
                        const isExpanded = expandedSections.has("baselineTasks");
                        const items = isExpanded
                          ? refDetails.baselineTasks
                          : refDetails.baselineTasks.slice(0, 10);
                        return (
                          <div className="mt-1 ml-3 space-y-1 border-l border-rose-500/25 pl-2.5">
                            {items.map((t) => (
                              <Link
                                key={t.id}
                                href={`/projects/${t.project.id}`}
                                className="flex items-start justify-between gap-2 rounded-md border border-border/60 bg-background/80 px-2 py-1 text-[11px] transition hover:border-[#00A39D]/50 hover:bg-background"
                              >
                                <span className="min-w-0">
                                  <span className="font-medium text-foreground">
                                    {t.taskTitle}
                                  </span>
                                  <span className="block truncate font-mono text-[10px] text-muted-foreground">
                                    {t.project.projectCode} · {t.project.projectName}
                                  </span>
                                </span>
                                <span className="flex shrink-0 items-center gap-1">
                                  <span
                                    className={`rounded-full border px-1.5 py-0.5 text-[10px] leading-none ${TASK_STATUS_META[t.status]?.badgeClass ?? ""}`}
                                  >
                                    {TASK_STATUS_META[t.status]?.label ?? t.status}
                                  </span>
                                  <ChevronRightIcon className="size-3 text-muted-foreground" />
                                </span>
                              </Link>
                            ))}
                            {refDetails.baselineTasks.length > 10 && (
                              <button
                                type="button"
                                onClick={() => toggleExpandSection("baselineTasks")}
                                className="text-[11px] font-medium text-[#00A39D] hover:underline"
                              >
                                {isExpanded
                                  ? "Tampilkan ringkas"
                                  : `Lihat semua (${refDetails.baselineTasks.length})`}
                              </button>
                            )}
                          </div>
                        );
                      })()}
                    </div>

                    {/* 3. Manage Usecases (PIC Dev) */}
                    <div>
                      <div className="font-mono text-[11px] font-medium tabular-nums">
                        • Manage Usecases (PIC Dev): {serverBlockers.ledProjects}
                      </div>
                      {refDetails && refDetails.ledProjects.length > 0 && (() => {
                        const isExpanded = expandedSections.has("ledProjects");
                        const items = isExpanded
                          ? refDetails.ledProjects
                          : refDetails.ledProjects.slice(0, 10);
                        return (
                          <div className="mt-1 ml-3 space-y-1 border-l border-rose-500/25 pl-2.5">
                            {items.map((p) => (
                              <Link
                                key={p.id}
                                href={`/projects/${p.id}`}
                                className="flex items-center justify-between gap-2 rounded-md border border-border/60 bg-background/80 px-2 py-1 text-[11px] transition hover:border-[#00A39D]/50 hover:bg-background"
                              >
                                <span className="min-w-0 truncate">
                                  <span className="font-mono font-semibold text-foreground">
                                    {p.projectCode}
                                  </span>{" "}
                                  · <span className="text-foreground">{p.projectName}</span>
                                </span>
                                <span className="flex shrink-0 items-center gap-1">
                                  <span
                                    className={`rounded-full border px-1.5 py-0.5 text-[10px] leading-none ${LIFECYCLE_META[p.lifecycleStatus]?.badgeClass ?? ""}`}
                                  >
                                    {LIFECYCLE_META[p.lifecycleStatus]?.label ?? p.lifecycleStatus}
                                  </span>
                                  <ChevronRightIcon className="size-3 text-muted-foreground" />
                                </span>
                              </Link>
                            ))}
                            {refDetails.ledProjects.length > 10 && (
                              <button
                                type="button"
                                onClick={() => toggleExpandSection("ledProjects")}
                                className="text-[11px] font-medium text-[#00A39D] hover:underline"
                              >
                                {isExpanded
                                  ? "Tampilkan ringkas"
                                  : `Lihat semua (${refDetails.ledProjects.length})`}
                              </button>
                            )}
                          </div>
                        );
                      })()}
                    </div>

                    {/* 4. SDLC Timeline Phases (grouped by project.id) */}
                    <div>
                      <div className="font-mono text-[11px] font-medium tabular-nums">
                        • SDLC Timeline Phases: {serverBlockers.timelines}
                      </div>
                      {groupedTimelines.length > 0 && (() => {
                        const isExpanded = expandedSections.has("timelines");
                        const items = isExpanded
                          ? groupedTimelines
                          : groupedTimelines.slice(0, 10);
                        return (
                          <div className="mt-1 ml-3 space-y-1 border-l border-rose-500/25 pl-2.5">
                            {items.map((g) => (
                              <Link
                                key={g.projectId}
                                href={`/projects/${g.projectId}`}
                                className="flex items-start justify-between gap-2 rounded-md border border-border/60 bg-background/80 px-2 py-1 text-[11px] transition hover:border-[#00A39D]/50 hover:bg-background"
                              >
                                <span className="min-w-0">
                                  <span className="block truncate">
                                    <span className="font-mono font-semibold text-foreground">
                                      {g.projectCode}
                                    </span>{" "}
                                    · <span className="text-foreground">{g.projectName}</span>
                                  </span>
                                  <span className="mt-0.5 block font-mono text-[10px] text-muted-foreground">
                                    {g.phases.join(", ")}
                                  </span>
                                </span>
                                <ChevronRightIcon className="mt-0.5 size-3 shrink-0 text-muted-foreground" />
                              </Link>
                            ))}
                            {groupedTimelines.length > 10 && (
                              <button
                                type="button"
                                onClick={() => toggleExpandSection("timelines")}
                                className="text-[11px] font-medium text-[#00A39D] hover:underline"
                              >
                                {isExpanded
                                  ? "Tampilkan ringkas"
                                  : `Lihat semua (${groupedTimelines.length} projects)`}
                              </button>
                            )}
                          </div>
                        );
                      })()}
                    </div>

                    {/* 5. Infrastructure Servers */}
                    <div>
                      <div className="font-mono text-[11px] font-medium tabular-nums">
                        • Infrastructure Servers: {serverBlockers.servers}
                      </div>
                      {refDetails && refDetails.servers.length > 0 && (() => {
                        const isExpanded = expandedSections.has("servers");
                        const items = isExpanded
                          ? refDetails.servers
                          : refDetails.servers.slice(0, 10);
                        return (
                          <div className="mt-1 ml-3 space-y-1 border-l border-rose-500/25 pl-2.5">
                            {items.map((s) => (
                              <Link
                                key={s.id}
                                href="/infrastructure?tab=servers"
                                className="flex items-center justify-between gap-2 rounded-md border border-border/60 bg-background/80 px-2 py-1 text-[11px] transition hover:border-[#00A39D]/50 hover:bg-background"
                              >
                                <span className="min-w-0 truncate">
                                  <span className="font-medium text-foreground">
                                    {s.displayName}
                                  </span>{" "}
                                  ·{" "}
                                  <span className="font-mono text-muted-foreground">
                                    {s.ipAddress || s.hostname}
                                  </span>
                                </span>
                                <ChevronRightIcon className="size-3 shrink-0 text-muted-foreground" />
                              </Link>
                            ))}
                            {refDetails.servers.length > 10 && (
                              <button
                                type="button"
                                onClick={() => toggleExpandSection("servers")}
                                className="text-[11px] font-medium text-[#00A39D] hover:underline"
                              >
                                {isExpanded
                                  ? "Tampilkan ringkas"
                                  : `Lihat semua (${refDetails.servers.length})`}
                              </button>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                  </div>

                  {refDetails?.linkedUser && (
                    <div className="rounded border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-800 dark:text-amber-300">
                      Info: PIC ini juga terhubung ke akun login{" "}
                      <span className="font-mono font-semibold">
                        @{refDetails.linkedUser.username}
                      </span>{" "}
                      ({refDetails.linkedUser.role}).
                    </div>
                  )}

                  <p className="text-[11px] text-muted-foreground">
                    Reassign these items first, or set this PIC to <strong>Inactive</strong> so historical records stay intact.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {refError && (
                    <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-700 dark:text-rose-300">
                      {refError}
                    </div>
                  )}
                  <p className="rounded-lg border bg-muted/30 p-3 text-xs">
                    <strong>{deleteTarget.fullName}</strong> has <strong>0</strong> linked tasks, projects, timelines, or servers and can be safely removed along with its {deleteTarget.aliasesCount} alias(es).
                  </p>
                  {refDetails?.linkedUser && (
                    <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-300">
                      Info: PIC ini terhubung ke akun login{" "}
                      <span className="font-mono font-semibold">
                        @{refDetails.linkedUser.username}
                      </span>{" "}
                      ({refDetails.linkedUser.role}). Tautan <code>picId</code> pada akun akan otomatis menjadi <code>null</code> jika dihapus.
                    </div>
                  )}
                </div>
              )}

              <DialogFooter className="gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setDeleteTarget(null)}
                >
                  Cancel
                </Button>
                {serverBlockers && serverBlockers.total > 0 && deleteTarget.isActive && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={isPending}
                    onClick={() => {
                      handleToggleActive(deleteTarget);
                      setDeleteTarget(null);
                    }}
                  >
                    Deactivate Instead
                  </Button>
                )}
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={
                    isPending ||
                    refLoading ||
                    !!refError ||
                    (serverBlockers !== null && serverBlockers.total > 0)
                  }
                  onClick={handleConfirmDelete}
                >
                  Delete Permanently
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </Card>
  );
}
