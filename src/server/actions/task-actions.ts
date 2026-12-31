"use server";

import {
  AuditAction,
  ChangeSource,
  LifecycleStatus,
  PhaseType,
  Priority,
  TaskOrigin,
  TaskStatus,
} from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { authorizeProjectEdit } from "@/lib/rbac-server";
import { safeRevalidatePath } from "@/lib/revalidate";
import { normalizeDate, todayUtc, toIsoDate } from "../excel/normalize/dates";
import { normKey } from "../excel/normalize/text";
import { withAudit } from "../services/audit";
import { recomputeProjectRollup } from "../services/reconciler-service";
import type { ActionResult } from "./project-actions";

const priorityValues = Object.values(Priority) as [Priority, ...Priority[]];
const taskStatusValues = Object.values(TaskStatus) as [TaskStatus, ...TaskStatus[]];
const lifecycleValues = Object.values(LifecycleStatus) as [
  LifecycleStatus,
  ...LifecycleStatus[],
];
const INVALID_DATE_RANGE_ERROR = "Target Date tidak boleh sebelum Start Date.";

/** Deterministic status -> progressPct mapping (progress slider removed from UI). */
function statusToProgressPct(status: TaskStatus): number {
  switch (status) {
    case TaskStatus.DONE:
      return 100;
    case TaskStatus.REVIEW:
      return 80;
    case TaskStatus.IN_PROGRESS:
    case TaskStatus.BLOCKED:
      return 50;
    case TaskStatus.TODO:
    default:
      return 0;
  }
}

const createTaskSchema = z.object({
  projectId: z.string().min(1, "Select a project"),
  picId: z.string().optional().nullable(), // Ignored when project already has leadPicId (1 Project - 1 PIC)
  taskTitle: z.string().min(2, "Task title is required"),
  priority: z.enum(priorityValues).default(Priority.MEDIUM),
  stage: z.enum(lifecycleValues).default(LifecycleStatus.DEVELOPMENT),
  status: z.enum(taskStatusValues).optional(),
  startDate: z.string().optional().nullable(),
  dueDate: z.string().optional().nullable(),
  progressPct: z.number().int().min(0).max(100).optional(),
});

export async function createTaskAction(
  raw: z.input<typeof createTaskSchema>,
): Promise<ActionResult<{ id: string }>> {
  const parsed = createTaskSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid task input" };
  }
  const input = parsed.data;

  const projTarget = await prisma.project.findUnique({
    where: { id: input.projectId },
    select: { leadPicId: true },
  });
  if (!projTarget) return { ok: false, error: "Project not found" };
  const guard = await authorizeProjectEdit(projTarget.leadPicId);
  if (!guard.ok) return { ok: false, error: guard.error };

  const resolvedStatus =
    input.status ??
    (input.progressPct !== undefined
      ? input.progressPct >= 100
        ? TaskStatus.DONE
        : input.progressPct > 0
          ? TaskStatus.IN_PROGRESS
          : TaskStatus.TODO
      : TaskStatus.TODO);
  const resolvedProgress =
    input.progressPct !== undefined
      ? input.progressPct
      : statusToProgressPct(resolvedStatus);

  // Resolve and validate dates before writing to DB (YYYY-MM-DD UTC comparison)
  const today = todayUtc();
  const parsedStart =
    (input.startDate ? normalizeDate(input.startDate, false).date : null) ??
    today;
  const parsedDue =
    (input.dueDate ? normalizeDate(input.dueDate, false).date : null) ??
    new Date(parsedStart.getTime() + 7 * 86_400_000);
  const startIso = toIsoDate(parsedStart);
  const dueIso = toIsoDate(parsedDue);
  if (startIso && dueIso && dueIso < startIso) {
    return { ok: false, error: INVALID_DATE_RANGE_ERROR };
  }

  const created = await withAudit(async (tx) => {
    const project = await tx.project.findUniqueOrThrow({
      where: { id: input.projectId },
      include: { timelines: true },
    });

    // Enforce 1 Project — 1 PIC — Many Tasks
    const effectivePicId = project.leadPicId ?? input.picId ?? null;
    const pic = effectivePicId
      ? await tx.pic.findUnique({ where: { id: effectivePicId } })
      : null;

    if (!project.leadPicId && pic) {
      await tx.project.update({
        where: { id: project.id },
        data: { leadPicId: pic.id },
      });
    }

    const targetPhase =
      input.stage === LifecycleStatus.SIT_UAT
        ? PhaseType.SIT_UAT
        : PhaseType.DEVELOPMENT;
    let timeline = project.timelines.find((t) => t.phase === targetPhase);
    if (!timeline) {
      timeline = await tx.projectTimeline.create({
        data: {
          projectId: project.id,
          phase: targetPhase,
          picId: pic?.id ?? null,
          isApplicable: true,
        },
      });
    } else if (!timeline.isApplicable || timeline.picId !== (pic?.id ?? null)) {
      timeline = await tx.projectTimeline.update({
        where: { id: timeline.id },
        data: {
          isApplicable: true,
          picId: pic?.id ?? null,
        },
      });
    }

    const uniqueSuffix = Date.now().toString(36);
    const sourceKey = `${project.sourceKey}|${pic?.sourceKey ?? "unassigned"}|${normKey(input.taskTitle)}|${uniqueSuffix}`;

    const task = await tx.toDoTask.create({
      data: {
        sourceKey,
        projectId: project.id,
        timelineId: timeline.id,
        picId: pic?.id ?? null,
        taskTitle: input.taskTitle.trim(),
        priority: input.priority,
        stage: input.stage,
        status: resolvedStatus,
        startDate: parsedStart,
        dueDate: parsedDue,
        progressPct: resolvedProgress,
        origin: TaskOrigin.WEB,
        manualWebOverride: true,
      },
    });

    await recomputeProjectRollup(tx, project.id);

    return {
      entityType: "ToDoTask",
      entityId: task.id,
      action: AuditAction.CREATE,
      source: ChangeSource.WEB,
      after: {
        taskTitle: task.taskTitle,
        projectId: task.projectId,
        picId: task.picId,
        timelineId: task.timelineId,
        status: task.status,
        progressPct: task.progressPct,
        startDate: task.startDate,
        dueDate: task.dueDate,
      },
      result: task,
    };
  });

  safeRevalidatePath("/", "layout");
  return { ok: true, data: { id: created.id } };
}

const updateTaskSchema = z.object({
  id: z.string().min(1),
  taskTitle: z.string().min(2).optional(),
  picId: z.string().optional().nullable(),
  priority: z.enum(priorityValues).optional(),
  status: z.enum(taskStatusValues).optional(),
  stage: z.enum(lifecycleValues).optional().nullable(),
  startDate: z.string().optional().nullable(),
  dueDate: z.string().optional().nullable(),
  progressPct: z.number().int().min(0).max(100).optional(),
  blockerNotes: z.string().optional().nullable(),
  lastActivity: z.string().optional().nullable(),
});

export async function updateTaskAction(
  raw: z.input<typeof updateTaskSchema>,
): Promise<ActionResult> {
  const parsed = updateTaskSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid task update" };
  }
  const { id, ...patch } = parsed.data;

  const taskTarget = await prisma.toDoTask.findUnique({
    where: { id },
    include: { project: { select: { leadPicId: true } } },
  });
  if (!taskTarget) return { ok: false, error: "Task not found" };
  const guard = await authorizeProjectEdit(taskTarget.project.leadPicId);
  if (!guard.ok) return { ok: false, error: guard.error };

  // Validate date range on create/partial update (compare resulting YYYY-MM-DD)
  if (patch.startDate !== undefined || patch.dueDate !== undefined) {
    const resolvedStart =
      patch.startDate !== undefined
        ? patch.startDate
          ? normalizeDate(patch.startDate, false).date
          : null
        : taskTarget.startDate;
    const resolvedDue =
      patch.dueDate !== undefined
        ? patch.dueDate
          ? normalizeDate(patch.dueDate, false).date
          : null
        : taskTarget.dueDate;
    const startIso = toIsoDate(resolvedStart);
    const dueIso = toIsoDate(resolvedDue);
    if (startIso && dueIso && dueIso < startIso) {
      return { ok: false, error: INVALID_DATE_RANGE_ERROR };
    }
  }

  await withAudit(async (tx) => {
    const before = await tx.toDoTask.findUniqueOrThrow({
      where: { id },
      include: { project: { select: { leadPicId: true } } },
    });

    const data: Record<string, unknown> = { manualWebOverride: true };
    if (patch.taskTitle !== undefined) data.taskTitle = patch.taskTitle.trim();
    // Enforce 1 Project — 1 PIC: lock picId to project's leadPicId if present
    if (before.project.leadPicId) {
      data.picId = before.project.leadPicId;
    } else if (patch.picId !== undefined) {
      data.picId = patch.picId || null;
    }
    if (patch.priority !== undefined) data.priority = patch.priority;
    if (patch.stage !== undefined) data.stage = patch.stage;
    if (patch.startDate !== undefined) {
      data.startDate = patch.startDate ? normalizeDate(patch.startDate, false).date : null;
    }
    if (patch.dueDate !== undefined) {
      data.dueDate = patch.dueDate ? normalizeDate(patch.dueDate, false).date : null;
    }
    if (patch.blockerNotes !== undefined) data.blockerNotes = patch.blockerNotes?.trim() || null;
    if (patch.lastActivity !== undefined) data.lastActivity = patch.lastActivity?.trim() || null;

    if (patch.status !== undefined) {
      data.status = patch.status;
      data.progressPct =
        patch.progressPct !== undefined
          ? patch.progressPct
          : statusToProgressPct(patch.status);
    } else if (patch.progressPct !== undefined) {
      data.progressPct = patch.progressPct;
      if (before.status !== TaskStatus.BLOCKED) {
        data.status =
          patch.progressPct >= 100
            ? TaskStatus.DONE
            : patch.progressPct > 0
              ? TaskStatus.IN_PROGRESS
              : TaskStatus.TODO;
      }
    }

    const after = await tx.toDoTask.update({ where: { id }, data });
    await recomputeProjectRollup(tx, before.projectId);

    return {
      entityType: "ToDoTask",
      entityId: id,
      action: AuditAction.UPDATE,
      source: ChangeSource.WEB,
      before: {
        taskTitle: before.taskTitle,
        picId: before.picId,
        priority: before.priority,
        status: before.status,
        startDate: before.startDate,
        dueDate: before.dueDate,
        progressPct: before.progressPct,
      },
      after: {
        taskTitle: after.taskTitle,
        picId: after.picId,
        priority: after.priority,
        status: after.status,
        startDate: after.startDate,
        dueDate: after.dueDate,
        progressPct: after.progressPct,
      },
      result: undefined,
    };
  });

  safeRevalidatePath("/", "layout");
  return { ok: true };
}

const deleteTaskIdSchema = z.string().min(1, "Task ID is required");

export async function deleteTaskAction(id: string): Promise<ActionResult> {
  const parsed = deleteTaskIdSchema.safeParse(id);
  if (!parsed.success) {
    return { ok: false, error: "Invalid task ID" };
  }

  const taskTarget = await prisma.toDoTask.findUnique({
    where: { id: parsed.data },
    include: { project: { select: { leadPicId: true } } },
  });
  if (!taskTarget) return { ok: false, error: "Task not found" };
  const guard = await authorizeProjectEdit(taskTarget.project.leadPicId);
  if (!guard.ok) return { ok: false, error: guard.error };

  await withAudit(async (tx) => {
    const before = await tx.toDoTask.findUniqueOrThrow({ where: { id: parsed.data } });
    await tx.toDoTask.delete({ where: { id: parsed.data } });
    await recomputeProjectRollup(tx, before.projectId);

    return {
      entityType: "ToDoTask",
      entityId: parsed.data,
      action: AuditAction.DELETE,
      source: ChangeSource.WEB,
      before: { taskTitle: before.taskTitle, projectId: before.projectId },
      result: undefined,
    };
  });
  safeRevalidatePath("/", "layout");
  return { ok: true };
}
