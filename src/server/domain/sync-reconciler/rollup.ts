import {
  LifecycleStatus,
  PhaseStatus,
  PhaseType,
  TaskStatus,
} from "@prisma/client";

/** Approved phase weights (Decision #5) — normalized automatically when a phase is not applicable. */
export const DEFAULT_PHASE_WEIGHTS: Record<PhaseType, number> = {
  DEVELOPMENT: 40,
  TMP: 5,
  SIT_UAT: 30,
  RCB: 15,
  GO_LIVE: 10,
};

export interface RollupTaskInput {
  id: string;
  startDate: Date | null;
  dueDate: Date | null;
  progressPct: number;
  status: TaskStatus;
  stage: LifecycleStatus | null;
}

export interface PhaseRollupInput {
  phase: PhaseType;
  startDate: Date | null;
  endDate: Date | null;
  progressPct: number;
  phaseStatus: PhaseStatus;
  isApplicable: boolean;
  datesLocked: boolean;
}

export interface TaskToSpanRollup {
  startDate: Date | null;
  endDate: Date | null;
  progressPct: number;
}

/**
 * Skill rpa-data-sync-reconciler §2.A.1:
 * Span = min(startDate)..max(dueDate), progress = arithmetic mean of task progress.
 */
export function rollupTasksToSpan(tasks: RollupTaskInput[]): TaskToSpanRollup {
  if (tasks.length === 0) {
    return { startDate: null, endDate: null, progressPct: 0 };
  }
  const starts = tasks.map((t) => t.startDate).filter((d): d is Date => !!d);
  const ends = tasks.map((t) => t.dueDate ?? t.startDate).filter((d): d is Date => !!d);

  const minStart =
    starts.length > 0
      ? new Date(Math.min(...starts.map((d) => d.getTime())))
      : null;
  const maxEnd =
    ends.length > 0
      ? new Date(Math.max(...ends.map((d) => d.getTime())))
      : minStart;

  const avg = Math.round(
    tasks.reduce((sum, t) => sum + Math.max(0, Math.min(100, t.progressPct)), 0) /
      tasks.length,
  );

  return { startDate: minStart, endDate: maxEnd, progressPct: avg };
}

/**
 * Skill rpa-data-sync-reconciler §2.A.2:
 * When a phase endDate is moved earlier than an active task's dueDate, flag scheduleWarning = true
 * without deleting the task.
 */
export function computeTaskScheduleWarning(
  task: Pick<RollupTaskInput, "dueDate" | "status">,
  phaseEndDate: Date | null,
): boolean {
  if (!phaseEndDate || !task.dueDate) return false;
  if (task.status === TaskStatus.DONE) return false;
  return phaseEndDate.getTime() < task.dueDate.getTime();
}

/**
 * Skill rpa-data-sync-reconciler §2.A.3 + Decision #5:
 * Weighted average across applicable SDLC phases (normalizing weights when TMP/RCB is not applicable).
 */
export function computeWeightedProjectProgress(
  phases: PhaseRollupInput[],
  weights: Record<PhaseType, number> = DEFAULT_PHASE_WEIGHTS,
): number {
  const applicable = phases.filter((p) => p.isApplicable);
  if (applicable.length === 0) return 0;

  const totalWeight = applicable.reduce((s, p) => s + (weights[p.phase] ?? 0), 0);
  if (totalWeight <= 0) return 0;

  const weightedSum = applicable.reduce(
    (s, p) => s + Math.max(0, Math.min(100, p.progressPct)) * (weights[p.phase] ?? 0),
    0,
  );

  return Math.round(weightedSum / totalWeight);
}

/**
 * Recommend transitioning to LIVE when all SIT_UAT tasks are 100% and DONE/REVIEW-complete
 * (Skill rpa-data-sync-reconciler §2.A.3).
 */
export function computeRecommendedProjectStatus(
  currentStatus: LifecycleStatus,
  phases: PhaseRollupInput[],
  tasks: RollupTaskInput[],
): LifecycleStatus | null {
  if (
    currentStatus === LifecycleStatus.LIVE ||
    currentStatus === LifecycleStatus.RETIRED
  ) {
    return null;
  }
  const uatTasks = tasks.filter((t) => t.stage === LifecycleStatus.SIT_UAT);
  const sitPhase = phases.find((p) => p.phase === PhaseType.SIT_UAT);

  if (
    uatTasks.length > 0 &&
    uatTasks.every((t) => t.progressPct >= 100 && t.status === TaskStatus.DONE)
  ) {
    return LifecycleStatus.LIVE;
  }
  if (sitPhase && sitPhase.phaseStatus === PhaseStatus.DONE && sitPhase.progressPct >= 100) {
    const rcb = phases.find((p) => p.phase === PhaseType.RCB);
    if (!rcb?.isApplicable || rcb.phaseStatus === PhaseStatus.DONE) {
      return LifecycleStatus.LIVE;
    }
  }
  return null;
}
