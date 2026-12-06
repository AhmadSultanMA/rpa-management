"use server";

import {
  AuditAction,
  BotStatus,
  ChangeSource,
  NodeStatus,
  Prisma,
  ScheduleFreq,
} from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { validateEnvironmentIsolation } from "../domain/capacity-guard/capacity";
import {
  detectScheduleCollisions,
  SchedulableRobot,
  ScheduleCollision,
} from "../domain/capacity-guard/collision";
import { evaluateLicenseExpiry } from "../domain/capacity-guard/license";
import { todayUtc } from "../excel/normalize/dates";
import { DayCode } from "../excel/normalize/schedule";
import { normKey } from "../excel/normalize/text";
import { getActivePicId } from "../services/active-pic";
import { recordAuditLog } from "../services/audit";
import type { ActionResult } from "./project-actions";

const freqValues = Object.values(ScheduleFreq) as [ScheduleFreq, ...ScheduleFreq[]];
const botStatusValues = Object.values(BotStatus) as [BotStatus, ...BotStatus[]];

const upsertRobotSchema = z.object({
  id: z.string().optional(),
  robotName: z.string().min(2, "Robot/job name is required"),
  projectId: z.string().min(1, "Select a project"),
  serverId: z.string().min(1, "Select an active server"),
  scheduleFrequency: z.enum(freqValues).default(ScheduleFreq.DAILY),
  scheduleText: z.string().optional().nullable(),
  activeDays: z.array(z.string()).min(1).default(["MON", "TUE", "WED", "THU", "FRI"]),
  startTimesCsv: z.string().default("08:00"), // e.g. "08:00, 14:00"
  durationMinutes: z.number().int().min(1).max(1440).default(30),
  operationalStatus: z.enum(botStatusValues).default(BotStatus.ACTIVE),
  notes: z.string().optional().nullable(),
  allowCollisionOverride: z.boolean().default(false),
});

function parseTimesCsv(csv: string): number[] {
  const out = new Set<number>();
  for (const part of csv.split(/[,\s]+/)) {
    const m = part.trim().match(/^(\d{1,2}):(\d{2})$/);
    if (m) {
      const h = +m[1];
      const mi = +m[2];
      if (h >= 0 && h <= 23 && mi >= 0 && mi <= 59) {
        out.add(h * 60 + mi);
      }
    }
  }
  return Array.from(out).sort((a, b) => a - b);
}

export async function upsertRobotAction(
  raw: z.input<typeof upsertRobotSchema>,
): Promise<ActionResult<{ id: string; collisions?: ScheduleCollision[] }>> {
  const parsed = upsertRobotSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid robot input" };
  }
  const input = parsed.data;
  const actorId = await getActivePicId();
  const today = todayUtc();

  const [project, server] = await Promise.all([
    prisma.project.findUnique({ where: { id: input.projectId } }),
    prisma.serverNode.findUnique({
      where: { id: input.serverId },
      include: { licenses: true },
    }),
  ]);
  if (!project) return { ok: false, error: "Selected project not found" };
  if (!server) return { ok: false, error: "Selected server not found" };
  if (server.status !== NodeStatus.ACTIVE) {
    return { ok: false, error: `Server ${server.hostname} is not Active` };
  }

  // 1. Environment Isolation Guard (Skill rpa-bot-capacity-guard §3.1)
  const envCheck = validateEnvironmentIsolation(project.lifecycleStatus, server.environment);
  if (!envCheck.valid) {
    return { ok: false, error: envCheck.reason };
  }

  // 2. License validity check on selected server
  const uipathLic = server.licenses.find((l) => l.vendor === "UiPath") ?? null;
  if (uipathLic) {
    const licEval = evaluateLicenseExpiry(uipathLic.expiryDate, today);
    if (licEval.status === "Expired") {
      return {
        ok: false,
        error: `Cannot assign robot to ${server.hostname}: UiPath license is Expired`,
      };
    }
  }

  const runSlots = parseTimesCsv(input.startTimesCsv);

  // 3. Collision Check on target server (Skill rpa-bot-capacity-guard §2.B)
  const peers = await prisma.robot.findMany({
    where: {
      serverId: server.id,
      ...(input.id ? { id: { not: input.id } } : {}),
    },
    include: { server: true, runSlots: true },
  });

  const candidateId = input.id ?? "candidate-new";
  const schedulables: SchedulableRobot[] = [
    ...peers.map((p) => ({
      id: p.id,
      robotName: p.robotName,
      serverId: p.serverId,
      serverIp: p.server?.ipAddress ?? server.ipAddress,
      serverHostname: p.server?.hostname ?? server.hostname,
      operationalStatus: p.operationalStatus,
      scheduleFrequency: p.scheduleFrequency,
      activeDays: (Array.isArray(p.activeDays)
        ? p.activeDays
        : ["ALL"]) as DayCode[],
      monthDays: Array.isArray(p.monthDays) ? (p.monthDays as number[]) : null,
      intervalMinutes: p.intervalMinutes,
      windowStartMin: p.windowStartMin,
      windowEndMin: p.windowEndMin,
      durationMinutes: p.durationMinutes,
      runSlots: p.runSlots.map((s) => s.startMinute),
    })),
    {
      id: candidateId,
      robotName: input.robotName.trim(),
      serverId: server.id,
      serverIp: server.ipAddress,
      serverHostname: server.hostname,
      operationalStatus: input.operationalStatus,
      scheduleFrequency: input.scheduleFrequency,
      activeDays: input.activeDays as DayCode[],
      durationMinutes: input.durationMinutes,
      runSlots,
    },
  ];

  const mode = input.operationalStatus === BotStatus.ACTIVE ? "LIVE" : "WHAT_IF";
  const hits = detectScheduleCollisions(schedulables, mode).filter(
    (c) => c.robotAId === candidateId || c.robotBId === candidateId,
  );

  if (hits.length > 0 && !input.allowCollisionOverride) {
    return {
      ok: false,
      error: `Schedule collision detected on ${server.ipAddress}: ${hits[0].summary}`,
      data: { id: candidateId, collisions: hits },
    };
  }

  const saved = await prisma.$transaction(async (tx) => {
    const payload = {
      robotName: input.robotName.trim(),
      projectId: project.id,
      serverId: server.id,
      licenseId: uipathLic?.id ?? null,
      scheduleFrequency: input.scheduleFrequency,
      scheduleText: input.scheduleText?.trim() || input.startTimesCsv,
      activeDays: input.activeDays as unknown as Prisma.InputJsonValue,
      durationMinutes: input.durationMinutes,
      durationIsDefault: false,
      operationalStatus: input.operationalStatus,
      notes: input.notes?.trim() || null,
      needsReview: false,
    };

    if (input.id) {
      const before = await tx.robot.findUniqueOrThrow({ where: { id: input.id } });
      const updated = await tx.robot.update({
        where: { id: input.id },
        data: {
          ...payload,
          runSlots: {
            deleteMany: {},
            create: runSlots.map((startMinute) => ({ startMinute })),
          },
        },
      });
      await recordAuditLog(tx, {
        entityType: "Robot",
        entityId: updated.id,
        action: AuditAction.UPDATE,
        source: ChangeSource.WEB,
        changedById: actorId,
        before: {
          robotName: before.robotName,
          serverId: before.serverId,
          operationalStatus: before.operationalStatus,
        },
        after: {
          robotName: updated.robotName,
          serverId: updated.serverId,
          operationalStatus: updated.operationalStatus,
          runSlots,
        },
      });
      return updated;
    } else {
      const sourceKey = `${server.ipAddress.toLowerCase()}|${normKey(input.robotName)}|${Date.now().toString(36)}`;
      const created = await tx.robot.create({
        data: {
          sourceKey,
          ...payload,
          runSlots: {
            create: runSlots.map((startMinute) => ({ startMinute })),
          },
        },
      });
      await recordAuditLog(tx, {
        entityType: "Robot",
        entityId: created.id,
        action: AuditAction.CREATE,
        source: ChangeSource.WEB,
        changedById: actorId,
        after: {
          robotName: created.robotName,
          serverId: created.serverId,
          operationalStatus: created.operationalStatus,
          runSlots,
        },
      });
      return created;
    }
  });

  revalidatePath("/", "layout");
  return { ok: true, data: { id: saved.id, collisions: hits } };
}

export async function updateRobotStatusAction(
  id: string,
  operationalStatus: BotStatus,
): Promise<ActionResult> {
  const actorId = await getActivePicId();
  await prisma.$transaction(async (tx) => {
    const before = await tx.robot.findUniqueOrThrow({ where: { id } });
    const after = await tx.robot.update({
      where: { id },
      data: { operationalStatus },
    });
    await recordAuditLog(tx, {
      entityType: "Robot",
      entityId: id,
      action: AuditAction.UPDATE,
      source: ChangeSource.WEB,
      changedById: actorId,
      before: { operationalStatus: before.operationalStatus },
      after: { operationalStatus: after.operationalStatus },
    });
  });
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function deleteRobotAction(id: string): Promise<ActionResult> {
  const actorId = await getActivePicId();
  await prisma.$transaction(async (tx) => {
    const before = await tx.robot.findUnique({ where: { id } });
    if (!before) return;
    await tx.robot.delete({ where: { id } });
    await recordAuditLog(tx, {
      entityType: "Robot",
      entityId: id,
      action: AuditAction.DELETE,
      source: ChangeSource.WEB,
      changedById: actorId,
      before: { robotName: before.robotName, serverId: before.serverId },
    });
  });
  revalidatePath("/", "layout");
  return { ok: true };
}
