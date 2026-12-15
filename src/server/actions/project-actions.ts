"use server";

import {
  AuditAction,
  ChangeSource,
  LifecycleStatus,
  PhaseStatus,
  PhaseType,
  Priority,
  UserRole,
} from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import {
  ACCESS_DENIED_MANAGER_ONLY,
  authorizeOperationalManager,
  authorizeProjectEdit,
} from "@/lib/rbac-server";
import { safeRevalidatePath } from "@/lib/revalidate";
import { normalizeDate } from "../excel/normalize/dates";
import { formatInterconnectionsSummary } from "../excel/normalize/interconnections";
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

const interconnectionItemSchema = z.object({
  connectionName: z.string().trim().min(1, "Connection name is required"),
  ipAddress: z.string().trim().optional().nullable(),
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
  costEfficiencyBefore: z.string().optional().nullable(),
  costEfficiencyAfter: z.string().optional().nullable(),
  productivityBefore: z.string().optional().nullable(),
  productivityAfter: z.string().optional().nullable(),
  processBefore: z.string().optional().nullable(),
  processAfter: z.string().optional().nullable(),
  qualityRiskBefore: z.string().optional().nullable(),
  qualityRiskAfter: z.string().optional().nullable(),
  references: z.array(referenceItemSchema).optional().default([]),
  interconnections: z.array(interconnectionItemSchema).optional().default([]),
});

export async function createProjectAction(
  raw: z.input<typeof createProjectSchema>,
): Promise<ActionResult<{ id: string }>> {
  const guard = await authorizeOperationalManager();
  if (!guard.ok) return { ok: false, error: guard.error };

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
    const resolvedInterconnectionSummary =
      input.interconnections.length > 0
        ? formatInterconnectionsSummary(input.interconnections)
        : trimOrNull(input.interconnection);

    const p = await tx.project.create({
      data: {
        projectCode,
        sourceKey,
        projectName: input.projectName.trim(),
        businessUnit: trimOrNull(input.businessUnit),
        lifecycleStatus: input.lifecycleStatus,
        priority: input.priority,
        description: trimOrNull(input.description),
        interconnection: resolvedInterconnectionSummary,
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
        costEfficiencyBefore: trimOrNull(input.costEfficiencyBefore),
        costEfficiencyAfter: trimOrNull(input.costEfficiencyAfter),
        productivityBefore: trimOrNull(input.productivityBefore),
        productivityAfter: trimOrNull(input.productivityAfter),
        processBefore: trimOrNull(input.processBefore),
        processAfter: trimOrNull(input.processAfter),
        qualityRiskBefore: trimOrNull(input.qualityRiskBefore),
        qualityRiskAfter: trimOrNull(input.qualityRiskAfter),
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
        ...(input.interconnections.length > 0
          ? {
              interconnections: {
                create: input.interconnections.map((ic, idx) => ({
                  connectionName: ic.connectionName,
                  ipAddress: trimOrNull(ic.ipAddress),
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
        interconnectionsCount: input.interconnections.length,
        costEfficiencyBefore: p.costEfficiencyBefore,
        costEfficiencyAfter: p.costEfficiencyAfter,
        productivityBefore: p.productivityBefore,
        productivityAfter: p.productivityAfter,
        processBefore: p.processBefore,
        processAfter: p.processAfter,
        qualityRiskBefore: p.qualityRiskBefore,
        qualityRiskAfter: p.qualityRiskAfter,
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
  costEfficiencyBefore: z.string().optional().nullable(),
  costEfficiencyAfter: z.string().optional().nullable(),
  productivityBefore: z.string().optional().nullable(),
  productivityAfter: z.string().optional().nullable(),
  processBefore: z.string().optional().nullable(),
  processAfter: z.string().optional().nullable(),
  qualityRiskBefore: z.string().optional().nullable(),
  qualityRiskAfter: z.string().optional().nullable(),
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

  const existingProj = await prisma.project.findUnique({
    where: { id },
    select: { leadPicId: true },
  });
  if (!existingProj) {
    return { ok: false, error: "Project not found" };
  }
  const guard = await authorizeProjectEdit(existingProj.leadPicId);
  if (!guard.ok) return { ok: false, error: guard.error };
  if (
    guard.user.role === UserRole.OFFICER &&
    patch.leadPicId !== undefined &&
    (patch.leadPicId || null) !== existingProj.leadPicId
  ) {
    return { ok: false, error: ACCESS_DENIED_MANAGER_ONLY };
  }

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
    if (patch.costEfficiencyBefore !== undefined)
      data.costEfficiencyBefore = trimOrNull(patch.costEfficiencyBefore);
    if (patch.costEfficiencyAfter !== undefined)
      data.costEfficiencyAfter = trimOrNull(patch.costEfficiencyAfter);
    if (patch.productivityBefore !== undefined)
      data.productivityBefore = trimOrNull(patch.productivityBefore);
    if (patch.productivityAfter !== undefined)
      data.productivityAfter = trimOrNull(patch.productivityAfter);
    if (patch.processBefore !== undefined)
      data.processBefore = trimOrNull(patch.processBefore);
    if (patch.processAfter !== undefined)
      data.processAfter = trimOrNull(patch.processAfter);
    if (patch.qualityRiskBefore !== undefined)
      data.qualityRiskBefore = trimOrNull(patch.qualityRiskBefore);
    if (patch.qualityRiskAfter !== undefined)
      data.qualityRiskAfter = trimOrNull(patch.qualityRiskAfter);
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
        costEfficiencyBefore: before.costEfficiencyBefore,
        costEfficiencyAfter: before.costEfficiencyAfter,
        productivityBefore: before.productivityBefore,
        productivityAfter: before.productivityAfter,
        processBefore: before.processBefore,
        processAfter: before.processAfter,
        qualityRiskBefore: before.qualityRiskBefore,
        qualityRiskAfter: before.qualityRiskAfter,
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
        costEfficiencyBefore: after.costEfficiencyBefore,
        costEfficiencyAfter: after.costEfficiencyAfter,
        productivityBefore: after.productivityBefore,
        productivityAfter: after.productivityAfter,
        processBefore: after.processBefore,
        processAfter: after.processAfter,
        qualityRiskBefore: after.qualityRiskBefore,
        qualityRiskAfter: after.qualityRiskAfter,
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

  const proj = await prisma.project.findUnique({
    where: { id: input.projectId },
    select: { leadPicId: true },
  });
  if (!proj) return { ok: false, error: "Project not found" };
  const guard = await authorizeProjectEdit(proj.leadPicId);
  if (!guard.ok) return { ok: false, error: guard.error };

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

  const refTarget = await prisma.projectReference.findUnique({
    where: { id: input.id },
    include: { project: { select: { leadPicId: true } } },
  });
  if (!refTarget) return { ok: false, error: "Reference not found" };
  const guard = await authorizeProjectEdit(refTarget.project.leadPicId);
  if (!guard.ok) return { ok: false, error: guard.error };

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

  const refTarget = await prisma.projectReference.findUnique({
    where: { id: parsed.data.id },
    include: { project: { select: { leadPicId: true } } },
  });
  if (!refTarget) return { ok: false, error: "Reference not found" };
  const guard = await authorizeProjectEdit(refTarget.project.leadPicId);
  if (!guard.ok) return { ok: false, error: guard.error };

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

// ───────────────────────────── ProjectInterconnection CRUD (1 Project -> Many Interconnections) ─────────────────────────────

const createInterconnectionSchema = z.object({
  projectId: z.string().min(1, "Project ID is required"),
  connectionName: z.string().trim().min(1, "Connection name is required"),
  ipAddress: z.string().trim().optional().nullable(),
});

export async function createProjectInterconnectionAction(
  raw: z.input<typeof createInterconnectionSchema>,
): Promise<ActionResult<{ id: string }>> {
  const parsed = createInterconnectionSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid interconnection input",
    };
  }
  const input = parsed.data;

  const proj = await prisma.project.findUnique({
    where: { id: input.projectId },
    select: { leadPicId: true },
  });
  if (!proj) return { ok: false, error: "Project not found" };
  const guard = await authorizeProjectEdit(proj.leadPicId);
  if (!guard.ok) return { ok: false, error: guard.error };

  const created = await withAudit(async (tx) => {
    await tx.project.findUniqueOrThrow({ where: { id: input.projectId } });
    const count = await tx.projectInterconnection.count({
      where: { projectId: input.projectId },
    });
    const item = await tx.projectInterconnection.create({
      data: {
        projectId: input.projectId,
        connectionName: input.connectionName,
        ipAddress: trimOrNull(input.ipAddress),
        sortOrder: count,
      },
    });
    const allItems = await tx.projectInterconnection.findMany({
      where: { projectId: input.projectId },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    });
    await tx.project.update({
      where: { id: input.projectId },
      data: {
        interconnection: formatInterconnectionsSummary(allItems),
        manualWebOverride: true,
      },
    });
    return {
      entityType: "ProjectInterconnection",
      entityId: item.id,
      action: AuditAction.CREATE,
      source: ChangeSource.WEB,
      after: {
        projectId: item.projectId,
        connectionName: item.connectionName,
        ipAddress: item.ipAddress,
      },
      result: item,
    };
  });

  safeRevalidatePath("/", "layout");
  return { ok: true, data: { id: created.id } };
}

const updateInterconnectionSchema = z.object({
  id: z.string().min(1, "Interconnection ID is required"),
  connectionName: z.string().trim().min(1, "Connection name is required"),
  ipAddress: z.string().trim().optional().nullable(),
});

export async function updateProjectInterconnectionAction(
  raw: z.input<typeof updateInterconnectionSchema>,
): Promise<ActionResult> {
  const parsed = updateInterconnectionSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid interconnection update",
    };
  }
  const input = parsed.data;

  const icTarget = await prisma.projectInterconnection.findUnique({
    where: { id: input.id },
    include: { project: { select: { leadPicId: true } } },
  });
  if (!icTarget) return { ok: false, error: "Interconnection not found" };
  const guard = await authorizeProjectEdit(icTarget.project.leadPicId);
  if (!guard.ok) return { ok: false, error: guard.error };

  await withAudit(async (tx) => {
    const before = await tx.projectInterconnection.findUniqueOrThrow({
      where: { id: input.id },
    });
    const after = await tx.projectInterconnection.update({
      where: { id: input.id },
      data: {
        connectionName: input.connectionName,
        ipAddress: trimOrNull(input.ipAddress),
      },
    });
    const allItems = await tx.projectInterconnection.findMany({
      where: { projectId: before.projectId },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    });
    await tx.project.update({
      where: { id: before.projectId },
      data: {
        interconnection: formatInterconnectionsSummary(allItems),
        manualWebOverride: true,
      },
    });
    return {
      entityType: "ProjectInterconnection",
      entityId: input.id,
      action: AuditAction.UPDATE,
      source: ChangeSource.WEB,
      before: {
        connectionName: before.connectionName,
        ipAddress: before.ipAddress,
      },
      after: {
        connectionName: after.connectionName,
        ipAddress: after.ipAddress,
      },
      result: undefined,
    };
  });

  safeRevalidatePath("/", "layout");
  return { ok: true };
}

const deleteInterconnectionSchema = z.object({
  id: z.string().min(1, "Interconnection ID is required"),
});

export async function deleteProjectInterconnectionAction(
  raw: z.input<typeof deleteInterconnectionSchema> | string,
): Promise<ActionResult> {
  const payload = typeof raw === "string" ? { id: raw } : raw;
  const parsed = deleteInterconnectionSchema.safeParse(payload);
  if (!parsed.success) {
    return { ok: false, error: "Invalid interconnection ID" };
  }

  const icTarget = await prisma.projectInterconnection.findUnique({
    where: { id: parsed.data.id },
    include: { project: { select: { leadPicId: true } } },
  });
  if (!icTarget) return { ok: false, error: "Interconnection not found" };
  const guard = await authorizeProjectEdit(icTarget.project.leadPicId);
  if (!guard.ok) return { ok: false, error: guard.error };

  await withAudit(async (tx) => {
    const before = await tx.projectInterconnection.findUniqueOrThrow({
      where: { id: parsed.data.id },
    });
    await tx.projectInterconnection.delete({ where: { id: parsed.data.id } });
    const remaining = await tx.projectInterconnection.findMany({
      where: { projectId: before.projectId },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    });
    await tx.project.update({
      where: { id: before.projectId },
      data: {
        interconnection: formatInterconnectionsSummary(remaining),
        manualWebOverride: true,
      },
    });
    return {
      entityType: "ProjectInterconnection",
      entityId: parsed.data.id,
      action: AuditAction.DELETE,
      source: ChangeSource.WEB,
      before: {
        projectId: before.projectId,
        connectionName: before.connectionName,
        ipAddress: before.ipAddress,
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

  const tlTarget = await prisma.projectTimeline.findUnique({
    where: { id: timelineId },
    include: { project: { select: { leadPicId: true } } },
  });
  if (!tlTarget) return { ok: false, error: "Timeline phase not found" };
  const guard = await authorizeProjectEdit(tlTarget.project.leadPicId);
  if (!guard.ok) return { ok: false, error: guard.error };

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
  interconnections: number;
}

const deleteProjectSchema = z.object({
  id: z.string().min(1, "Project ID is required"),
});

export async function deleteProjectAction(
  raw: z.input<typeof deleteProjectSchema> | string,
): Promise<ActionResult<{ deletedCounts: ProjectCascadedCounts }>> {
  const guard = await authorizeOperationalManager();
  if (!guard.ok) return { ok: false, error: guard.error };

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
          interconnections: true,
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
    interconnections: target._count.interconnections,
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
