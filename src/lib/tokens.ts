import {
  BotStatus,
  Environment,
  LifecycleStatus,
  PhaseType,
  Priority,
  TaskStatus,
} from "@prisma/client";
import type { LicenseHealthStatus } from "@/server/domain/capacity-guard/license";

/** Bank Syariah Indonesia (BSI) Brand Palette & 4 Core ASP PICs */
export const BSI_PALETTE = {
  tosca: "#00A39D",
  deepTeal: "#006D68",
  gold: "#F7941D",
  amber: "#F59E0B",
  slate: "#64748B",
  rose: "#E11D48",
} as const;

export const CORE_ASP_PICS = [
  "Andhini Widyasari Putri",
  "Faisal Abraham",
  "Muhammad Faiq Ardyanto Putro",
  "Silvia Ayu Anggraeini",
] as const;

export const IDG_LABEL = "Developed by IDG" as const;

const EMPTY_PIC_PLACEHOLDERS = new Set([
  "-",
  "—",
  "–",
  "n/a",
  "na",
  "none",
  "null",
]);

export function isDevelopedByIdg(picIdgName?: string | null): boolean {
  if (!picIdgName) return false;
  const trimmed = picIdgName.trim();
  if (!trimmed) return false;
  return !EMPTY_PIC_PLACEHOLDERS.has(trimmed.toLowerCase());
}

/** Semantic tokens specified in rpa-web-ui-ux §2 */
export const LIFECYCLE_META: Record<
  LifecycleStatus,
  { label: string; group: string; hex: string; badgeClass: string }
> = {
  LIVE: {
    label: "Live / Production",
    group: "Live",
    hex: "#10B981",
    badgeClass:
      "bg-emerald-500/15 text-emerald-700 border-emerald-500/30 dark:text-emerald-300",
  },
  SIT_UAT: {
    label: "SIT & UAT",
    group: "SIT & UAT",
    hex: "#F59E0B",
    badgeClass:
      "bg-amber-500/15 text-amber-700 border-amber-500/30 dark:text-amber-300",
  },
  RCB: {
    label: "RCB",
    group: "SIT & UAT",
    hex: "#F59E0B",
    badgeClass:
      "bg-amber-500/15 text-amber-700 border-amber-500/30 dark:text-amber-300",
  },
  DEPLOYMENT: {
    label: "Deployment",
    group: "SIT & UAT",
    hex: "#F59E0B",
    badgeClass:
      "bg-amber-500/15 text-amber-700 border-amber-500/30 dark:text-amber-300",
  },
  TMP: {
    label: "TMP",
    group: "SIT & UAT",
    hex: "#F59E0B",
    badgeClass:
      "bg-amber-500/15 text-amber-700 border-amber-500/30 dark:text-amber-300",
  },
  PTR: {
    label: "PTR",
    group: "SIT & UAT",
    hex: "#F59E0B",
    badgeClass:
      "bg-amber-500/15 text-amber-700 border-amber-500/30 dark:text-amber-300",
  },
  DEVELOPMENT: {
    label: "Development",
    group: "Development",
    hex: "#3B82F6",
    badgeClass:
      "bg-blue-500/15 text-blue-700 border-blue-500/30 dark:text-blue-300",
  },
  NOT_STARTED: {
    label: "Not Started",
    group: "Ideation",
    hex: "#64748B",
    badgeClass:
      "bg-slate-500/15 text-slate-700 border-slate-500/30 dark:text-slate-300",
  },
  FS_MEETING: {
    label: "FS Meeting",
    group: "Ideation",
    hex: "#64748B",
    badgeClass:
      "bg-slate-500/15 text-slate-700 border-slate-500/30 dark:text-slate-300",
  },
  WAITING_CR: {
    label: "Waiting CR",
    group: "Ideation",
    hex: "#64748B",
    badgeClass:
      "bg-slate-500/15 text-slate-700 border-slate-500/30 dark:text-slate-300",
  },
  ON_HOLD: {
    label: "On Hold",
    group: "On-Hold",
    hex: "#F43F5E",
    badgeClass:
      "bg-rose-500/15 text-rose-700 border-rose-500/30 dark:text-rose-300",
  },
  RETIRED: {
    label: "Retired",
    group: "Retired",
    hex: "#71717A",
    badgeClass:
      "bg-zinc-500/15 text-zinc-600 border-zinc-500/30 dark:text-zinc-400",
  },
};

export const PRIORITY_META: Record<
  Priority,
  { label: string; badgeClass: string }
> = {
  CRITICAL: {
    label: "Critical",
    badgeClass:
      "bg-red-500/15 text-red-700 border-red-500/35 dark:text-red-300 font-semibold",
  },
  HIGH: {
    label: "High",
    badgeClass:
      "bg-orange-500/15 text-orange-700 border-orange-500/30 dark:text-orange-300",
  },
  MEDIUM: {
    label: "Medium",
    badgeClass:
      "bg-sky-500/15 text-sky-700 border-sky-500/30 dark:text-sky-300",
  },
  LOW: {
    label: "Low",
    badgeClass:
      "bg-slate-500/15 text-slate-700 border-slate-500/30 dark:text-slate-300",
  },
  NON_ACTIVE: {
    label: "Non Active",
    badgeClass:
      "bg-zinc-500/10 text-zinc-500 border-zinc-500/25 dark:text-zinc-400",
  },
};

export const TASK_STATUS_META: Record<
  TaskStatus,
  { label: string; badgeClass: string }
> = {
  TODO: {
    label: "To Do",
    badgeClass:
      "bg-slate-500/15 text-slate-700 border-slate-500/30 dark:text-slate-300",
  },
  IN_PROGRESS: {
    label: "In Progress",
    badgeClass:
      "bg-blue-500/15 text-blue-700 border-blue-500/30 dark:text-blue-300",
  },
  REVIEW: {
    label: "Review (UAT)",
    badgeClass:
      "bg-amber-500/15 text-amber-700 border-amber-500/30 dark:text-amber-300",
  },
  DONE: {
    label: "Done",
    badgeClass:
      "bg-emerald-500/15 text-emerald-700 border-emerald-500/30 dark:text-emerald-300",
  },
  BLOCKED: {
    label: "Blocked",
    badgeClass:
      "bg-rose-500/15 text-rose-700 border-rose-500/35 dark:text-rose-300 font-semibold",
  },
};

export const LICENSE_HEALTH_META: Record<
  LicenseHealthStatus,
  { label: string; badgeClass: string; isAlert: boolean }
> = {
  Healthy: {
    label: "Healthy",
    badgeClass:
      "bg-emerald-500/15 text-emerald-700 border-emerald-500/30 dark:text-emerald-300",
    isAlert: false,
  },
  "Warning (H-30)": {
    label: "Expiring H-30",
    badgeClass:
      "bg-amber-500/15 text-amber-700 border-amber-500/35 dark:text-amber-300",
    isAlert: true,
  },
  "Critical (H-7)": {
    label: "Critical H-7",
    badgeClass:
      "bg-red-500/20 text-red-700 border-red-500/40 dark:text-red-300 font-semibold",
    isAlert: true,
  },
  Expired: {
    label: "Expired",
    badgeClass:
      "bg-rose-600/20 text-rose-700 border-rose-600/40 dark:text-rose-300 font-semibold",
    isAlert: true,
  },
  Unknown: {
    label: "Unknown (Set Date)",
    badgeClass:
      "bg-slate-500/15 text-slate-600 border-slate-500/30 dark:text-slate-300",
    isAlert: false,
  },
};

export const BOT_STATUS_META: Record<
  BotStatus,
  { label: string; badgeClass: string }
> = {
  ACTIVE: {
    label: "Active (Live)",
    badgeClass:
      "bg-teal-500/15 text-teal-700 border-teal-500/35 dark:text-teal-300",
  },
  PLANNED: {
    label: "Planned",
    badgeClass:
      "bg-slate-500/15 text-slate-700 border-slate-500/35 dark:text-slate-300",
  },
  INACTIVE: {
    label: "Inactive",
    badgeClass:
      "bg-zinc-500/15 text-zinc-600 border-zinc-500/30 dark:text-zinc-400",
  },
  MAINTENANCE: {
    label: "Maintenance",
    badgeClass:
      "bg-amber-500/15 text-amber-700 border-amber-500/30 dark:text-amber-300",
  },
  ERROR: {
    label: "Forced Collision / Error",
    badgeClass:
      "bg-rose-500/15 text-rose-700 border-rose-500/35 dark:text-rose-300 font-semibold",
  },
};

export const PHASE_LABELS: Record<PhaseType, string> = {
  DEVELOPMENT: "Development",
  TMP: "TMP",
  SIT_UAT: "SIT & UAT",
  RCB: "RCB",
  GO_LIVE: "Go-Live",
};

export const ENV_LABELS: Record<Environment, string> = {
  PRODUCTION: "Production",
  SIT_UAT: "SIT / UAT",
  DEVELOPMENT: "Development",
  PC_LOCAL: "PC Local",
};
