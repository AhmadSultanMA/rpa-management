"use client";

import { useMemo, useState, useTransition } from "react";
import { PicRole, PicTeam } from "@prisma/client";
import {
  AlertTriangleIcon,
  CheckCircle2Icon,
  PencilIcon,
  PlusIcon,
  PowerIcon,
  SearchIcon,
  Trash2Icon,
  UsersIcon,
} from "lucide-react";
import { toast } from "sonner";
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
  PicDeleteBlockers,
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
  };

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

                  return (
                    <TableRow
                      key={pic.id}
                      className={!pic.isActive ? "opacity-65" : undefined}
                    >
                      <TableCell className="py-2 text-xs">
                        <div className="font-semibold">{pic.fullName}</div>
                        <div className="font-mono text-[11px] text-muted-foreground">
                          {pic.email ?? "No email set"}
                        </div>
                      </TableCell>

                      <TableCell className="py-2 text-xs">
                        <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] font-medium">
                          {pic.team}
                        </span>{" "}
                        <span className="text-muted-foreground">{pic.role}</span>
                      </TableCell>

                      <TableCell className="py-2 text-xs">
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

                      <TableCell className="py-2 font-mono text-[11px] tabular-nums text-muted-foreground">
                        {totalRefs === 0 ? (
                          <span>0 relations</span>
                        ) : (
                          <span>
                            {pic.counts.tasks + pic.counts.baselineTasks} tasks •{" "}
                            {pic.counts.ledProjects} proj • {pic.counts.servers} srv
                          </span>
                        )}
                      </TableCell>

                      <TableCell className="py-2 text-right">
                        <div className="inline-flex items-center gap-1">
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
                            variant="outline"
                            disabled={isPending}
                            onClick={() => handleToggleActive(pic)}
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
                placeholder="e.g. Rizky Pratama"
              />
            </div>

            <div className="space-y-1 text-xs">
              <label className="font-medium">Email (Optional, Unique)</label>
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="rizky.pratama@bankbsi.co.id"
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
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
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
                <div className="space-y-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs">
                  <div className="font-semibold text-rose-700 dark:text-rose-300">
                    Deletion Blocked ({serverBlockers.total} active references):
                  </div>
                  <ul className="list-inside list-disc space-y-0.5 font-mono text-[11px] tabular-nums">
                    <li>Assigned To-Do Tasks: {serverBlockers.tasks}</li>
                    <li>Baseline Tasks: {serverBlockers.baselineTasks}</li>
                    <li>Master Projects (Lead PIC): {serverBlockers.ledProjects}</li>
                    <li>SDLC Timeline Phases: {serverBlockers.timelines}</li>
                    <li>Infrastructure Servers: {serverBlockers.servers}</li>
                  </ul>
                  <p className="text-[11px] text-muted-foreground">
                    Reassign these items first, or set this PIC to <strong>Inactive</strong> so historical records stay intact.
                  </p>
                </div>
              ) : (
                <p className="rounded-lg border bg-muted/30 p-3 text-xs">
                  <strong>{deleteTarget.fullName}</strong> has <strong>0</strong> linked tasks, projects, timelines, or servers and can be safely removed along with its {deleteTarget.aliasesCount} alias(es).
                </p>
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
                  disabled={isPending || (serverBlockers !== null && serverBlockers.total > 0)}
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
