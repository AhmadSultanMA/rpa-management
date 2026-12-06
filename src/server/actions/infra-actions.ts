"use server";

import { AuditAction, ChangeSource, NodeStatus } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { normalizeDate } from "../excel/normalize/dates";
import { getActivePicId } from "../services/active-pic";
import { recordAuditLog } from "../services/audit";
import type { ActionResult } from "./project-actions";

const updateLicenseSchema = z.object({
  id: z.string().min(1),
  expiryDate: z.string().optional().nullable(), // YYYY-MM-DD or empty -> Unknown (null)
  notes: z.string().optional().nullable(),
});

/** Decision #1: Edit UiPath (Unknown) or Microsoft 365 license expiry date directly in UI. */
export async function updateLicenseExpiryAction(
  raw: z.input<typeof updateLicenseSchema>,
): Promise<ActionResult> {
  const parsed = updateLicenseSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid license input" };
  }
  const { id, expiryDate, notes } = parsed.data;
  const actorId = await getActivePicId();

  const nextExpiry = expiryDate ? normalizeDate(expiryDate, false).date : null;

  await prisma.$transaction(async (tx) => {
    const before = await tx.license.findUniqueOrThrow({ where: { id } });
    const after = await tx.license.update({
      where: { id },
      data: {
        expiryDate: nextExpiry,
        ...(notes !== undefined ? { notes: notes?.trim() || null } : {}),
      },
    });
    await recordAuditLog(tx, {
      entityType: "License",
      entityId: id,
      action: AuditAction.UPDATE,
      source: ChangeSource.WEB,
      changedById: actorId,
      before: { expiryDate: before.expiryDate, notes: before.notes },
      after: { expiryDate: after.expiryDate, notes: after.notes },
    });
  });

  revalidatePath("/", "layout");
  return { ok: true };
}

export async function updateServerStatusAction(
  id: string,
  status: NodeStatus,
): Promise<ActionResult> {
  const actorId = await getActivePicId();
  await prisma.$transaction(async (tx) => {
    const before = await tx.serverNode.findUniqueOrThrow({ where: { id } });
    const after = await tx.serverNode.update({
      where: { id },
      data: { status },
    });
    await recordAuditLog(tx, {
      entityType: "ServerNode",
      entityId: id,
      action: AuditAction.UPDATE,
      source: ChangeSource.WEB,
      changedById: actorId,
      before: { status: before.status },
      after: { status: after.status },
    });
  });
  revalidatePath("/", "layout");
  return { ok: true };
}
