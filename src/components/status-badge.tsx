import {
  BotStatus,
  LifecycleStatus,
  Priority,
  TaskStatus,
} from "@prisma/client";
import { AlertTriangleIcon } from "lucide-react";
import { cn } from "cn";
import {
  BOT_STATUS_META,
  LICENSE_HEALTH_META,
  LIFECYCLE_META,
  PRIORITY_META,
  TASK_STATUS_META,
} from "@/lib/tokens";
import type { LicenseHealthStatus } from "@/server/domain/capacity-guard/license";

function Pill({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-sans text-xs font-medium leading-normal tracking-normal whitespace-nowrap",
        className,
      )}
    >
      {children}
    </span>
  );
}

export function LifecycleBadge({ status }: { status: LifecycleStatus }) {
  const meta = LIFECYCLE_META[status];
  return <Pill className={meta.badgeClass}>{meta.label}</Pill>;
}

export function PriorityBadge({ priority }: { priority: Priority }) {
  const meta = PRIORITY_META[priority];
  return (
    <Pill className={meta.badgeClass}>
      {priority === Priority.CRITICAL && <AlertTriangleIcon className="size-3" />}
      {meta.label}
    </Pill>
  );
}

export function TaskStatusBadge({ status }: { status: TaskStatus }) {
  const meta = TASK_STATUS_META[status];
  return (
    <Pill className={meta.badgeClass}>
      {status === TaskStatus.BLOCKED && <AlertTriangleIcon className="size-3" />}
      {meta.label}
    </Pill>
  );
}

export function LicenseHealthBadge({ status }: { status: LicenseHealthStatus }) {
  const meta = LICENSE_HEALTH_META[status];
  return (
    <Pill className={meta.badgeClass}>
      {meta.isAlert && <AlertTriangleIcon className="size-3" />}
      {meta.label}
    </Pill>
  );
}

export function BotStatusBadge({ status }: { status: BotStatus }) {
  const meta = BOT_STATUS_META[status];
  return <Pill className={meta.badgeClass}>{meta.label}</Pill>;
}

export function CapacityLevelBadge({
  level,
}: {
  level: "Normal" | "High Load" | "Over Capacity" | "Overload" | "Idle";
}) {
  const styles: Record<typeof level, string> = {
    Idle: "bg-slate-500/10 text-slate-600 border-slate-500/25 dark:text-slate-400",
    Normal:
      "bg-emerald-500/15 text-emerald-700 border-emerald-500/30 dark:text-emerald-300",
    "High Load":
      "bg-amber-500/15 text-amber-700 border-amber-500/35 dark:text-amber-300",
    "Over Capacity":
      "bg-rose-500/20 text-rose-700 border-rose-500/40 dark:text-rose-300 font-semibold",
    Overload:
      "bg-rose-500/20 text-rose-700 border-rose-500/40 dark:text-rose-300 font-semibold",
  };
  const isCritical = level === "Over Capacity" || level === "Overload";
  return (
    <Pill className={styles[level]}>
      {isCritical && <AlertTriangleIcon className="size-3" />}
      {level}
    </Pill>
  );
}
