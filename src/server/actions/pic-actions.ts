"use server";

import {
  AuditAction,
  ChangeSource,
  PicRole,
  PicTeam,
} from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { authorizeAdmin } from "@/lib/rbac-server";
import { safeRevalidatePath } from "@/lib/revalidate";
import { normKey } from "../excel/normalize/text";
import { withAudit } from "../services/audit";
import type { ActionResult } from "./project-actions";

const picRoleValues = Object.values(PicRole) as [PicRole, ...PicRole[]];
const picTeamValues = Object.values(PicTeam) as [PicTeam, ...PicTeam[]];

export interface PicDeleteBlockers {
  tasks: number;
  baselineTasks: number;
  ledProjects: number;
  timelines: number;
  servers: number;
  total: number;
}

const createPicSchema = z.object({
  fullName: z.string().trim().min(2, "Full name must be at least 2 characters"),
  email: z
    .union([
      z.string().trim().email("Invalid email address"),
      z.literal(""),
      z.null(),
      z.undefined(),
    ])
    .optional()
    .transform((v) => (v ? v.toLowerCase() : null)),
  role: z.enum(picRoleValues).default(PicRole.DEVELOPER),
  team: z.enum(picTeamValues).default(PicTeam.ASP),
  isActive: z.boolean().default(true),
});

export async function createPicAction(
  raw: z.input<typeof createPicSchema>,
): Promise<ActionResult<{ id: string }>> {
  const guard = await authorizeAdmin();
  if (!guard.ok) return { ok: false, error: guard.error };
  const parsed = createPicSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid PIC input" };
  }
  const input = parsed.data;
  const sourceKey = normKey(input.fullName);
  if (!sourceKey) {
    return { ok: false, error: "Full name cannot be empty" };
  }

  const dupName = await prisma.pic.findUnique({ where: { sourceKey } });
  if (dupName) {
    return {
      ok: false,
      error: `PIC "${dupName.fullName}" is already registered`,
    };
  }

  if (input.email) {
    const dupEmail = await prisma.pic.findUnique({ where: { email: input.email } });
    if (dupEmail) {
      return {
        ok: false,
        error: `Email "${input.email}" is already used by ${dupEmail.fullName}`,
      };
    }
  }

  const created = await withAudit(async (tx) => {
    const pic = await tx.pic.create({
      data: {
        sourceKey,
        fullName: input.fullName,
        email: input.email,
        role: input.role,
        team: input.team,
        isActive: input.isActive,
      },
    });

    await tx.picAlias.upsert({
      where: { alias: sourceKey },
      create: { alias: sourceKey, picId: pic.id },
      update: {},
    });
    if (input.email) {
      await tx.picAlias.upsert({
        where: { alias: input.email },
        create: { alias: input.email, picId: pic.id },
        update: {},
      });
    }

    return {
      entityType: "Pic",
      entityId: pic.id,
      action: AuditAction.CREATE,
      source: ChangeSource.WEB,
      after: {
        fullName: pic.fullName,
        email: pic.email,
        role: pic.role,
        team: pic.team,
        isActive: pic.isActive,
      },
      result: pic,
    };
  });

  safeRevalidatePath("/", "layout");
  return { ok: true, data: { id: created.id } };
}

const updatePicSchema = z.object({
  id: z.string().min(1, "PIC ID is required"),
  fullName: z.string().trim().min(2, "Full name must be at least 2 characters"),
  email: z
    .union([
      z.string().trim().email("Invalid email address"),
      z.literal(""),
      z.null(),
      z.undefined(),
    ])
    .optional()
    .transform((v) => (v ? v.toLowerCase() : null)),
  role: z.enum(picRoleValues),
  team: z.enum(picTeamValues),
});

export async function updatePicAction(
  raw: z.input<typeof updatePicSchema>,
): Promise<ActionResult> {
  const guard = await authorizeAdmin();
  if (!guard.ok) return { ok: false, error: guard.error };
  const parsed = updatePicSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid PIC update" };
  }
  const input = parsed.data;

  if (input.email) {
    const dupEmail = await prisma.pic.findFirst({
      where: { email: input.email, id: { not: input.id } },
    });
    if (dupEmail) {
      return {
        ok: false,
        error: `Email "${input.email}" is already used by ${dupEmail.fullName}`,
      };
    }
  }

  await withAudit(async (tx) => {
    const before = await tx.pic.findUniqueOrThrow({ where: { id: input.id } });
    const after = await tx.pic.update({
      where: { id: input.id },
      data: {
        fullName: input.fullName,
        email: input.email,
        role: input.role,
        team: input.team,
      },
    });

    const newNameAlias = normKey(input.fullName);
    if (newNameAlias) {
      await tx.picAlias.upsert({
        where: { alias: newNameAlias },
        create: { alias: newNameAlias, picId: after.id },
        update: {},
      });
    }
    if (input.email) {
      await tx.picAlias.upsert({
        where: { alias: input.email },
        create: { alias: input.email, picId: after.id },
        update: {},
      });
    }

    return {
      entityType: "Pic",
      entityId: input.id,
      action: AuditAction.UPDATE,
      source: ChangeSource.WEB,
      before: {
        fullName: before.fullName,
        email: before.email,
        role: before.role,
        team: before.team,
        isActive: before.isActive,
      },
      after: {
        fullName: after.fullName,
        email: after.email,
        role: after.role,
        team: after.team,
        isActive: after.isActive,
      },
      result: undefined,
    };
  });

  safeRevalidatePath("/", "layout");
  return { ok: true };
}

const togglePicSchema = z.object({
  id: z.string().min(1, "PIC ID is required"),
  isActive: z.boolean(),
});

export async function togglePicActiveAction(
  raw: z.input<typeof togglePicSchema>,
): Promise<ActionResult> {
  const guard = await authorizeAdmin();
  if (!guard.ok) return { ok: false, error: guard.error };
  const parsed = togglePicSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid toggle request" };
  }
  const { id, isActive } = parsed.data;

  await withAudit(async (tx) => {
    const before = await tx.pic.findUniqueOrThrow({ where: { id } });
    const after = await tx.pic.update({
      where: { id },
      data: { isActive },
    });

    return {
      entityType: "Pic",
      entityId: id,
      action: AuditAction.UPDATE,
      source: ChangeSource.WEB,
      before: { fullName: before.fullName, isActive: before.isActive },
      after: { fullName: after.fullName, isActive: after.isActive },
      result: undefined,
    };
  });

  safeRevalidatePath("/", "layout");
  return { ok: true };
}

const deletePicSchema = z.object({
  id: z.string().min(1, "PIC ID is required"),
});

export async function deletePicAction(
  raw: z.input<typeof deletePicSchema> | string,
): Promise<ActionResult<{ blockers?: PicDeleteBlockers }>> {
  const guard = await authorizeAdmin();
  if (!guard.ok) return { ok: false, error: guard.error };
  const payload = typeof raw === "string" ? { id: raw } : raw;
  const parsed = deletePicSchema.safeParse(payload);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid PIC ID" };
  }
  const { id } = parsed.data;

  const target = await prisma.pic.findUnique({
    where: { id },
    include: {
      _count: {
        select: {
          tasks: true,
          baselineTasks: true,
          ledProjects: true,
          timelines: true,
          servers: true,
        },
      },
    },
  });

  if (!target) {
    return { ok: false, error: "PIC not found" };
  }

  const blockers: PicDeleteBlockers = {
    tasks: target._count.tasks,
    baselineTasks: target._count.baselineTasks,
    ledProjects: target._count.ledProjects,
    timelines: target._count.timelines,
    servers: target._count.servers,
    total:
      target._count.tasks +
      target._count.baselineTasks +
      target._count.ledProjects +
      target._count.timelines +
      target._count.servers,
  };

  if (blockers.total > 0) {
    const parts: string[] = [];
    if (blockers.tasks > 0) parts.push(`${blockers.tasks} To-Do task(s)`);
    if (blockers.baselineTasks > 0) parts.push(`${blockers.baselineTasks} baseline task(s)`);
    if (blockers.ledProjects > 0) parts.push(`${blockers.ledProjects} master project(s)`);
    if (blockers.timelines > 0) parts.push(`${blockers.timelines} SDLC timeline phase(s)`);
    if (blockers.servers > 0) parts.push(`${blockers.servers} server node(s)`);

    return {
      ok: false,
      error: `Cannot permanently delete "${target.fullName}" because it is linked to ${parts.join(", ")}. Deactivate (Set Inactive) instead to preserve historical records.`,
      data: { blockers },
    };
  }

  await withAudit(async (tx) => {
    await tx.pic.delete({ where: { id } });
    return {
      entityType: "Pic",
      entityId: id,
      action: AuditAction.DELETE,
      source: ChangeSource.WEB,
      before: {
        fullName: target.fullName,
        email: target.email,
        role: target.role,
        team: target.team,
        isActive: target.isActive,
      },
      result: undefined,
    };
  });

  safeRevalidatePath("/", "layout");
  return { ok: true };
}
