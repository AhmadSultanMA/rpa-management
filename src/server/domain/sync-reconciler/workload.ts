import { Priority, TaskStatus } from "@prisma/client";

export type WorkloadLevel = "Idle" | "Normal" | "High Load" | "Overload";

export interface WorkloadTaskSpan {
  id: string;
  picId: string;
  startDate: Date | null;
  dueDate: Date | null;
  priority: Priority;
  status: TaskStatus;
}

export interface DailyPicLoad {
  date: string; // YYYY-MM-DD
  activeCount: number;
  highPriorityCount: number;
  level: WorkloadLevel;
}

/**
 * Skill rpa-data-sync-reconciler §3:
 *  - Normal:     1..2 concurrent active tasks
 *  - High Load:  3 concurrent active tasks
 *  - Overload:   > 3 active tasks OR >= 2 HIGH/CRITICAL tasks on the same date
 */
export function classifyDailyLoad(
  activeCount: number,
  highPriorityCount: number,
): WorkloadLevel {
  if (activeCount <= 0) return "Idle";
  if (activeCount > 3 || highPriorityCount >= 2) return "Overload";
  if (activeCount === 3) return "High Load";
  return "Normal";
}

export function computePicDailyWorkload(
  tasks: WorkloadTaskSpan[],
  picId: string,
  rangeStart: Date,
  rangeEnd: Date,
): DailyPicLoad[] {
  const relevant = tasks.filter(
    (t) =>
      t.picId === picId &&
      t.status !== TaskStatus.DONE &&
      t.startDate !== null &&
      t.dueDate !== null,
  );

  const out: DailyPicLoad[] = [];
  const DAY = 86_400_000;
  for (let ms = rangeStart.getTime(); ms <= rangeEnd.getTime(); ms += DAY) {
    let activeCount = 0;
    let highPriorityCount = 0;
    for (const t of relevant) {
      if (t.startDate!.getTime() <= ms && ms <= t.dueDate!.getTime()) {
        activeCount++;
        if (t.priority === Priority.HIGH || t.priority === Priority.CRITICAL) {
          highPriorityCount++;
        }
      }
    }
    out.push({
      date: new Date(ms).toISOString().slice(0, 10),
      activeCount,
      highPriorityCount,
      level: classifyDailyLoad(activeCount, highPriorityCount),
    });
  }
  return out;
}
