"use server";

import {
  AuditAction,
  ChangeSource,
  LifecycleStatus,
  PhaseStatus,
  PhaseType,
  Priority,
} from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { normalizeDate } from "../excel/normalize/dates";
import { normKey } from "../excel/normalize/text";
import { getActivePicId } from "../services/active-pic";
import { recordAuditLog } from "../services/audit";
import { recomputeProjectRollup } from "../services/reconciler-service";

export interface ActionResult<T = unknown> {
  ok: boolean;
  error?: string;
  data?: T;
}

const lifecycleValues = Object.values(LifecycleStatus) as [
  LifecycleStatus,
  ...LifecycleStatus[],
];
const priorityValues = Object.values(Priority) as [Priority, ...Priority[]];
const phaseStatusValues = Object.values(PhaseStatus) as [
  PhaseStatus,
  ...PhaseStatus[],
];

const createProjectSchema = z.object({
  projectName: z.string().min(3, "Project name must be at least 3 characters"),
  businessUnit: z.string().optional().nullable(),
  lifecycleStatus: z.enum(lifecycleValues).default(LifecycleStatus.NOT_STARTED),
  priority: z.enum(priorityValues).default(Priority.MEDIUM),
  leadPicId: z.string().optional().nullable(),
  targetGoLiveDate: z.string().optional().nullable(),
  description: z.string().optional().nullable(),
});

export async function createProjectAction(
  raw: z.input<typeof createProjectSchema>,
): Promise<ActionResult<{ id: string }>> {
  const parsed = createProjectSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  const input = parsed.data;
  const actorId = await getActivePicId();
  const sourceKey = normKey(input.projectName);

  const dup = await prisma.project.findUnique({ where: { sourceKey } });
  if (dup) {
    return { ok: false, error: `Project "${dup.projectName}" already exists (${dup.projectCode})` };
  }

  const codes = await prisma.project.findMany({ select: { projectCode: true } });
  let maxSeq = 0;
  for (const c of codes) {
    const m = c.projectCode.match(/^PRJ-(\d+)$/);
    if (m) maxSeq = Math.max(maxSeq, +m[1]);
  }
  const projectCode = `PRJ-${String(maxSeq + 1).padStart(3, "0")}`;
  const targetDate = input.targetGoLiveDate
    ? normalizeDate(input.targetGoLiveDate, false).date
    : null;

  const created = await prisma.$transaction(async (tx) => {
    const p = await tx.project.create({
      data: {
        projectCode,
        sourceKey,
        projectName: input.projectName.trim(),
        businessUnit: input.businessUnit?.trim() || null,
        lifecycleStatus: input.lifecycleStatus,
        priority: input.priority,
        leadPicId: input.leadPicId || null,
        targetGoLiveDate: targetDate,
        description: input.description?.trim() || null,
        isUnregistered: false,
        manualWebOverride: true,
        timelines: {
          create: [
            { phase: PhaseType.DEVELOPMENT, picId: input.leadPicId || null },
            { phase: PhaseType.TMP, picId: input.leadPicId || null, isApplicable: false },
            { phase: PhaseType.SIT_UAT, picId: input.leadPicId || null },
            { phase: PhaseType.RCB, picId: input.leadPicId || null },
            { phase: PhaseType.GO_LIVE, picId: input.leadPicId || null, endDate: targetDate },
          ],
        },
      },
    });

    await recordAuditLog(tx, {
      entityType: "Project",
      entityId: p.id,
      action: AuditAction.CREATE,
      source: ChangeSource.WEB,
      changedById: actorId,
      after: { projectCode: p.projectCode, projectName: p.projectName, status: p.lifecycleStatus },
    });
    return p;
  });

  revalidatePath("/", "layout");
  return { ok: true, data: { id: created.id } };
}

const updateProjectSchema = z.object({
  id: z.string().min(1),
  projectName: z.string().min(3).optional(),
  businessUnit: z.string().optional().nullable(),
  lifecycleStatus: z.enum(lifecycleValues).optional(),
  priority: z.enum(priorityValues).optional(),
  leadPicId: z.string().optional().nullable(),
  targetGoLiveDate: z.string().optional().nullable(),
  description: z.string().optional().nullable(),
  isUnregistered: z.boolean().optional(),
});

export async function updateProjectAction(
  raw: z.input<typeof updateProjectSchema>,
): Promise<ActionResult> {
  const parsed = updateProjectSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  const { id, ...patch } = parsed.data;
  const actorId = await getActivePicId();

  await prisma.$transaction(async (tx) => {
    const before = await tx.project.findUniqueOrThrow({ where: { id } });
    const data: Record<string, unknown> = { manualWebOverride: true };
    if (patch.projectName !== undefined) data.projectName = patch.projectName.trim();
    if (patch.businessUnit !== undefined) data.businessUnit = patch.businessUnit?.trim() || null;
    if (patch.lifecycleStatus !== undefined) {
      data.lifecycleStatus = patch.lifecycleStatus;
      if (patch.lifecycleStatus === LifecycleStatus.LIVE) {
        data.overallProgress = 100;
        data.recommendedStatus = null;
      }
    }
    if (patch.priority !== undefined) data.priority = patch.priority;
    if (patch.leadPicId !== undefined) data.leadPicId = patch.leadPicId || null;
    if (patch.targetGoLiveDate !== undefined) {
      data.targetGoLiveDate = patch.targetGoLiveDate
        ? normalizeDate(patch.targetGoLiveDate, false).date
        : null;
    }
    if (patch.description !== undefined) data.description = patch.description?.trim() || null;
    if (patch.isUnregistered !== undefined) data.isUnregistered = patch.isUnregistered;

    const after = await tx.project.update({ where: { id }, data });
    await recordAuditLog(tx, {
      entityType: "Project",
      entityId: id,
      action: AuditAction.UPDATE,
      source: ChangeSource.WEB,
      changedById: actorId,
      before: {
        projectName: before.projectName,
        businessUnit: before.businessUnit,
        lifecycleStatus: before.lifecycleStatus,
        priority: before.priority,
        leadPicId: before.leadPicId,
        targetGoLiveDate: before.targetGoLiveDate,
        isUnregistered: before.isUnregistered,
      },
      after: {
        projectName: after.projectName,
        businessUnit: after.businessUnit,
        lifecycleStatus: after.lifecycleStatus,
        priority: after.priority,
        leadPicId: after.leadPicId,
        targetGoLiveDate: after.targetGoLiveDate,
        isUnregistered: after.isUnregistered,
      },
    });
  });

  revalidatePath("/", "layout");
  return { ok: true };
}

const updatePhaseSchema = z.object({
  timelineId: z.string().min(1),
  startDate: z.string().optional().nullable(),
  endDate: z.string().optional().nullable(),
  phaseStatus: z.enum(phaseStatusValues).optional(),
  isApplicable: z.boolean().optional(),
  datesLocked: z.boolean().optional(),
});

export async function updateProjectPhaseAction(
  raw: z.input<typeof updatePhaseSchema>,
): Promise<ActionResult> {
  const parsed = updatePhaseSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid phase input" };
  }
  const { timelineId, ...patch } = parsed.data;
  const actorId = await getActivePicId();

  await prisma.$transaction(async (tx) => {
    const before = await tx.projectTimeline.findUniqueOrThrow({
      where: { id: timelineId },
    });

    const data: Record<string, unknown> = {};
    if (patch.startDate !== undefined) {
      data.startDate = patch.startDate ? normalizeDate(patch.startDate, false).date : null;
      data.datesLocked = true;
    }
    if (patch.endDate !== undefined) {
      data.endDate = patch.endDate ? normalizeDate(patch.endDate, false).date : null;
      data.datesLocked = true;
    }
    if (patch.phaseStatus !== undefined) {
      data.phaseStatus = patch.phaseStatus;
      if (patch.phaseStatus === PhaseStatus.DONE) data.progressPct = 100;
    }
    if (patch.isApplicable !== undefined) data.isApplicable = patch.isApplicable;
    if (patch.datesLocked !== undefined) data.datesLocked = patch.datesLocked;

    const after = await tx.projectTimeline.update({ where: { id: timelineId }, data });

    await recordAuditLog(tx, {
      entityType: "ProjectTimeline",
      entityId: timelineId,
      action: AuditAction.UPDATE,
      source: ChangeSource.WEB,
      changedById: actorId,
      before: {
        startDate: before.startDate,
        endDate: before.endDate,
        phaseStatus: before.phaseStatus,
        isApplicable: before.isApplicable,
      },
      after: {
        startDate: after.startDate,
        endDate: after.endDate,
        phaseStatus: after.phaseStatus,
        isApplicable: after.isApplicable,
      },
    });

    await recomputeProjectRollup(tx, before.projectId);
  });

  revalidatePath("/", "layout");
  return { ok: true };
}
