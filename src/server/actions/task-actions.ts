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
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { normalizeDate } from "../excel/normalize/dates";
import { normKey } from "../excel/normalize/text";
import { getActivePicId } from "../services/active-pic";
import { recordAuditLog } from "../services/audit";
import { recomputeProjectRollup } from "../services/reconciler-service";
import type { ActionResult } from "./project-actions";

const priorityValues = Object.values(Priority) as [Priority, ...Priority[]];
const taskStatusValues = Object.values(TaskStatus) as [TaskStatus, ...TaskStatus[]];
const lifecycleValues = Object.values(LifecycleStatus) as [
  LifecycleStatus,
  ...LifecycleStatus[],
];

const createTaskSchema = z.object({
  projectId: z.string().min(1, "Select a project"),
  picId: z.string().optional().nullable(),
  taskTitle: z.string().min(2, "Task title is required"),
  priority: z.enum(priorityValues).default(Priority.MEDIUM),
  stage: z.enum(lifecycleValues).default(LifecycleStatus.DEVELOPMENT),
  startDate: z.string().optional().nullable(),
  dueDate: z.string().optional().nullable(),
  progressPct: z.number().int().min(0).max(100).default(0),
});

export async function createTaskAction(
  raw: z.input<typeof createTaskSchema>,
): Promise<ActionResult<{ id: string }>> {
  const parsed = createTaskSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid task input" };
  }
  const input = parsed.data;
  const actorId = await getActivePicId();

  const status =
    input.progressPct >= 100
      ? TaskStatus.DONE
      : input.progressPct > 0
        ? TaskStatus.IN_PROGRESS
        : TaskStatus.TODO;

  const created = await prisma.$transaction(async (tx) => {
    const project = await tx.project.findUniqueOrThrow({
      where: { id: input.projectId },
      include: { timelines: true },
    });
    const pic = input.picId
      ? await tx.pic.findUnique({ where: { id: input.picId } })
      : null;

    const targetPhase =
      input.stage === LifecycleStatus.SIT_UAT
        ? PhaseType.SIT_UAT
        : PhaseType.DEVELOPMENT;
    const timeline = project.timelines.find((t) => t.phase === targetPhase);

    const uniqueSuffix = Date.now().toString(36);
    const sourceKey = `${project.sourceKey}|${pic?.sourceKey ?? "unassigned"}|${normKey(input.taskTitle)}|${uniqueSuffix}`;

    const task = await tx.toDoTask.create({
      data: {
        sourceKey,
        projectId: project.id,
        timelineId: timeline?.id ?? null,
        picId: pic?.id ?? null,
        taskTitle: input.taskTitle.trim(),
        priority: input.priority,
        stage: input.stage,
        status,
        startDate: input.startDate ? normalizeDate(input.startDate, false).date : null,
        dueDate: input.dueDate ? normalizeDate(input.dueDate, false).date : null,
        progressPct: input.progressPct,
        origin: TaskOrigin.WEB,
        manualWebOverride: true,
      },
    });

    await recordAuditLog(tx, {
      entityType: "ToDoTask",
      entityId: task.id,
      action: AuditAction.CREATE,
      source: ChangeSource.WEB,
      changedById: actorId,
      after: {
        taskTitle: task.taskTitle,
        projectId: task.projectId,
        picId: task.picId,
        status: task.status,
        progressPct: task.progressPct,
      },
    });

    await recomputeProjectRollup(tx, project.id);
    return task;
  });

  revalidatePath("/", "layout");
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
  const actorId = await getActivePicId();

  await prisma.$transaction(async (tx) => {
    const before = await tx.toDoTask.findUniqueOrThrow({ where: { id } });

    const data: Record<string, unknown> = { manualWebOverride: true };
    if (patch.taskTitle !== undefined) data.taskTitle = patch.taskTitle.trim();
    if (patch.picId !== undefined) data.picId = patch.picId || null;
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

    // Interactive slider sync: derive status from progress unless status was explicitly passed
    if (patch.progressPct !== undefined) {
      data.progressPct = patch.progressPct;
      if (patch.status === undefined && before.status !== TaskStatus.BLOCKED) {
        data.status =
          patch.progressPct >= 100
            ? TaskStatus.DONE
            : patch.progressPct > 0
              ? TaskStatus.IN_PROGRESS
              : TaskStatus.TODO;
      }
    }
    if (patch.status !== undefined) {
      data.status = patch.status;
      if (patch.status === TaskStatus.DONE && patch.progressPct === undefined) {
        data.progressPct = 100;
      } else if (patch.status === TaskStatus.TODO && patch.progressPct === undefined) {
        data.progressPct = 0;
      }
    }

    const after = await tx.toDoTask.update({ where: { id }, data });

    await recordAuditLog(tx, {
      entityType: "ToDoTask",
      entityId: id,
      action: AuditAction.UPDATE,
      source: ChangeSource.WEB,
      changedById: actorId,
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
    });

    await recomputeProjectRollup(tx, before.projectId);
  });

  revalidatePath("/", "layout");
  return { ok: true };
}

export async function deleteTaskAction(id: string): Promise<ActionResult> {
  const actorId = await getActivePicId();
  await prisma.$transaction(async (tx) => {
    const before = await tx.toDoTask.findUnique({ where: { id } });
    if (!before) return;
    await tx.toDoTask.delete({ where: { id } });
    await recordAuditLog(tx, {
      entityType: "ToDoTask",
      entityId: id,
      action: AuditAction.DELETE,
      source: ChangeSource.WEB,
      changedById: actorId,
      before: { taskTitle: before.taskTitle, projectId: before.projectId },
    });
    await recomputeProjectRollup(tx, before.projectId);
  });
  revalidatePath("/", "layout");
  return { ok: true };
}
