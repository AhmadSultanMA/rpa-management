import {
  BotStatus,
  Environment,
  LicenseType,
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

export const LICENSE_TYPE_META: Record<
  LicenseType,
  { label: string; badgeClass: string }
> = {
  UNATTENDED: {
    label: "Unattended",
    badgeClass:
      "bg-[#00A39D]/15 text-[#006D68] border-[#00A39D]/35 dark:text-[#5eead4]",
  },
  ATTENDED: {
    label: "Attended",
    badgeClass:
      "bg-blue-500/15 text-blue-700 border-blue-500/30 dark:text-blue-300",
  },
  STUDIO: {
    label: "Studio",
    badgeClass:
      "bg-amber-500/15 text-amber-700 border-amber-500/30 dark:text-amber-300",
  },
  ORCHESTRATOR: {
    label: "Orchestrator",
    badgeClass:
      "bg-teal-600/15 text-teal-800 border-teal-600/35 dark:text-teal-300",
  },
  DATABASE: {
    label: "Database",
    badgeClass:
      "bg-indigo-500/15 text-indigo-700 border-indigo-500/30 dark:text-indigo-300",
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

export interface ScheduleSlotTone {
  tone: "blue" | "amber" | "emerald" | "slate" | "rose";
  label: string;
  cellClass: string;
  swatchClass: string;
}

const SCHEDULE_TONE_STYLES: Record<ScheduleSlotTone["tone"], Omit<ScheduleSlotTone, "tone" | "label">> = {
  blue: {
    cellClass:
      "bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-500/20 dark:text-blue-200 dark:border-blue-500/35",
    swatchClass:
      "bg-blue-100 border-blue-300 dark:bg-blue-500/30 dark:border-blue-400/50",
  },
  amber: {
    cellClass:
      "bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-500/20 dark:text-amber-200 dark:border-amber-500/35",
    swatchClass:
      "bg-amber-100 border-amber-300 dark:bg-amber-500/30 dark:border-amber-400/50",
  },
  emerald: {
    cellClass:
      "bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-500/20 dark:text-emerald-200 dark:border-emerald-500/35",
    swatchClass:
      "bg-emerald-100 border-emerald-300 dark:bg-emerald-500/30 dark:border-emerald-400/50",
  },
  slate: {
    cellClass:
      "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-500/20 dark:text-slate-300 dark:border-slate-500/35",
    swatchClass:
      "bg-slate-100 border-slate-300 dark:bg-slate-500/30 dark:border-slate-400/50",
  },
  rose: {
    cellClass:
      "bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-500/20 dark:text-rose-200 dark:border-rose-500/35",
    swatchClass:
      "bg-rose-100 border-rose-300 dark:bg-rose-500/30 dark:border-rose-400/50",
  },
};

export const SCHEDULE_SLOT_LEGEND: Array<{
  label: string;
  swatchClass: string;
}> = [
  { label: "Biru = Development", swatchClass: SCHEDULE_TONE_STYLES.blue.swatchClass },
  {
    label: "Kuning = SIT-UAT / Pra-Live",
    swatchClass: SCHEDULE_TONE_STYLES.amber.swatchClass,
  },
  { label: "Hijau = Live", swatchClass: SCHEDULE_TONE_STYLES.emerald.swatchClass },
  {
    label: "Abu-abu = Planned / Belum Aktif",
    swatchClass: SCHEDULE_TONE_STYLES.slate.swatchClass,
  },
  { label: "Merah = On Hold", swatchClass: SCHEDULE_TONE_STYLES.rose.swatchClass },
];

/**
 * Resolves 24-hour schedule cell colors with Priority 1: Project LifecycleStatus,
 * Priority 2: Robot BotStatus (only when lifecycleStatus is pre-dev or null).
 */
export function getScheduleSlotTone(
  lifecycleStatus?: LifecycleStatus | null,
  operationalStatus?: BotStatus | null,
): ScheduleSlotTone {
  // Priority 1: project.lifecycleStatus
  switch (lifecycleStatus) {
    case "DEVELOPMENT":
      return { tone: "blue", label: "Development", ...SCHEDULE_TONE_STYLES.blue };
    case "SIT_UAT":
    case "RCB":
    case "DEPLOYMENT":
    case "TMP":
    case "PTR":
      return {
        tone: "amber",
        label: "SIT-UAT / Pra-Live",
        ...SCHEDULE_TONE_STYLES.amber,
      };
    case "LIVE":
      return { tone: "emerald", label: "Live", ...SCHEDULE_TONE_STYLES.emerald };
    case "ON_HOLD":
      return { tone: "rose", label: "On Hold", ...SCHEDULE_TONE_STYLES.rose };
    case "RETIRED":
      return {
        tone: "slate",
        label: "Retired",
        cellClass:
          "bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-500/20 dark:text-slate-300 dark:border-slate-500/35",
        swatchClass: SCHEDULE_TONE_STYLES.slate.swatchClass,
      };
    default:
      break;
  }

  // Priority 2: robot.operationalStatus (when lifecycleStatus is NOT_STARTED, FS_MEETING, WAITING_CR, or null)
  switch (operationalStatus) {
    case "ERROR":
      return { tone: "rose", label: "Error", ...SCHEDULE_TONE_STYLES.rose };
    case "MAINTENANCE":
      return {
        tone: "amber",
        label: "Maintenance",
        ...SCHEDULE_TONE_STYLES.amber,
      };
    case "PLANNED":
    case "INACTIVE":
    default:
      return {
        tone: "slate",
        label: "Planned / Belum Aktif",
        ...SCHEDULE_TONE_STYLES.slate,
      };
  }
}
