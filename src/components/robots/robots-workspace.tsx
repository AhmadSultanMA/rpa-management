"use client";

import { useState, useTransition } from "react";
import {
  BotStatus,
  Environment,
  LifecycleStatus,
  ScheduleFreq,
} from "@prisma/client";
import {
  AlertTriangleIcon,
  PlusIcon,
  ShieldAlertIcon,
  Trash2Icon,
} from "lucide-react";
import { toast } from "sonner";
import { DayMatrix } from "@/components/robots/day-matrix";
import { BotStatusBadge, LifecycleBadge } from "@/components/status-badge";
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
import { formatMinuteWib } from "@/lib/format";
import { BOT_STATUS_META, ENV_LABELS } from "@/lib/tokens";
import {
  deleteRobotAction,
  updateRobotStatusAction,
  upsertRobotAction,
} from "@/server/actions/robot-actions";
import type { ScheduleCollision } from "@/server/domain/capacity-guard/collision";

export interface RobotRowDto {
  id: string;
  robotName: string;
  projectId: string;
  projectCode: string;
  projectName: string;
  projectStatus: LifecycleStatus;
  serverId: string | null;
  serverDisplayName: string | null;
  serverHostname: string | null;
  serverIp: string | null;
  serverEnv: Environment | null;
  scheduleFrequency: ScheduleFreq;
  scheduleText: string | null;
  activeDays: string[];
  durationMinutes: number;
  durationIsDefault: boolean;
  operationalStatus: BotStatus;
  runSlots: number[];
  needsReview: boolean;
}

export interface EligibleServerDto {
  id: string;
  displayName: string;
  hostname: string;
  ipAddress: string;
  environment: Environment;
}

export function RobotsWorkspace({
  robots,
  eligibleServers,
  projects,
  liveCollisions,
  whatIfCollisions,
}: {
  robots: RobotRowDto[];
  eligibleServers: EligibleServerDto[];
  projects: Array<{
    id: string;
    projectCode: string;
    projectName: string;
    lifecycleStatus: LifecycleStatus;
  }>;
  liveCollisions: ScheduleCollision[];
  whatIfCollisions: ScheduleCollision[];
}) {
  const [collisionMode, setCollisionMode] = useState<"LIVE" | "WHAT_IF">("LIVE");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [isPending, startTransition] = useTransition();

  // Form state
  const [robotName, setRobotName] = useState("");
  const [projectId, setProjectId] = useState(projects[0]?.id ?? "");
  const [serverId, setServerId] = useState(eligibleServers[0]?.id ?? "");
  const [freq, setFreq] = useState<ScheduleFreq>("DAILY");
  const [timesCsv, setTimesCsv] = useState("08:00, 14:00");
  const [durationMin, setDurationMin] = useState(30);
  const [opStatus, setOpStatus] = useState<BotStatus>("ACTIVE");
  const [overrideCollision, setOverrideCollision] = useState(false);

  const displayedCollisions =
    collisionMode === "LIVE" ? liveCollisions : whatIfCollisions;

  const collidingRobotIds = new Set<string>();
  for (const c of displayedCollisions) {
    collidingRobotIds.add(c.robotAId);
    collidingRobotIds.add(c.robotBId);
  }

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await upsertRobotAction({
        robotName,
        projectId,
        serverId,
        scheduleFrequency: freq,
        startTimesCsv: timesCsv,
        durationMinutes: durationMin,
        operationalStatus: opStatus,
        allowCollisionOverride: overrideCollision,
      });
      if (!res.ok) {
        toast.error(res.error ?? "Scheduler validation rejected");
        return;
      }
      toast.success("Bot scheduler registered");
      setRobotName("");
      setOverrideCollision(false);
      setDialogOpen(false);
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Bot Scheduler &amp; Operations (Manage Robot)
          </h1>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            <span className="font-mono font-medium tabular-nums">{robots.length}</span> bot jobs • Capacity Guard enforces Environment Isolation &amp; +5m IP Collision Checks
          </p>
        </div>

        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogTrigger render={<Button size="sm" />}>
            <PlusIcon className="size-4" />
            Register Bot Job
          </DialogTrigger>
          <DialogContent className="sm:max-w-lg">
            <form onSubmit={handleCreate} className="space-y-3">
              <DialogHeader>
                <DialogTitle>Register Bot Job &amp; Schedule</DialogTitle>
                <DialogDescription className="text-xs">
                  Only Active servers with valid (non-expired) licenses are selectable. Live projects require Production servers.
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-1 text-xs">
                <label className="font-medium">Job / Process Name *</label>
                <Input
                  required
                  value={robotName}
                  onChange={(e) => setRobotName(e.target.value)}
                  placeholder="e.g. Otomasi Rekonsiliasi ..."
                />
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <label className="mb-1 block font-medium">Master Project *</label>
                  <select
                    value={projectId}
                    onChange={(e) => setProjectId(e.target.value)}
                    className="h-8 w-full rounded-lg border bg-background px-2 text-xs"
                  >
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.projectCode} — {p.projectName} ({p.lifecycleStatus})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-medium">
                    Target Active Server ({eligibleServers.length}) *
                  </label>
                  <select
                    value={serverId}
                    onChange={(e) => setServerId(e.target.value)}
                    className="h-8 w-full rounded-lg border bg-background px-2 text-xs"
                  >
                    {eligibleServers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.displayName} — {s.ipAddress} ({ENV_LABELS[s.environment]})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 text-xs">
                <div>
                  <label className="mb-1 block font-medium">Frequency</label>
                  <select
                    value={freq}
                    onChange={(e) => setFreq(e.target.value as ScheduleFreq)}
                    className="h-8 w-full rounded-lg border bg-background px-2 text-xs"
                  >
                    <option value="DAILY">DAILY</option>
                    <option value="WEEKLY">WEEKLY</option>
                    <option value="MONTHLY">MONTHLY</option>
                    <option value="INTERVAL">INTERVAL</option>
                    <option value="EVENT_TRIGGERED">EVENT_TRIGGERED</option>
                    <option value="ON_DEMAND">ON_DEMAND</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-medium">
                    Start Times (WIB)
                  </label>
                  <Input
                    value={timesCsv}
                    onChange={(e) => setTimesCsv(e.target.value)}
                    placeholder="08:00, 14:00"
                    className="h-8 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium">
                    Duration (min)
                  </label>
                  <Input
                    type="number"
                    min={1}
                    max={1440}
                    value={durationMin}
                    onChange={(e) => setDurationMin(Number(e.target.value))}
                    className="h-8 text-xs"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 text-xs">
                <select
                  value={opStatus}
                  onChange={(e) => setOpStatus(e.target.value as BotStatus)}
                  className="h-8 rounded-lg border bg-background px-2 text-xs"
                >
                  {(Object.keys(BOT_STATUS_META) as BotStatus[]).map((st) => (
                    <option key={st} value={st}>
                      {BOT_STATUS_META[st].label}
                    </option>
                  ))}
                </select>

                <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={overrideCollision}
                    onChange={(e) => setOverrideCollision(e.target.checked)}
                  />
                  Force save if schedule collides
                </label>
              </div>

              <DialogFooter>
                <Button type="submit" size="sm" disabled={isPending}>
                  Validate &amp; Save Scheduler
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      {/* Collision Guard Panel */}
      <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-rose-700 dark:text-rose-300">
            <ShieldAlertIcon className="size-4" />
            <span>
              IP Schedule Collision Detector ({displayedCollisions.length} overlaps)
            </span>
          </div>
          <div className="inline-flex rounded-lg border bg-background p-0.5">
            <Button
              size="xs"
              variant={collisionMode === "LIVE" ? "default" : "ghost"}
              onClick={() => setCollisionMode("LIVE")}
            >
              Live Active ({liveCollisions.length})
            </Button>
            <Button
              size="xs"
              variant={collisionMode === "WHAT_IF" ? "default" : "ghost"}
              onClick={() => setCollisionMode("WHAT_IF")}
            >
              What-If incl. Planned ({whatIfCollisions.length})
            </Button>
          </div>
        </div>

        {displayedCollisions.length > 0 && (
          <div className="mt-2.5 grid gap-2 md:grid-cols-2">
            {displayedCollisions.map((c, idx) => (
              <div
                key={idx}
                className="rounded-lg border border-rose-500/25 bg-background/90 p-2 text-xs"
              >
                <span className="font-mono font-semibold text-rose-600 dark:text-rose-400">
                  {c.serverIp}
                </span>{" "}
                — {c.summary.replace(`${c.serverIp}: `, "")}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 24-Hour WIB Scheduler Matrix per Server IP */}
      <DayMatrix
        robots={robots.map((r) => ({
          id: r.id,
          robotName: r.robotName,
          serverId: r.serverId,
          serverIp: r.serverIp,
          serverHostname: r.serverHostname,
          serverDisplayName: r.serverDisplayName,
          operationalStatus: r.operationalStatus,
          scheduleFrequency: r.scheduleFrequency,
          activeDays: r.activeDays,
          durationMinutes: r.durationMinutes,
          runSlots: r.runSlots,
          scheduleText: r.scheduleText,
        }))}
        mode={collisionMode}
      />

      {/* Jobs Table */}
      <div className="overflow-hidden rounded-xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="text-xs">Server / IP</TableHead>
              <TableHead className="text-xs">Bot Job &amp; Master Project</TableHead>
              <TableHead className="text-xs">Frequency &amp; Slots (WIB)</TableHead>
              <TableHead className="text-xs">Duration</TableHead>
              <TableHead className="text-xs">Operational Status</TableHead>
              <TableHead className="w-10 text-xs" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {robots.map((r) => {
              const hasCollision = collidingRobotIds.has(r.id);
              return (
                <TableRow
                  key={r.id}
                  className={hasCollision ? "bg-rose-500/5" : undefined}
                >
                  <TableCell className="py-2 text-xs">
                    <div className="font-semibold">
                      {r.serverDisplayName ?? "Unassigned"}
                    </div>
                    <div className="font-mono text-[11px] text-muted-foreground">
                      {r.serverIp ?? "—"} • {r.serverHostname ?? "—"}
                    </div>
                  </TableCell>

                  <TableCell className="max-w-xs py-2 text-xs">
                    <div className="flex items-center gap-1.5 font-medium">
                      {hasCollision && (
                        <AlertTriangleIcon
                          className="size-3.5 shrink-0 text-rose-500"
                          aria-label="Schedule collision"
                        />
                      )}
                      <span>{r.robotName}</span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                      <span className="font-mono">{r.projectCode}</span>
                      <LifecycleBadge status={r.projectStatus} />
                    </div>
                  </TableCell>

                  <TableCell className="max-w-xs py-2 text-xs">
                    <div className="font-semibold text-[11px]">
                      {r.scheduleFrequency}{" "}
                      <span className="font-normal text-muted-foreground">
                        ({r.activeDays.join(",")})
                      </span>
                    </div>
                    {r.runSlots.length > 0 ? (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {r.runSlots.map((m) => (
                          <span
                            key={m}
                            className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px]"
                          >
                            {formatMinuteWib(m)}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <div className="truncate text-[11px] text-muted-foreground">
                        {r.scheduleText ?? "—"}
                      </div>
                    )}
                  </TableCell>

                  <TableCell className="py-2 font-mono text-xs tabular-nums">
                    {r.durationMinutes}m
                    {r.durationIsDefault && (
                      <span className="ml-1 text-[10px] text-muted-foreground">
                        (def)
                      </span>
                    )}
                  </TableCell>

                  <TableCell className="py-2">
                    <div className="flex items-center gap-2">
                      <BotStatusBadge status={r.operationalStatus} />
                      <select
                        aria-label={`Bot status for ${r.robotName}`}
                        value={r.operationalStatus}
                        disabled={isPending}
                        onChange={(e) => {
                          const next = e.target.value as BotStatus;
                          startTransition(async () => {
                            await updateRobotStatusAction(r.id, next);
                            toast.success("Bot operational status updated");
                          });
                        }}
                        className="h-7 rounded border bg-background px-1 text-[11px]"
                      >
                        {(Object.keys(BOT_STATUS_META) as BotStatus[]).map(
                          (st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ),
                        )}
                      </select>
                    </div>
                  </TableCell>

                  <TableCell className="py-2">
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      disabled={isPending}
                      onClick={() => {
                        startTransition(async () => {
                          await deleteRobotAction(r.id);
                          toast.success("Bot job removed");
                        });
                      }}
                      aria-label={`Delete ${r.robotName}`}
                    >
                      <Trash2Icon className="size-3.5 text-muted-foreground hover:text-rose-600" />
                    </Button>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
