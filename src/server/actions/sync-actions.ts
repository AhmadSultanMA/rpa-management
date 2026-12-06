"use server";

import {
  AuditAction,
  ChangeSource,
  ConflictState,
  ImportMode,
  PhaseType,
  Prisma,
} from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import {
  ImportExecutionResult,
  importWorkbookFromBuffer,
} from "../excel/importer";
import { normKey } from "../excel/normalize/text";
import { getActivePicId } from "../services/active-pic";
import { recordAuditLog } from "../services/audit";
import { recomputeProjectRollup } from "../services/reconciler-service";
import type { ActionResult } from "./project-actions";

export async function uploadExcelAction(
  formData: FormData,
): Promise<ActionResult<ImportExecutionResult>> {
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
      revalidatePath("/", "layout");
    }
    return { ok: true, data: result };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Failed to parse workbook",
    };
  }
}

export async function resolveConflictAction(
  conflictId: string,
  resolution: "ACCEPT_EXCEL" | "KEEP_WEB",
): Promise<ActionResult> {
  const actorId = await getActivePicId();

  await prisma.$transaction(async (tx) => {
    const conflict = await tx.conflictReview.findUniqueOrThrow({
      where: { id: conflictId },
    });
    if (conflict.state !== ConflictState.PENDING) return;

    if (resolution === "ACCEPT_EXCEL") {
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
        where: { id: conflictId },
        data: { state: ConflictState.ACCEPTED_EXCEL, resolvedAt: new Date() },
      });
    } else {
      await tx.conflictReview.update({
        where: { id: conflictId },
        data: { state: ConflictState.KEPT_WEB, resolvedAt: new Date() },
      });
    }

    await recordAuditLog(tx, {
      entityType: conflict.entityType,
      entityId: conflict.entityId,
      action: AuditAction.CONFLICT_RESOLVED,
      source: ChangeSource.WEB,
      changedById: actorId,
      after: { conflictId, resolution },
    });
  });

  revalidatePath("/", "layout");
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
  const parsed = phaseWeightsSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid weights" };
  }
  const actorId = await getActivePicId();
  const weights = parsed.data as Record<PhaseType, number>;

  await prisma.$transaction(async (tx) => {
    await tx.appSetting.upsert({
      where: { key: "phase_weights" },
      create: { key: "phase_weights", value: weights as unknown as Prisma.InputJsonValue },
      update: { value: weights as unknown as Prisma.InputJsonValue },
    });
    await recordAuditLog(tx, {
      entityType: "AppSetting",
      entityId: "phase_weights",
      action: AuditAction.UPDATE,
      source: ChangeSource.WEB,
      changedById: actorId,
      after: weights,
    });
  });

  revalidatePath("/", "layout");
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
  const parsed = capacityTiersSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid capacity tiers" };
  }
  const actorId = await getActivePicId();

  await prisma.$transaction(async (tx) => {
    await tx.appSetting.upsert({
      where: { key: "capacity_tiers" },
      create: { key: "capacity_tiers", value: parsed.data as unknown as Prisma.InputJsonValue },
      update: { value: parsed.data as unknown as Prisma.InputJsonValue },
    });
    await recordAuditLog(tx, {
      entityType: "AppSetting",
      entityId: "capacity_tiers",
      action: AuditAction.UPDATE,
      source: ChangeSource.WEB,
      changedById: actorId,
      after: { tiers: parsed.data },
    });
  });

  revalidatePath("/", "layout");
  return { ok: true };
}

export async function addPicAliasAction(
  picId: string,
  aliasRaw: string,
): Promise<ActionResult> {
  const alias = normKey(aliasRaw);
  if (!alias) return { ok: false, error: "Alias cannot be empty" };
  await prisma.picAlias.upsert({
    where: { alias },
    create: { alias, picId },
    update: { picId },
  });
  revalidatePath("/settings");
  return { ok: true };
}

export async function deletePicAliasAction(id: string): Promise<ActionResult> {
  await prisma.picAlias.delete({ where: { id } }).catch(() => null);
  revalidatePath("/settings");
  return { ok: true };
}

export async function addProjectAliasAction(
  projectId: string,
  aliasRaw: string,
): Promise<ActionResult> {
  const alias = normKey(aliasRaw);
  if (!alias) return { ok: false, error: "Alias cannot be empty" };
  await prisma.projectAlias.upsert({
    where: { alias },
    create: { alias, projectId },
    update: { projectId },
  });
  revalidatePath("/settings");
  return { ok: true };
}

export async function deleteProjectAliasAction(id: string): Promise<ActionResult> {
  await prisma.projectAlias.delete({ where: { id } }).catch(() => null);
  revalidatePath("/settings");
  return { ok: true };
}
