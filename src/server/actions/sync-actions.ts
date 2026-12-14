"use server";

import {
  AuditAction,
  ChangeSource,
  ConflictState,
  ImportMode,
  PhaseType,
  Prisma,
} from "@prisma/client";
import { safeRevalidatePath } from "@/lib/revalidate";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { authorizeAdmin } from "@/lib/rbac-server";
import {
  ImportExecutionResult,
  importWorkbookFromBuffer,
} from "../excel/importer";
import { normKey } from "../excel/normalize/text";
import { getActivePicId } from "../services/active-pic";
import { withAudit } from "../services/audit";
import { recomputeProjectRollup } from "../services/reconciler-service";
import type { ActionResult } from "./project-actions";

export async function uploadExcelAction(
  formData: FormData,
): Promise<ActionResult<ImportExecutionResult>> {
  const guard = await authorizeAdmin();
  if (!guard.ok) return { ok: false, error: guard.error };
  try {
    const file = formData.get("file");
    const dryRun = formData.get("dryRun") === "true";
    const modeRaw = formData.get("mode");
    const mode =
      modeRaw === "ROUNDTRIP"
        ? ImportMode.ROUNDTRIP
        : modeRaw === "REIMPORT"
          ? ImportMode.REIMPORT
          : undefined;
    if (!(file instanceof File) || file.size === 0) {
      return { ok: false, error: "Please choose a valid .xlsx workbook" };
    }
    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const actorPicId = await getActivePicId();

    const result = await importWorkbookFromBuffer(prisma, buffer, file.name, {
      dryRun,
      mode,
      actorPicId,
    });
    if (!dryRun) {
      safeRevalidatePath("/", "layout");
    }
    return { ok: true, data: result };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Failed to parse workbook",
    };
  }
}

const resolveConflictSchema = z.object({
  conflictId: z.string().min(1),
  resolution: z.enum(["ACCEPT_EXCEL", "KEEP_WEB"]),
});

export async function resolveConflictAction(
  conflictId: string,
  resolution: "ACCEPT_EXCEL" | "KEEP_WEB",
): Promise<ActionResult> {
  const guard = await authorizeAdmin();
  if (!guard.ok) return { ok: false, error: guard.error };
  const parsed = resolveConflictSchema.safeParse({ conflictId, resolution });
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid conflict resolution" };
  }

  await withAudit(async (tx) => {
    const conflict = await tx.conflictReview.findUniqueOrThrow({
      where: { id: parsed.data.conflictId },
    });
    if (conflict.state === ConflictState.PENDING) {
      if (parsed.data.resolution === "ACCEPT_EXCEL") {
        const excelVal = conflict.excelValue as Record<string, unknown>;
        if (conflict.entityType === "Project") {
          await tx.project.update({
            where: { id: conflict.entityId },
            data: {
              ...(excelVal as Prisma.ProjectUpdateInput),
              manualWebOverride: false,
            },
          });
        } else if (conflict.entityType === "ToDoTask") {
          const updated = await tx.toDoTask.update({
            where: { id: conflict.entityId },
            data: {
              ...(excelVal as Prisma.ToDoTaskUpdateInput),
              manualWebOverride: false,
            },
          });
          await recomputeProjectRollup(tx, updated.projectId);
        }
        await tx.conflictReview.update({
          where: { id: parsed.data.conflictId },
          data: { state: ConflictState.ACCEPTED_EXCEL, resolvedAt: new Date() },
        });
      } else {
        await tx.conflictReview.update({
          where: { id: parsed.data.conflictId },
          data: { state: ConflictState.KEPT_WEB, resolvedAt: new Date() },
        });
      }
    }

    return {
      entityType: conflict.entityType,
      entityId: conflict.entityId,
      action: AuditAction.CONFLICT_RESOLVED,
      source: ChangeSource.WEB,
      after: { conflictId: parsed.data.conflictId, resolution: parsed.data.resolution },
      result: undefined,
    };
  });

  safeRevalidatePath("/", "layout");
  return { ok: true };
}

const phaseWeightsSchema = z.object({
  DEVELOPMENT: z.number().min(0).max(100),
  TMP: z.number().min(0).max(100),
  SIT_UAT: z.number().min(0).max(100),
  RCB: z.number().min(0).max(100),
  GO_LIVE: z.number().min(0).max(100),
});

export async function updatePhaseWeightsAction(
  raw: z.input<typeof phaseWeightsSchema>,
): Promise<ActionResult> {
  const guard = await authorizeAdmin();
  if (!guard.ok) return { ok: false, error: guard.error };
  const parsed = phaseWeightsSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid weights" };
  }
  const weights = parsed.data as Record<PhaseType, number>;

  await withAudit(async (tx) => {
    await tx.appSetting.upsert({
      where: { key: "phase_weights" },
      create: { key: "phase_weights", value: weights as unknown as Prisma.InputJsonValue },
      update: { value: weights as unknown as Prisma.InputJsonValue },
    });
    return {
      entityType: "AppSetting",
      entityId: "phase_weights",
      action: AuditAction.UPDATE,
      source: ChangeSource.WEB,
      after: weights,
      result: undefined,
    };
  });

  safeRevalidatePath("/", "layout");
  return { ok: true };
}

const capacityTiersSchema = z.array(
  z.object({
    maxRamGb: z.number().positive().nullable(),
    maxActiveJobsPerDay: z.number().int().min(1).max(100),
  }),
);

export async function updateCapacityTiersAction(
  raw: z.input<typeof capacityTiersSchema>,
): Promise<ActionResult> {
  const guard = await authorizeAdmin();
  if (!guard.ok) return { ok: false, error: guard.error };
  const parsed = capacityTiersSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid capacity tiers" };
  }

  await withAudit(async (tx) => {
    await tx.appSetting.upsert({
      where: { key: "capacity_tiers" },
      create: { key: "capacity_tiers", value: parsed.data as unknown as Prisma.InputJsonValue },
      update: { value: parsed.data as unknown as Prisma.InputJsonValue },
    });
    return {
      entityType: "AppSetting",
      entityId: "capacity_tiers",
      action: AuditAction.UPDATE,
      source: ChangeSource.WEB,
      after: { tiers: parsed.data },
      result: undefined,
    };
  });

  safeRevalidatePath("/", "layout");
  return { ok: true };
}

const aliasInputSchema = z.object({
  ownerId: z.string().min(1),
  aliasRaw: z.string().min(1, "Alias cannot be empty"),
});

export async function addPicAliasAction(
  picId: string,
  aliasRaw: string,
): Promise<ActionResult> {
  const guard = await authorizeAdmin();
  if (!guard.ok) return { ok: false, error: guard.error };
  const parsed = aliasInputSchema.safeParse({ ownerId: picId, aliasRaw });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid alias" };
  const alias = normKey(parsed.data.aliasRaw);
  if (!alias) return { ok: false, error: "Alias cannot be empty" };

  await withAudit(async (tx) => {
    const saved = await tx.picAlias.upsert({
      where: { alias },
      create: { alias, picId: parsed.data.ownerId },
      update: { picId: parsed.data.ownerId },
    });
    return {
      entityType: "PicAlias",
      entityId: saved.id,
      action: AuditAction.CREATE,
      source: ChangeSource.WEB,
      after: { alias, picId: parsed.data.ownerId },
      result: undefined,
    };
  });
  safeRevalidatePath("/settings");
  return { ok: true };
}

export async function deletePicAliasAction(id: string): Promise<ActionResult> {
  const guard = await authorizeAdmin();
  if (!guard.ok) return { ok: false, error: guard.error };
  if (!id) return { ok: false, error: "Invalid alias ID" };
  await withAudit(async (tx) => {
    const before = await tx.picAlias.findUnique({ where: { id } });
    if (before) {
      await tx.picAlias.delete({ where: { id } });
    }
    return {
      entityType: "PicAlias",
      entityId: id,
      action: AuditAction.DELETE,
      source: ChangeSource.WEB,
      before: before ? { alias: before.alias, picId: before.picId } : null,
      result: undefined,
    };
  });
  safeRevalidatePath("/settings");
  return { ok: true };
}

export async function addProjectAliasAction(
  projectId: string,
  aliasRaw: string,
): Promise<ActionResult> {
  const guard = await authorizeAdmin();
  if (!guard.ok) return { ok: false, error: guard.error };
  const parsed = aliasInputSchema.safeParse({ ownerId: projectId, aliasRaw });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid alias" };
  const alias = normKey(parsed.data.aliasRaw);
  if (!alias) return { ok: false, error: "Alias cannot be empty" };

  await withAudit(async (tx) => {
    const saved = await tx.projectAlias.upsert({
      where: { alias },
      create: { alias, projectId: parsed.data.ownerId },
      update: { projectId: parsed.data.ownerId },
    });
    return {
      entityType: "ProjectAlias",
      entityId: saved.id,
      action: AuditAction.CREATE,
      source: ChangeSource.WEB,
      after: { alias, projectId: parsed.data.ownerId },
      result: undefined,
    };
  });
  safeRevalidatePath("/settings");
  return { ok: true };
}

export async function deleteProjectAliasAction(id: string): Promise<ActionResult> {
  const guard = await authorizeAdmin();
  if (!guard.ok) return { ok: false, error: guard.error };
  if (!id) return { ok: false, error: "Invalid alias ID" };
  await withAudit(async (tx) => {
    const before = await tx.projectAlias.findUnique({ where: { id } });
    if (before) {
      await tx.projectAlias.delete({ where: { id } });
    }
    return {
      entityType: "ProjectAlias",
      entityId: id,
      action: AuditAction.DELETE,
      source: ChangeSource.WEB,
      before: before ? { alias: before.alias, projectId: before.projectId } : null,
      result: undefined,
    };
  });
  safeRevalidatePath("/settings");
  return { ok: true };
}
