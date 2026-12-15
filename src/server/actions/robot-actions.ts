"use server";

import {
  AuditAction,
  BotStatus,
  ChangeSource,
  NodeStatus,
  Prisma,
  ScheduleFreq,
} from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import {
  authorizeOperationalManager,
  authorizeRobotMutation,
} from "@/lib/rbac-server";
import { safeRevalidatePath } from "@/lib/revalidate";
import { formatMinuteWib } from "@/lib/format";
import { validateEnvironmentIsolation } from "../domain/capacity-guard/capacity";
import { ScheduleCollision } from "../domain/capacity-guard/collision";
import { evaluateLicenseExpiry } from "../domain/capacity-guard/license";
import {
  buildServerBotTimeline,
  TimelineJobInput,
} from "../domain/capacity-guard/robot-timeline";
import { todayUtc } from "../excel/normalize/dates";
import { DayCode } from "../excel/normalize/schedule";
import { normKey } from "../excel/normalize/text";
import { withAudit } from "../services/audit";
import type { ActionResult } from "./project-actions";

const freqValues = Object.values(ScheduleFreq) as [ScheduleFreq, ...ScheduleFreq[]];
const botStatusValues = Object.values(BotStatus) as [BotStatus, ...BotStatus[]];

const upsertRobotSchema = z.object({
  id: z.string().optional(),
  robotName: z.string().trim().min(2, "Robot/job name is required"),
  projectId: z.string().min(1, "Select a project"),
  serverId: z.string().min(1, "Select an active server"),
  licenseId: z.string().optional().nullable(),
  scheduleFrequency: z.enum(freqValues).default(ScheduleFreq.DAILY),
  scheduleText: z.string().optional().nullable(),
  activeDays: z
    .array(z.string())
    .min(1, "Select at least one active day")
    .default(["MON", "TUE", "WED", "THU", "FRI"]),
  monthDays: z.array(z.number().int().min(1).max(31)).optional().nullable(),
  intervalMinutes: z.number().int().min(1).max(1440).optional().nullable(),
  windowStartMin: z.number().int().min(0).max(1439).optional().nullable(),
  windowEndMin: z.number().int().min(0).max(1439).optional().nullable(),
  runSlotMinutes: z.array(z.number().int().min(0).max(1439)).optional(),
  startTimesCsv: z.string().optional(), // fallback e.g. "08:00, 14:00"
  durationMinutes: z.number().int().min(1).max(1440).default(30),
  operationalStatus: z.enum(botStatusValues).default(BotStatus.ACTIVE),
  notes: z.string().optional().nullable(),
  allowCollisionOverride: z.boolean().default(false),
});

function parseTimesCsv(csv: string | undefined): number[] {
  if (!csv) return [];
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
  const guard = await authorizeRobotMutation();
  if (!guard.ok) return { ok: false, error: guard.error };

  const parsed = upsertRobotSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid robot input" };
  }
  const input = parsed.data;
  const today = todayUtc();

  const [project, server, explicitLic] = await Promise.all([
    prisma.project.findUnique({ where: { id: input.projectId } }),
    prisma.serverNode.findUnique({
      where: { id: input.serverId },
      include: { licenses: true },
    }),
    input.licenseId
      ? prisma.license.findUnique({ where: { id: input.licenseId } })
      : Promise.resolve(null),
  ]);
  if (!project) return { ok: false, error: "Selected project not found" };
  if (!server) return { ok: false, error: "Selected server not found" };
  if (server.status !== NodeStatus.ACTIVE) {
    return { ok: false, error: `Server ${server.hostname} is not Active` };
  }

  // 1. Environment Isolation Guard (Skill rpa-bot-capacity-guard §3.1)
  const envCheck = validateEnvironmentIsolation(
    project.lifecycleStatus,
    server.environment,
  );
  if (!envCheck.valid) {
    return { ok: false, error: envCheck.reason };
  }

  // 2. License validity check (explicit license or server's UiPath license)
  const chosenLicense =
    explicitLic ?? server.licenses.find((l) => l.vendor === "UiPath") ?? null;
  if (chosenLicense) {
    const licEval = evaluateLicenseExpiry(chosenLicense.expiryDate, today);
    if (licEval.status === "Expired") {
      return {
        ok: false,
        error: `Cannot assign robot: license ${chosenLicense.licenseCode} (${chosenLicense.vendor}) is Expired`,
      };
    }
  }

  const runSlots = Array.from(
    new Set(
      input.runSlotMinutes !== undefined
        ? input.runSlotMinutes
        : parseTimesCsv(input.startTimesCsv ?? "08:00"),
    ),
  ).sort((a, b) => a - b);

  // 3. Unified FIFO Timeline Guard on target server IP (only blocks on FORCED_COLLISION)
  const peers = await prisma.robot.findMany({
    where: {
      OR: [
        { serverId: server.id },
        { server: { ipAddress: server.ipAddress } },
      ],
      ...(input.id ? { id: { not: input.id } } : {}),
    },
    include: { server: true, project: true, runSlots: true },
  });

  const candidateId = input.id ?? "candidate-new";
  const timelineJobs: TimelineJobInput[] = [
    ...peers.map((p) => ({
      id: p.id,
      robotName: p.robotName,
      projectId: p.projectId,
      projectCode: p.project.projectCode,
      projectName: p.project.projectName,
      projectPriority: p.project.priority,
      serverId: p.serverId,
      serverIp: p.server?.ipAddress ?? server.ipAddress,
      serverHostname: p.server?.hostname ?? server.hostname,
      serverDisplayName: p.server?.displayName ?? server.displayName,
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
      scheduleText: p.scheduleText,
    })),
    {
      id: candidateId,
      robotName: input.robotName.trim(),
      projectId: project.id,
      projectCode: project.projectCode,
      projectName: project.projectName,
      projectPriority: project.priority,
      serverId: server.id,
      serverIp: server.ipAddress,
      serverHostname: server.hostname,
      serverDisplayName: server.displayName,
      operationalStatus: input.operationalStatus,
      scheduleFrequency: input.scheduleFrequency,
      activeDays: input.activeDays as DayCode[],
      monthDays: input.monthDays ?? null,
      intervalMinutes: input.intervalMinutes ?? null,
      windowStartMin: input.windowStartMin ?? null,
      windowEndMin: input.windowEndMin ?? null,
      durationMinutes: input.durationMinutes,
      runSlots,
      scheduleText: input.scheduleText ?? null,
    },
  ];

  const timeline = buildServerBotTimeline(
    {
      serverKey: server.ipAddress,
      serverId: server.id,
      serverIp: server.ipAddress,
      serverHostname: server.hostname,
      serverDisplayName: server.displayName,
    },
    timelineJobs,
    { includePlanned: true },
  );

  const hits: ScheduleCollision[] = timeline.forcedCollisions
    .filter((fc) => fc.jobId === candidateId)
    .map((fc) => ({
      serverIp: server.ipAddress,
      serverId: server.id,
      serverHostname: server.hostname,
      robotAId: fc.jobId,
      robotAName: fc.robotName,
      slotAStart: fc.effectiveStart,
      slotAEnd: fc.effectiveEnd,
      robotBId: fc.jobId,
      robotBName: fc.robotName,
      slotBStart: fc.effectiveStart,
      slotBEnd: fc.effectiveEnd,
      sharedDays: fc.activeDays,
      summary: `${server.ipAddress}: "${fc.robotName}" (${formatMinuteWib(fc.effectiveStart)}–${formatMinuteWib(fc.effectiveEnd)}) — ${fc.forcedReason ?? "Forced collision"}`,
    }));

  if (hits.length > 0 && !input.allowCollisionOverride) {
    return {
      ok: false,
      error: `Forced collision on ${server.ipAddress}: ${hits[0].summary}`,
      data: { id: candidateId, collisions: hits },
    };
  }

  const derivedScheduleText =
    input.scheduleText?.trim() ||
    (runSlots.length > 0
      ? runSlots.map((m) => formatMinuteWib(m)).join(", ")
      : input.scheduleFrequency);

  const saved = await withAudit(async (tx) => {
    const payload = {
      robotName: input.robotName.trim(),
      projectId: project.id,
      serverId: server.id,
      licenseId: chosenLicense?.id ?? null,
      scheduleFrequency: input.scheduleFrequency,
      scheduleText: derivedScheduleText,
      activeDays: input.activeDays as unknown as Prisma.InputJsonValue,
      monthDays:
        input.monthDays && input.monthDays.length > 0
          ? (input.monthDays as unknown as Prisma.InputJsonValue)
          : Prisma.JsonNull,
      intervalMinutes: input.intervalMinutes ?? null,
      windowStartMin: input.windowStartMin ?? null,
      windowEndMin: input.windowEndMin ?? null,
      durationMinutes: input.durationMinutes,
      durationIsDefault: false,
      operationalStatus: input.operationalStatus,
      notes: input.notes?.trim() || null,
      needsReview: false,
    };

    if (input.id) {
      const before = await tx.robot.findUniqueOrThrow({
        where: { id: input.id },
        include: { runSlots: true },
      });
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
      return {
        entityType: "Robot",
        entityId: updated.id,
        action: AuditAction.UPDATE,
        source: ChangeSource.WEB,
        before: {
          robotName: before.robotName,
          projectId: before.projectId,
          serverId: before.serverId,
          licenseId: before.licenseId,
          scheduleFrequency: before.scheduleFrequency,
          durationMinutes: before.durationMinutes,
          operationalStatus: before.operationalStatus,
          runSlots: before.runSlots.map((s) => s.startMinute),
        },
        after: {
          robotName: updated.robotName,
          projectId: updated.projectId,
          serverId: updated.serverId,
          licenseId: updated.licenseId,
          scheduleFrequency: updated.scheduleFrequency,
          durationMinutes: updated.durationMinutes,
          operationalStatus: updated.operationalStatus,
          runSlots,
        },
        result: updated,
      };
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
      return {
        entityType: "Robot",
        entityId: created.id,
        action: AuditAction.CREATE,
        source: ChangeSource.WEB,
        after: {
          robotName: created.robotName,
          projectId: created.projectId,
          serverId: created.serverId,
          licenseId: created.licenseId,
          scheduleFrequency: created.scheduleFrequency,
          durationMinutes: created.durationMinutes,
          operationalStatus: created.operationalStatus,
          runSlots,
        },
        result: created,
      };
    }
  });

  safeRevalidatePath("/", "layout");
  return { ok: true, data: { id: saved.id, collisions: hits } };
}

const robotStatusSchema = z.object({
  id: z.string().min(1),
  operationalStatus: z.enum(botStatusValues),
});

export async function updateRobotStatusAction(
  id: string,
  operationalStatus: BotStatus,
): Promise<ActionResult> {
  const guard = await authorizeRobotMutation();
  if (!guard.ok) return { ok: false, error: guard.error };

  const parsed = robotStatusSchema.safeParse({ id, operationalStatus });
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid bot status" };
  }

  await withAudit(async (tx) => {
    const before = await tx.robot.findUniqueOrThrow({
      where: { id: parsed.data.id },
    });
    const after = await tx.robot.update({
      where: { id: parsed.data.id },
      data: { operationalStatus: parsed.data.operationalStatus },
    });
    return {
      entityType: "Robot",
      entityId: parsed.data.id,
      action: AuditAction.UPDATE,
      source: ChangeSource.WEB,
      before: { operationalStatus: before.operationalStatus },
      after: { operationalStatus: after.operationalStatus },
      result: undefined,
    };
  });
  safeRevalidatePath("/", "layout");
  return { ok: true };
}

const deleteRobotSchema = z.object({
  id: z.string().min(1, "Robot ID is required"),
});

export async function deleteRobotAction(
  raw: z.input<typeof deleteRobotSchema> | string,
): Promise<ActionResult<{ deletedRunSlots: number }>> {
  const guard = await authorizeOperationalManager();
  if (!guard.ok) return { ok: false, error: guard.error };

  const payload = typeof raw === "string" ? { id: raw } : raw;
  const parsed = deleteRobotSchema.safeParse(payload);
  if (!parsed.success) {
    return { ok: false, error: "Invalid robot ID" };
  }
  const { id } = parsed.data;

  const existing = await prisma.robot.findUnique({
    where: { id },
    include: { _count: { select: { runSlots: true } } },
  });
  if (!existing) return { ok: false, error: "Robot job not found" };

  await withAudit(async (tx) => {
    await tx.robot.delete({ where: { id } });
    return {
      entityType: "Robot",
      entityId: id,
      action: AuditAction.DELETE,
      source: ChangeSource.WEB,
      before: {
        robotName: existing.robotName,
        projectId: existing.projectId,
        serverId: existing.serverId,
        deletedRunSlots: existing._count.runSlots,
      },
      result: undefined,
    };
  });

  safeRevalidatePath("/", "layout");
  return { ok: true, data: { deletedRunSlots: existing._count.runSlots } };
}
