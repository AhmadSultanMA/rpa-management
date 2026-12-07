"use server";

import {
  AuditAction,
  ChangeSource,
  LifecycleStatus,
  PhaseStatus,
  PhaseType,
  Priority,
} from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { safeRevalidatePath } from "@/lib/revalidate";
import { normalizeDate } from "../excel/normalize/dates";
import { normKey } from "../excel/normalize/text";
import { withAudit } from "../services/audit";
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

const referenceItemSchema = z.object({
  folderName: z.string().trim().min(1, "Folder name is required"),
  folderUrl: z.string().trim().min(1, "Folder link / URL is required"),
});

function parseOptionalDate(raw: string | null | undefined): Date | null {
  if (!raw || !raw.trim()) return null;
  return normalizeDate(raw, false).date;
}

function trimOrNull(raw: string | null | undefined): string | null {
  const s = raw?.trim();
  return s ? s : null;
}

const createProjectSchema = z.object({
  projectName: z.string().min(3, "Project name must be at least 3 characters"),
  businessUnit: z.string().optional().nullable(),
  lifecycleStatus: z.enum(lifecycleValues).default(LifecycleStatus.NOT_STARTED),
  priority: z.enum(priorityValues).default(Priority.MEDIUM),
  description: z.string().optional().nullable(),
  interconnection: z.string().optional().nullable(),
  requiredSoftware: z.string().optional().nullable(),
  productOwnerUnit: z.string().optional().nullable(),
  picUserName: z.string().optional().nullable(),
  picUserContact: z.string().optional().nullable(),
  picPmoName: z.string().optional().nullable(),
  picPmName: z.string().optional().nullable(),
  leadPicId: z.string().optional().nullable(),
  picIdgName: z.string().optional().nullable(),
  crName: z.string().optional().nullable(),
  crDate: z.string().optional().nullable(),
  projectRefCode: z.string().optional().nullable(),
  projectRefRaw: z.string().optional().nullable(),
  startDate: z.string().optional().nullable(),
  endDate: z.string().optional().nullable(),
  targetGoLiveDate: z.string().optional().nullable(),
  goLiveDate: z.string().optional().nullable(),
  packageVersion: z.string().optional().nullable(),
  progressNote: z.string().optional().nullable(),
  references: z.array(referenceItemSchema).optional().default([]),
});

export async function createProjectAction(
  raw: z.input<typeof createProjectSchema>,
): Promise<ActionResult<{ id: string }>> {
  const parsed = createProjectSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  const input = parsed.data;
  const sourceKey = normKey(input.projectName);

  const dup = await prisma.project.findUnique({ where: { sourceKey } });
  if (dup) {
    return {
      ok: false,
      error: `Project "${dup.projectName}" already exists (${dup.projectCode})`,
    };
  }

  const codes = await prisma.project.findMany({ select: { projectCode: true } });
  let maxSeq = 0;
  for (const c of codes) {
    const m = c.projectCode.match(/^PRJ-(\d+)$/);
    if (m) maxSeq = Math.max(maxSeq, +m[1]);
  }
  const projectCode = `PRJ-${String(maxSeq + 1).padStart(3, "0")}`;
  const targetDate = parseOptionalDate(input.targetGoLiveDate);

  const created = await withAudit(async (tx) => {
    const p = await tx.project.create({
      data: {
        projectCode,
        sourceKey,
        projectName: input.projectName.trim(),
        businessUnit: trimOrNull(input.businessUnit),
        lifecycleStatus: input.lifecycleStatus,
        priority: input.priority,
        description: trimOrNull(input.description),
        interconnection: trimOrNull(input.interconnection),
        requiredSoftware: trimOrNull(input.requiredSoftware),
        productOwnerUnit: trimOrNull(input.productOwnerUnit),
        picUserName: trimOrNull(input.picUserName),
        picUserContact: trimOrNull(input.picUserContact),
        picPmoName: trimOrNull(input.picPmoName),
        picPmName: trimOrNull(input.picPmName),
        leadPicId: input.leadPicId || null,
        picIdgName: trimOrNull(input.picIdgName),
        crName: trimOrNull(input.crName),
        crDate: parseOptionalDate(input.crDate),
        projectRefCode: trimOrNull(input.projectRefCode),
        projectRefRaw: trimOrNull(input.projectRefRaw),
        startDate: parseOptionalDate(input.startDate),
        endDate: parseOptionalDate(input.endDate),
        targetGoLiveDate: targetDate,
        goLiveDate: parseOptionalDate(input.goLiveDate),
        packageVersion: trimOrNull(input.packageVersion),
        progressNote: trimOrNull(input.progressNote),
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
        ...(input.references.length > 0
          ? {
              references: {
                create: input.references.map((ref, idx) => ({
                  folderName: ref.folderName,
                  folderUrl: ref.folderUrl,
                  sortOrder: idx,
                })),
              },
            }
          : {}),
      },
    });

    return {
      entityType: "Project",
      entityId: p.id,
      action: AuditAction.CREATE,
      source: ChangeSource.WEB,
      after: {
        projectCode: p.projectCode,
        projectName: p.projectName,
        status: p.lifecycleStatus,
        leadPicId: p.leadPicId,
        picUserName: p.picUserName,
        referencesCount: input.references.length,
      },
      result: p,
    };
  });

  safeRevalidatePath("/", "layout");
  return { ok: true, data: { id: created.id } };
}

const updateProjectSchema = z.object({
  id: z.string().min(1),
  projectName: z.string().min(3).optional(),
  businessUnit: z.string().optional().nullable(),
  lifecycleStatus: z.enum(lifecycleValues).optional(),
  priority: z.enum(priorityValues).optional(),
  description: z.string().optional().nullable(),
  interconnection: z.string().optional().nullable(),
  requiredSoftware: z.string().optional().nullable(),
  productOwnerUnit: z.string().optional().nullable(),
  picUserName: z.string().optional().nullable(),
  picUserContact: z.string().optional().nullable(),
  picPmoName: z.string().optional().nullable(),
  picPmName: z.string().optional().nullable(),
  leadPicId: z.string().optional().nullable(),
  picIdgName: z.string().optional().nullable(),
  crName: z.string().optional().nullable(),
  crDate: z.string().optional().nullable(),
  projectRefCode: z.string().optional().nullable(),
  projectRefRaw: z.string().optional().nullable(),
  startDate: z.string().optional().nullable(),
  endDate: z.string().optional().nullable(),
  targetGoLiveDate: z.string().optional().nullable(),
  goLiveDate: z.string().optional().nullable(),
  packageVersion: z.string().optional().nullable(),
  progressNote: z.string().optional().nullable(),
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

  await withAudit(async (tx) => {
    const before = await tx.project.findUniqueOrThrow({ where: { id } });
    const data: Record<string, unknown> = { manualWebOverride: true };

    if (patch.projectName !== undefined) data.projectName = patch.projectName.trim();
    if (patch.businessUnit !== undefined) data.businessUnit = trimOrNull(patch.businessUnit);
    if (patch.lifecycleStatus !== undefined) {
      data.lifecycleStatus = patch.lifecycleStatus;
      if (patch.lifecycleStatus === LifecycleStatus.LIVE) {
        data.overallProgress = 100;
        data.recommendedStatus = null;
      }
    }
    if (patch.priority !== undefined) data.priority = patch.priority;
    if (patch.description !== undefined) data.description = trimOrNull(patch.description);
    if (patch.interconnection !== undefined)
      data.interconnection = trimOrNull(patch.interconnection);
    if (patch.requiredSoftware !== undefined)
      data.requiredSoftware = trimOrNull(patch.requiredSoftware);
    if (patch.productOwnerUnit !== undefined)
      data.productOwnerUnit = trimOrNull(patch.productOwnerUnit);
    if (patch.picUserName !== undefined) data.picUserName = trimOrNull(patch.picUserName);
    if (patch.picUserContact !== undefined)
      data.picUserContact = trimOrNull(patch.picUserContact);
    if (patch.picPmoName !== undefined) data.picPmoName = trimOrNull(patch.picPmoName);
    if (patch.picPmName !== undefined) data.picPmName = trimOrNull(patch.picPmName);
    if (patch.leadPicId !== undefined) data.leadPicId = patch.leadPicId || null;
    if (patch.picIdgName !== undefined) data.picIdgName = trimOrNull(patch.picIdgName);
    if (patch.crName !== undefined) data.crName = trimOrNull(patch.crName);
    if (patch.crDate !== undefined) data.crDate = parseOptionalDate(patch.crDate);
    if (patch.projectRefCode !== undefined)
      data.projectRefCode = trimOrNull(patch.projectRefCode);
    if (patch.projectRefRaw !== undefined)
      data.projectRefRaw = trimOrNull(patch.projectRefRaw);
    if (patch.startDate !== undefined) data.startDate = parseOptionalDate(patch.startDate);
    if (patch.endDate !== undefined) data.endDate = parseOptionalDate(patch.endDate);
    if (patch.targetGoLiveDate !== undefined)
      data.targetGoLiveDate = parseOptionalDate(patch.targetGoLiveDate);
    if (patch.goLiveDate !== undefined) data.goLiveDate = parseOptionalDate(patch.goLiveDate);
    if (patch.packageVersion !== undefined)
      data.packageVersion = trimOrNull(patch.packageVersion);
    if (patch.progressNote !== undefined)
      data.progressNote = trimOrNull(patch.progressNote);
    if (patch.isUnregistered !== undefined)
      data.isUnregistered = patch.isUnregistered;

    const after = await tx.project.update({ where: { id }, data });

    // Enforce 1 Project — 1 PIC — Many Tasks: align all project tasks & timelines when leadPicId changes
    if (patch.leadPicId !== undefined && after.leadPicId !== before.leadPicId) {
      await tx.toDoTask.updateMany({
        where: { projectId: id },
        data: { picId: after.leadPicId },
      });
      await tx.projectTimeline.updateMany({
        where: { projectId: id },
        data: { picId: after.leadPicId },
      });
    }

    return {
      entityType: "Project",
      entityId: id,
      action: AuditAction.UPDATE,
      source: ChangeSource.WEB,
      before: {
        projectName: before.projectName,
        businessUnit: before.businessUnit,
        lifecycleStatus: before.lifecycleStatus,
        priority: before.priority,
        leadPicId: before.leadPicId,
        picUserName: before.picUserName,
        picUserContact: before.picUserContact,
        picPmoName: before.picPmoName,
        picPmName: before.picPmName,
        picIdgName: before.picIdgName,
        productOwnerUnit: before.productOwnerUnit,
        crName: before.crName,
        crDate: before.crDate,
        projectRefCode: before.projectRefCode,
        projectRefRaw: before.projectRefRaw,
        startDate: before.startDate,
        endDate: before.endDate,
        targetGoLiveDate: before.targetGoLiveDate,
        goLiveDate: before.goLiveDate,
        packageVersion: before.packageVersion,
        progressNote: before.progressNote,
        isUnregistered: before.isUnregistered,
      },
      after: {
        projectName: after.projectName,
        businessUnit: after.businessUnit,
        lifecycleStatus: after.lifecycleStatus,
        priority: after.priority,
        leadPicId: after.leadPicId,
        picUserName: after.picUserName,
        picUserContact: after.picUserContact,
        picPmoName: after.picPmoName,
        picPmName: after.picPmName,
        picIdgName: after.picIdgName,
        productOwnerUnit: after.productOwnerUnit,
        crName: after.crName,
        crDate: after.crDate,
        projectRefCode: after.projectRefCode,
        projectRefRaw: after.projectRefRaw,
        startDate: after.startDate,
        endDate: after.endDate,
        targetGoLiveDate: after.targetGoLiveDate,
        goLiveDate: after.goLiveDate,
        packageVersion: after.packageVersion,
        progressNote: after.progressNote,
        isUnregistered: after.isUnregistered,
      },
      result: undefined,
    };
  });

  safeRevalidatePath("/", "layout");
  return { ok: true };
}

// ───────────────────────────── ProjectReference CRUD (1 Project -> Many References) ─────────────────────────────

const createRefSchema = z.object({
  projectId: z.string().min(1, "Project ID is required"),
  folderName: z.string().trim().min(1, "Folder name is required"),
  folderUrl: z.string().trim().min(1, "Folder link / URL is required"),
});

export async function createProjectReferenceAction(
  raw: z.input<typeof createRefSchema>,
): Promise<ActionResult<{ id: string }>> {
  const parsed = createRefSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid reference input" };
  }
  const input = parsed.data;

  const created = await withAudit(async (tx) => {
    await tx.project.findUniqueOrThrow({ where: { id: input.projectId } });
    const count = await tx.projectReference.count({
      where: { projectId: input.projectId },
    });
    const ref = await tx.projectReference.create({
      data: {
        projectId: input.projectId,
        folderName: input.folderName,
        folderUrl: input.folderUrl,
        sortOrder: count,
      },
    });
    return {
      entityType: "ProjectReference",
      entityId: ref.id,
      action: AuditAction.CREATE,
      source: ChangeSource.WEB,
      after: {
        projectId: ref.projectId,
        folderName: ref.folderName,
        folderUrl: ref.folderUrl,
      },
      result: ref,
    };
  });

  safeRevalidatePath("/", "layout");
  return { ok: true, data: { id: created.id } };
}

const updateRefSchema = z.object({
  id: z.string().min(1, "Reference ID is required"),
  folderName: z.string().trim().min(1, "Folder name is required"),
  folderUrl: z.string().trim().min(1, "Folder link / URL is required"),
});

export async function updateProjectReferenceAction(
  raw: z.input<typeof updateRefSchema>,
): Promise<ActionResult> {
  const parsed = updateRefSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid reference update" };
  }
  const input = parsed.data;

  await withAudit(async (tx) => {
    const before = await tx.projectReference.findUniqueOrThrow({
      where: { id: input.id },
    });
    const after = await tx.projectReference.update({
      where: { id: input.id },
      data: {
        folderName: input.folderName,
        folderUrl: input.folderUrl,
      },
    });
    return {
      entityType: "ProjectReference",
      entityId: input.id,
      action: AuditAction.UPDATE,
      source: ChangeSource.WEB,
      before: {
        folderName: before.folderName,
        folderUrl: before.folderUrl,
      },
      after: {
        folderName: after.folderName,
        folderUrl: after.folderUrl,
      },
      result: undefined,
    };
  });

  safeRevalidatePath("/", "layout");
  return { ok: true };
}

const deleteRefSchema = z.object({
  id: z.string().min(1, "Reference ID is required"),
});

export async function deleteProjectReferenceAction(
  raw: z.input<typeof deleteRefSchema> | string,
): Promise<ActionResult> {
  const payload = typeof raw === "string" ? { id: raw } : raw;
  const parsed = deleteRefSchema.safeParse(payload);
  if (!parsed.success) {
    return { ok: false, error: "Invalid reference ID" };
  }

  await withAudit(async (tx) => {
    const before = await tx.projectReference.findUniqueOrThrow({
      where: { id: parsed.data.id },
    });
    await tx.projectReference.delete({ where: { id: parsed.data.id } });
    return {
      entityType: "ProjectReference",
      entityId: parsed.data.id,
      action: AuditAction.DELETE,
      source: ChangeSource.WEB,
      before: {
        projectId: before.projectId,
        folderName: before.folderName,
        folderUrl: before.folderUrl,
      },
      result: undefined,
    };
  });

  safeRevalidatePath("/", "layout");
  return { ok: true };
}

// ───────────────────────────── ProjectTimeline Phase & Project Delete ─────────────────────────────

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

  await withAudit(async (tx) => {
    const before = await tx.projectTimeline.findUniqueOrThrow({
      where: { id: timelineId },
    });

    const data: Record<string, unknown> = {};
    if (patch.startDate !== undefined) {
      data.startDate = patch.startDate
        ? normalizeDate(patch.startDate, false).date
        : null;
      data.datesLocked = true;
    }
    if (patch.endDate !== undefined) {
      data.endDate = patch.endDate
        ? normalizeDate(patch.endDate, false).date
        : null;
      data.datesLocked = true;
    }
    if (patch.phaseStatus !== undefined) {
      data.phaseStatus = patch.phaseStatus;
      if (patch.phaseStatus === PhaseStatus.DONE) data.progressPct = 100;
    }
    if (patch.isApplicable !== undefined) data.isApplicable = patch.isApplicable;
    if (patch.datesLocked !== undefined) data.datesLocked = patch.datesLocked;

    const after = await tx.projectTimeline.update({ where: { id: timelineId }, data });
    await recomputeProjectRollup(tx, before.projectId);

    return {
      entityType: "ProjectTimeline",
      entityId: timelineId,
      action: AuditAction.UPDATE,
      source: ChangeSource.WEB,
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
      result: undefined,
    };
  });

  safeRevalidatePath("/", "layout");
  return { ok: true };
}

export interface ProjectCascadedCounts {
  timelines: number;
  tasks: number;
  robots: number;
  aliases: number;
  references: number;
}

const deleteProjectSchema = z.object({
  id: z.string().min(1, "Project ID is required"),
});

export async function deleteProjectAction(
  raw: z.input<typeof deleteProjectSchema> | string,
): Promise<ActionResult<{ deletedCounts: ProjectCascadedCounts }>> {
  const payload = typeof raw === "string" ? { id: raw } : raw;
  const parsed = deleteProjectSchema.safeParse(payload);
  if (!parsed.success) {
    return { ok: false, error: "Invalid project ID" };
  }
  const { id } = parsed.data;

  const target = await prisma.project.findUnique({
    where: { id },
    include: {
      _count: {
        select: {
          timelines: true,
          tasks: true,
          robots: true,
          aliases: true,
          references: true,
        },
      },
    },
  });
  if (!target) {
    return { ok: false, error: "Project not found" };
  }

  const deletedCounts: ProjectCascadedCounts = {
    timelines: target._count.timelines,
    tasks: target._count.tasks,
    robots: target._count.robots,
    aliases: target._count.aliases,
    references: target._count.references,
  };

  await withAudit(async (tx) => {
    await tx.project.delete({ where: { id } });
    return {
      entityType: "Project",
      entityId: id,
      action: AuditAction.DELETE,
      source: ChangeSource.WEB,
      before: {
        projectCode: target.projectCode,
        projectName: target.projectName,
        lifecycleStatus: target.lifecycleStatus,
        isUnregistered: target.isUnregistered,
        cascadedCounts: deletedCounts,
      },
      result: undefined,
    };
  });

  safeRevalidatePath("/", "layout");
  return { ok: true, data: { deletedCounts } };
}
