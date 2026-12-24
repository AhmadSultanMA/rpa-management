"use client";

import { useState, useTransition } from "react";
import {
  BotStatus,
  Environment,
  LicenseType,
  LifecycleStatus,
  Priority,
  ScheduleFreq,
} from "@prisma/client";
import {
  AlertTriangleIcon,
  ClockIcon,
  PencilIcon,
  PlusIcon,
  ShieldAlertIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { toast } from "sonner";
import { DayMatrix } from "@/components/robots/day-matrix";
import {
  BotStatusBadge,
  LifecycleBadge,
  PriorityBadge,
} from "@/components/status-badge";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { formatMinuteWib } from "@/lib/format";
import { BOT_STATUS_META, ENV_LABELS, LICENSE_TYPE_META } from "@/lib/tokens";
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
  projectPriority: Priority;
  serverId: string | null;
  serverDisplayName: string | null;
  serverHostname: string | null;
  serverIp: string | null;
  serverEnv: Environment | null;
  licenseId: string | null;
  licenseCode: string | null;
  scheduleFrequency: ScheduleFreq;
  scheduleText: string | null;
  activeDays: string[];
  monthDays: number[] | null;
  intervalMinutes: number | null;
  windowStartMin: number | null;
  windowEndMin: number | null;
  durationMinutes: number;
  durationIsDefault: boolean;
  operationalStatus: BotStatus;
  notes: string | null;
  runSlots: number[];
  needsReview: boolean;
  fifoPreview?: {
    effectiveStart: number;
    effectiveEnd: number;
    isFifoShifted: boolean;
    shiftMinutes: number;
    isForcedCollision: boolean;
  } | null;
}

export interface EligibleServerDto {
  id: string;
  displayName: string;
  hostname: string;
  ipAddress: string;
  environment: Environment;
}

export interface SelectableLicenseDto {
  id: string;
  licenseCode: string;
  vendor: string;
  licenseType: LicenseType;
  serverId: string | null;
  serverHostname: string | null;
}

const WEEKDAY_CODES = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"] as const;

function parseTimeStrToMin(val: string): number | null {
  const m = val.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return hh * 60 + mm;
}

function minToInputTime(min: number | null): string {
  if (min === null || min === undefined) return "";
  return formatMinuteWib(min);
}

export function RobotsWorkspace({
  robots,
  eligibleServers,
  licenses,
  projects,
  liveCollisions,
  whatIfCollisions,
}: {
  robots: RobotRowDto[];
  eligibleServers: EligibleServerDto[];
  licenses: SelectableLicenseDto[];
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
  const [editingRobot, setEditingRobot] = useState<RobotRowDto | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<RobotRowDto | null>(null);
  const [isPending, startTransition] = useTransition();

  // Form state (shared by Create & Edit)
  const [robotName, setRobotName] = useState("");
  const [projectId, setProjectId] = useState(projects[0]?.id ?? "");
  const [serverId, setServerId] = useState(eligibleServers[0]?.id ?? "");
  const [licenseId, setLicenseId] = useState("");
  const [freq, setFreq] = useState<ScheduleFreq>("DAILY");
  const [activeDays, setActiveDays] = useState<string[]>([
    "MON",
    "TUE",
    "WED",
    "THU",
    "FRI",
  ]);
  const [monthDaysRaw, setMonthDaysRaw] = useState("");
  const [intervalMin, setIntervalMin] = useState("");
  const [windowStart, setWindowStart] = useState("");
  const [windowEnd, setWindowEnd] = useState("");
  const [runSlots, setRunSlots] = useState<number[]>([480, 840]); // 08:00, 14:00
  const [slotInput, setSlotInput] = useState("08:00");
  const [scheduleText, setScheduleText] = useState("");
  const [durationMin, setDurationMin] = useState(30);
  const [opStatus, setOpStatus] = useState<BotStatus>("ACTIVE");
  const [notes, setNotes] = useState("");
  const [overrideCollision, setOverrideCollision] = useState(false);

  const displayedCollisions =
    collisionMode === "LIVE" ? liveCollisions : whatIfCollisions;

  const collidingRobotIds = new Set<string>();
  for (const c of displayedCollisions) {
    collidingRobotIds.add(c.robotAId);
    collidingRobotIds.add(c.robotBId);
  }

  const openCreateModal = () => {
    setEditingRobot(null);
    setRobotName("");
    setProjectId(projects[0]?.id ?? "");
    setServerId(eligibleServers[0]?.id ?? "");
    setLicenseId("");
    setFreq("DAILY");
    setActiveDays(["MON", "TUE", "WED", "THU", "FRI"]);
    setMonthDaysRaw("");
    setIntervalMin("");
    setWindowStart("");
    setWindowEnd("");
    setRunSlots([480, 840]);
    setSlotInput("09:00");
    setScheduleText("");
    setDurationMin(30);
    setOpStatus("ACTIVE");
    setNotes("");
    setOverrideCollision(false);
    setDialogOpen(true);
  };

  const openEditModal = (r: RobotRowDto) => {
    setEditingRobot(r);
    setRobotName(r.robotName);
    setProjectId(r.projectId);
    setServerId(r.serverId ?? eligibleServers[0]?.id ?? "");
    setLicenseId(r.licenseId ?? "");
    setFreq(r.scheduleFrequency);
    setActiveDays(
      r.activeDays.includes("ALL") ? [...WEEKDAY_CODES] : [...r.activeDays],
    );
    setMonthDaysRaw(r.monthDays ? r.monthDays.join(", ") : "");
    setIntervalMin(r.intervalMinutes !== null ? String(r.intervalMinutes) : "");
    setWindowStart(minToInputTime(r.windowStartMin));
    setWindowEnd(minToInputTime(r.windowEndMin));
    setRunSlots([...r.runSlots].sort((a, b) => a - b));
    setSlotInput("08:00");
    setScheduleText(r.scheduleText ?? "");
    setDurationMin(r.durationMinutes);
    setOpStatus(r.operationalStatus);
    setNotes(r.notes ?? "");
    setOverrideCollision(false);
    setDialogOpen(true);
  };

  const handleAddSlot = () => {
    const min = parseTimeStrToMin(slotInput);
    if (min === null) {
      toast.error("Enter a valid 24h time (HH:MM)");
      return;
    }
    setRunSlots((prev) =>
      prev.includes(min) ? prev : [...prev, min].sort((a, b) => a - b),
    );
  };

  const handleRemoveSlot = (min: number) => {
    setRunSlots((prev) => prev.filter((x) => x !== min));
  };

  const toggleDay = (day: string) => {
    setActiveDays((prev) => {
      if (prev.includes(day)) {
        const next = prev.filter((d) => d !== day);
        return next.length > 0 ? next : prev;
      }
      return [...prev, day];
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedMonthDays = monthDaysRaw
      .split(/[,\s]+/)
      .map((x) => Number(x.trim()))
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= 31);

    startTransition(async () => {
      const res = await upsertRobotAction({
        id: editingRobot?.id,
        robotName,
        projectId,
        serverId,
        licenseId: licenseId || null,
        scheduleFrequency: freq,
        scheduleText: scheduleText || null,
        activeDays:
          activeDays.length === 7 ? ["ALL"] : activeDays,
        monthDays: parsedMonthDays.length > 0 ? parsedMonthDays : null,
        intervalMinutes: intervalMin ? Number(intervalMin) : null,
        windowStartMin: windowStart ? parseTimeStrToMin(windowStart) : null,
        windowEndMin: windowEnd ? parseTimeStrToMin(windowEnd) : null,
        runSlotMinutes: runSlots,
        durationMinutes: durationMin,
        operationalStatus: opStatus,
        notes: notes || null,
        allowCollisionOverride: overrideCollision,
      });
      if (!res.ok) {
        toast.error(res.error ?? "Scheduler validation rejected");
        return;
      }
      toast.success(
        editingRobot
          ? `Updated scheduler "${robotName}"`
          : `Registered scheduler "${robotName}"`,
      );
      setDialogOpen(false);
    });
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    startTransition(async () => {
      const res = await deleteRobotAction({ id: deleteTarget.id });
      if (!res.ok) {
        toast.error(res.error ?? "Failed to remove bot job");
        return;
      }
      toast.success(
        `Removed "${deleteTarget.robotName}" (${res.data?.deletedRunSlots ?? 0} run slots cleared)`,
      );
      setDeleteTarget(null);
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
            <span className="font-mono font-medium tabular-nums">
              {robots.length}
            </span>{" "}
            bot jobs • Capacity Guard enforces Environment Isolation, License Compliance &amp; +5m IP Collision Checks
          </p>
        </div>

        <Button size="sm" onClick={openCreateModal}>
          <PlusIcon className="size-4" />
          Register Bot Job
        </Button>
      </div>

      {/* Unified FIFO Timeline Status Panel */}
      <div
        className={`rounded-xl border p-3 ${
          displayedCollisions.length > 0
            ? "border-rose-500/35 bg-rose-500/5"
            : "border-teal-500/30 bg-teal-500/5"
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            className={`flex items-center gap-2 text-xs font-semibold ${
              displayedCollisions.length > 0
                ? "text-rose-700 dark:text-rose-300"
                : "text-teal-700 dark:text-teal-300"
            }`}
          >
            <ShieldAlertIcon className="size-4" />
            <span>
              Unified FIFO Timeline Guard —{" "}
              {displayedCollisions.length > 0
                ? `${displayedCollisions.length} Forced Collision(s) (exceeds 24h / window bounds)`
                : "0 Forced Collisions (overlaps automatically queued via FIFO by Start → Priority)"}
            </span>
          </div>
          <div className="inline-flex rounded-lg border bg-background p-0.5">
            <Button
              size="xs"
              variant={collisionMode === "LIVE" ? "default" : "ghost"}
              onClick={() => setCollisionMode("LIVE")}
            >
              Active Only ({liveCollisions.length})
            </Button>
            <Button
              size="xs"
              variant={collisionMode === "WHAT_IF" ? "default" : "ghost"}
              onClick={() => setCollisionMode("WHAT_IF")}
            >
              Active + Planned ({whatIfCollisions.length})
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
                <span className="font-mono font-semibold tabular-nums text-rose-600 dark:text-rose-400">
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
          projectId: r.projectId,
          projectCode: r.projectCode,
          projectName: r.projectName,
          projectPriority: r.projectPriority,
          serverId: r.serverId,
          serverIp: r.serverIp,
          serverHostname: r.serverHostname,
          serverDisplayName: r.serverDisplayName,
          operationalStatus: r.operationalStatus,
          scheduleFrequency: r.scheduleFrequency,
          activeDays: r.activeDays,
          monthDays: r.monthDays,
          intervalMinutes: r.intervalMinutes,
          windowStartMin: r.windowStartMin,
          windowEndMin: r.windowEndMin,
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
              <TableHead className="text-xs">
                Bot Job &amp; Master Project
              </TableHead>
              <TableHead className="text-xs">
                Frequency &amp; Slots (WIB)
              </TableHead>
              <TableHead className="text-xs">Duration</TableHead>
              <TableHead className="text-xs">Operational Status</TableHead>
              <TableHead className="text-right text-xs">Actions</TableHead>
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
                    <div className="font-mono text-[11px] tabular-nums text-muted-foreground">
                      {r.serverIp ?? "—"} • {r.serverHostname ?? "—"}
                    </div>
                    {r.licenseCode && (
                      <div className="font-mono text-[10px] text-muted-foreground">
                        {r.licenseCode}
                      </div>
                    )}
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
                      <PriorityBadge priority={r.projectPriority} />
                    </div>
                  </TableCell>

                  <TableCell className="max-w-xs py-2 text-xs">
                    <div className="text-[11px] font-semibold">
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
                            className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] tabular-nums"
                          >
                            {formatMinuteWib(m)}
                          </span>
                        ))}
                        {r.fifoPreview?.isFifoShifted && (
                          <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-amber-700 dark:text-amber-300">
                            FIFO → {formatMinuteWib(r.fifoPreview.effectiveStart)}–{formatMinuteWib(r.fifoPreview.effectiveEnd)}
                          </span>
                        )}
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

                  <TableCell className="py-2 text-right">
                    <div className="inline-flex items-center gap-1">
                      <Button
                        variant="outline"
                        size="xs"
                        disabled={isPending}
                        onClick={() => openEditModal(r)}
                      >
                        <PencilIcon className="size-3" />
                        Edit
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        disabled={isPending}
                        onClick={() => setDeleteTarget(r)}
                        aria-label={`Delete ${r.robotName}`}
                      >
                        <Trash2Icon className="size-3.5 text-muted-foreground hover:text-rose-600" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      {/* Create / Edit Bot Job & Multi-Slot Modal */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
          <form onSubmit={handleSubmit} className="space-y-3">
            <DialogHeader>
              <DialogTitle>
                {editingRobot
                  ? `Edit Bot Job — ${editingRobot.robotName}`
                  : "Register Bot Job & Execution Slots"}
              </DialogTitle>
              <DialogDescription className="text-xs">
                Active servers with valid licenses only. LIVE projects strictly require Production servers, and IP slot overlaps (+5m buffer) are checked automatically.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-1 text-xs">
              <label className="font-medium">Job / Process Name *</label>
              <Input
                required
                value={robotName}
                onChange={(e) => setRobotName(e.target.value)}
                placeholder="e.g. Otomasi Rekonsiliasi QRIS..."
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
                <label className="mb-1 block font-medium">Assigned License</label>
                <select
                  value={licenseId}
                  onChange={(e) => setLicenseId(e.target.value)}
                  className="h-8 w-full rounded-lg border bg-background px-2 text-xs"
                >
                  <option value="">Auto (Server UiPath License)</option>
                  {licenses.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.licenseCode} ({l.vendor} • {LICENSE_TYPE_META[l.licenseType]?.label ?? l.licenseType})
                    </option>
                  ))}
                </select>
              </div>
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
                  Duration (min) *
                </label>
                <Input
                  type="number"
                  min={1}
                  max={1440}
                  value={durationMin}
                  onChange={(e) => setDurationMin(Number(e.target.value))}
                  className="h-8 font-mono text-xs tabular-nums"
                />
              </div>
            </div>

            {/* Active Days Pills */}
            <div className="space-y-1 text-xs">
              <div className="flex items-center justify-between">
                <label className="font-medium">Active Execution Days</label>
                <button
                  type="button"
                  onClick={() => setActiveDays([...WEEKDAY_CODES])}
                  className="text-[11px] text-primary hover:underline"
                >
                  Select All 7 Days
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {WEEKDAY_CODES.map((day) => {
                  const active = activeDays.includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      onClick={() => toggleDay(day)}
                      className={`rounded-md border px-2 py-1 font-mono text-[11px] font-medium transition ${
                        active
                          ? "border-primary bg-primary text-primary-foreground"
                          : "bg-background text-muted-foreground hover:bg-muted"
                      }`}
                    >
                      {day}
                    </button>
                  );
                })}
              </div>
            </div>

            {freq === "MONTHLY" && (
              <div className="space-y-1 text-xs">
                <label className="font-medium">
                  Month Dates (1–31, comma-separated)
                </label>
                <Input
                  value={monthDaysRaw}
                  onChange={(e) => setMonthDaysRaw(e.target.value)}
                  placeholder="1, 15, 28"
                  className="h-8 font-mono text-xs"
                />
              </div>
            )}

            {freq === "INTERVAL" && (
              <div className="grid grid-cols-3 gap-2 text-xs">
                <div>
                  <label className="mb-1 block font-medium">
                    Every N Minutes
                  </label>
                  <Input
                    type="number"
                    min={5}
                    max={1440}
                    value={intervalMin}
                    onChange={(e) => setIntervalMin(e.target.value)}
                    placeholder="60"
                    className="h-8 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium">Window Start</label>
                  <Input
                    type="time"
                    value={windowStart}
                    onChange={(e) => setWindowStart(e.target.value)}
                    className="h-8 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium">Window End</label>
                  <Input
                    type="time"
                    value={windowEnd}
                    onChange={(e) => setWindowEnd(e.target.value)}
                    className="h-8 font-mono text-xs"
                  />
                </div>
              </div>
            )}

            {/* Multi-Slot Execution Time Manager (RobotRunSlot) */}
            <div className="space-y-2 rounded-lg border bg-muted/20 p-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-semibold">
                  <ClockIcon className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                  Execution Time Slots WIB ({runSlots.length})
                </span>
                <div className="flex items-center gap-1.5">
                  <Input
                    type="time"
                    value={slotInput}
                    onChange={(e) => setSlotInput(e.target.value)}
                    className="h-7 w-28 font-mono text-xs"
                  />
                  <Button
                    type="button"
                    size="xs"
                    variant="secondary"
                    onClick={handleAddSlot}
                  >
                    <PlusIcon className="size-3" /> Add Slot
                  </Button>
                </div>
              </div>

              {runSlots.length === 0 ? (
                <p className="text-[11px] text-muted-foreground">
                  No fixed WIB start slots configured (suitable for ON_DEMAND, EVENT_TRIGGERED, or pure INTERVAL jobs).
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {runSlots.map((min) => (
                    <span
                      key={min}
                      className="inline-flex items-center gap-1 rounded-md border bg-background px-2 py-0.5 font-mono text-xs font-medium tabular-nums"
                    >
                      {formatMinuteWib(min)} WIB
                      <button
                        type="button"
                        onClick={() => handleRemoveSlot(min)}
                        aria-label={`Remove slot ${formatMinuteWib(min)}`}
                        className="text-muted-foreground hover:text-rose-600"
                      >
                        <XIcon className="size-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <label className="mb-1 block font-medium">
                  Operational Status
                </label>
                <select
                  value={opStatus}
                  onChange={(e) => setOpStatus(e.target.value as BotStatus)}
                  className="h-8 w-full rounded-lg border bg-background px-2 text-xs"
                >
                  {(Object.keys(BOT_STATUS_META) as BotStatus[]).map((st) => (
                    <option key={st} value={st}>
                      {BOT_STATUS_META[st].label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block font-medium">
                  Schedule Label (Optional)
                </label>
                <Input
                  value={scheduleText}
                  onChange={(e) => setScheduleText(e.target.value)}
                  placeholder="Auto-generated from slots if empty"
                  className="h-8 text-xs"
                />
              </div>
            </div>

            <div className="space-y-1 text-xs">
              <label className="font-medium">Operational Notes</label>
              <Textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="text-xs"
              />
            </div>

            <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <input
                type="checkbox"
                checked={overrideCollision}
                onChange={(e) => setOverrideCollision(e.target.checked)}
              />
              Force save even if an IP schedule collision (+5m buffer) is detected
            </label>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setDialogOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={isPending}>
                {editingRobot ? "Validate & Update Job" : "Validate & Register Job"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Robot Confirmation Dialog */}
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
                  Delete Bot Scheduler — {deleteTarget.robotName}
                </DialogTitle>
                <DialogDescription className="text-xs">
                  Removes this scheduler entry and its{" "}
                  <strong>{deleteTarget.runSlots.length}</strong> execution slot(s) from{" "}
                  <code>{deleteTarget.serverIp ?? "Unassigned"}</code> and refreshes the 24-hour matrix.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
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
                  onClick={handleConfirmDelete}
                >
                  Delete Bot Job
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
