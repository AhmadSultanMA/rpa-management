import { Environment, LifecycleStatus } from "@prisma/client";
import { MINUTES_PER_DAY } from "./robot-timeline";

export interface CapacityTier {
  maxRamGb: number | null; // null = unbounded (> highest tier)
  maxActiveJobsPerDay: number;
}

/** Default RAM tiers approved in Decision #4 (tunable in AppSetting). */
export const DEFAULT_CAPACITY_TIERS: CapacityTier[] = [
  { maxRamGb: 8, maxActiveJobsPerDay: 3 },
  { maxRamGb: 16, maxActiveJobsPerDay: 5 },
  { maxRamGb: 24, maxActiveJobsPerDay: 6 },
  { maxRamGb: null, maxActiveJobsPerDay: 8 },
];

export interface ServerCapacityScore {
  activeJobCount: number;
  maxAllowedJobs: number;
  jobDensityPct: number;
  busyMinutesPerDay: number;
  freeMinutesPerDay: number;
  timeUtilizationPct: number; // against full 24h window (1,440 min/day)
  level: "Normal" | "High Load" | "Over Capacity";
}

export function maxJobsForRam(
  ramGb: number | null | undefined,
  tiers: CapacityTier[] = DEFAULT_CAPACITY_TIERS,
): number {
  const ram = ramGb ?? 16;
  for (const t of tiers) {
    if (t.maxRamGb === null || ram <= t.maxRamGb) {
      return t.maxActiveJobsPerDay;
    }
  }
  return 6;
}

export function evaluateServerCapacity(
  ramGb: number | null | undefined,
  activeJobCount: number,
  busyMinutesPerDay: number,
  tiers: CapacityTier[] = DEFAULT_CAPACITY_TIERS,
): ServerCapacityScore {
  const maxAllowedJobs = maxJobsForRam(ramGb, tiers);
  const jobDensityPct = Math.round(
    (activeJobCount / Math.max(maxAllowedJobs, 1)) * 100,
  );
  const clippedBusy = Math.max(0, Math.min(MINUTES_PER_DAY, busyMinutesPerDay));
  const freeMinutesPerDay = Math.max(0, MINUTES_PER_DAY - clippedBusy);
  const timeUtilizationPct = Math.min(
    100,
    Math.round((clippedBusy / MINUTES_PER_DAY) * 1000) / 10,
  );

  let level: ServerCapacityScore["level"] = "Normal";
  if (activeJobCount > maxAllowedJobs || timeUtilizationPct > 85) {
    level = "Over Capacity";
  } else if (jobDensityPct >= 80 || timeUtilizationPct >= 65) {
    level = "High Load";
  }

  return {
    activeJobCount,
    maxAllowedJobs,
    jobDensityPct,
    busyMinutesPerDay: clippedBusy,
    freeMinutesPerDay,
    timeUtilizationPct,
    level,
  };
}

/**
 * Skill rpa-bot-capacity-guard §3.1 — Environment Isolation Rule:
 * Live/Production robots must run on Production (or dedicated PC_LOCAL production) nodes,
 * never on Development or SIT/UAT nodes.
 */
export function validateEnvironmentIsolation(
  projectStatus: LifecycleStatus,
  serverEnvironment: Environment,
): { valid: boolean; reason?: string } {
  if (projectStatus === LifecycleStatus.LIVE) {
    if (
      serverEnvironment === Environment.DEVELOPMENT ||
      serverEnvironment === Environment.SIT_UAT
    ) {
      return {
        valid: false,
        reason: `Live project cannot be assigned to a ${serverEnvironment} server`,
      };
    }
  }
  return { valid: true };
}
