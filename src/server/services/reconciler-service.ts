import {
  LifecycleStatus,
  PhaseStatus,
  PhaseType,
  Prisma,
  PrismaClient,
} from "@prisma/client";
import {
  computeRecommendedProjectStatus,
  computeTaskScheduleWarning,
  computeWeightedProjectProgress,
  DEFAULT_PHASE_WEIGHTS,
  PhaseRollupInput,
  rollupTasksToSpan,
} from "../domain/sync-reconciler/rollup";

type DbClient = PrismaClient | Prisma.TransactionClient;

export async function loadPhaseWeights(
  db: DbClient,
): Promise<Record<PhaseType, number>> {
  const row = await db.appSetting.findUnique({ where: { key: "phase_weights" } });
  if (!row || typeof row.value !== "object" || row.value === null) {
    return DEFAULT_PHASE_WEIGHTS;
  }
  return {
    ...DEFAULT_PHASE_WEIGHTS,
    ...(row.value as Partial<Record<PhaseType, number>>),
  };
}

/**
 * Recompute SDLC phase roll-ups, task schedule warnings, overall weighted progress,
 * and recommended LIVE transition for a project after any task/phase mutation.
 */
export async function recomputeProjectRollup(
  db: DbClient,
  projectId: string,
): Promise<void> {
  const project = await db.project.findUnique({
    where: { id: projectId },
    include: { timelines: true, tasks: true },
  });
  if (!project) return;

  const weights = await loadPhaseWeights(db);
  const devTasks = project.tasks.filter((t) => t.stage !== LifecycleStatus.SIT_UAT);
  const uatTasks = project.tasks.filter((t) => t.stage === LifecycleStatus.SIT_UAT);

  const phaseInputs: PhaseRollupInput[] = [];
  const phaseEndById = new Map<string, Date | null>();

  for (const tl of project.timelines) {
    let nextStart = tl.startDate;
    let nextEnd = tl.endDate;
    let nextPct = tl.progressPct;
    let nextPhaseStatus = tl.phaseStatus;

    const linked =
      tl.phase === PhaseType.DEVELOPMENT
        ? devTasks
        : tl.phase === PhaseType.SIT_UAT
          ? uatTasks
          : [];

    if (linked.length > 0) {
      const span = rollupTasksToSpan(linked);
      if (!tl.datesLocked) {
        nextStart = span.startDate ?? nextStart;
        nextEnd = span.endDate ?? nextEnd;
      }
      nextPct = span.progressPct;
      nextPhaseStatus =
        nextPct >= 100
          ? PhaseStatus.DONE
          : nextPct > 0
            ? PhaseStatus.ON_PROGRESS
            : PhaseStatus.NONE;

      if (
        nextStart?.getTime() !== tl.startDate?.getTime() ||
        nextEnd?.getTime() !== tl.endDate?.getTime() ||
        nextPct !== tl.progressPct ||
        nextPhaseStatus !== tl.phaseStatus
      ) {
        await db.projectTimeline.update({
          where: { id: tl.id },
          data: {
            startDate: nextStart,
            endDate: nextEnd,
            progressPct: nextPct,
            phaseStatus: nextPhaseStatus,
          },
        });
      }
    }

    phaseEndById.set(tl.id, nextEnd);
    phaseInputs.push({
      phase: tl.phase,
      startDate: nextStart,
      endDate: nextEnd,
      progressPct: nextPct,
      phaseStatus: nextPhaseStatus,
      isApplicable: tl.isApplicable,
      datesLocked: tl.datesLocked,
    });
  }

  // Update scheduleWarning flags on tasks when a locked phase end date precedes task due date
  const devPhase = project.timelines.find((t) => t.phase === PhaseType.DEVELOPMENT);
  const uatPhase = project.timelines.find((t) => t.phase === PhaseType.SIT_UAT);
  for (const task of project.tasks) {
    const fallbackTlId =
      task.timelineId ??
      (task.stage === LifecycleStatus.SIT_UAT ? uatPhase?.id : devPhase?.id) ??
      null;
    const phaseEnd = fallbackTlId ? (phaseEndById.get(fallbackTlId) ?? null) : null;
    const warn = computeTaskScheduleWarning(task, phaseEnd);
    if (warn !== task.scheduleWarning) {
      await db.toDoTask.update({
        where: { id: task.id },
        data: { scheduleWarning: warn },
      });
    }
  }

  if (
    project.lifecycleStatus !== LifecycleStatus.LIVE &&
    project.lifecycleStatus !== LifecycleStatus.RETIRED
  ) {
    const overallProgress = computeWeightedProjectProgress(phaseInputs, weights);
    const recommendedStatus = computeRecommendedProjectStatus(
      project.lifecycleStatus,
      phaseInputs,
      project.tasks,
    );
    await db.project.update({
      where: { id: project.id },
      data: { overallProgress, recommendedStatus },
    });
  }
}
