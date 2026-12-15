"use server";

import {
  AuditAction,
  BotStatus,
  ChangeSource,
  Environment,
  LicenseType,
  NodeStatus,
  Prisma,
  ServerRole,
} from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { authorizeOperationalManager } from "@/lib/rbac-server";
import { safeRevalidatePath } from "@/lib/revalidate";
import {
  CapacityTier,
  DEFAULT_CAPACITY_TIERS,
  evaluateServerCapacity,
  validateEnvironmentIsolation,
} from "../domain/capacity-guard/capacity";
import {
  evaluateLicenseExpiry,
  LicenseHealthStatus,
} from "../domain/capacity-guard/license";
import { normalizeDate, todayUtc } from "../excel/normalize/dates";
import { parseDiskTotal } from "../excel/normalize/specs";
import { withAudit } from "../services/audit";
import type { ActionResult } from "./project-actions";

const serverRoleValues = Object.values(ServerRole) as [ServerRole, ...ServerRole[]];
const envValues = Object.values(Environment) as [Environment, ...Environment[]];
const nodeStatusValues = Object.values(NodeStatus) as [NodeStatus, ...NodeStatus[]];
const licenseTypeValues = Object.values(LicenseType) as [LicenseType, ...LicenseType[]];

function parseSupportAppsInput(raw: string | null | undefined): Prisma.InputJsonValue | typeof Prisma.JsonNull {
  const trimmed = raw?.trim();
  if (!trimmed) return Prisma.JsonNull;
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (parsed && typeof parsed === "object") {
        return parsed as Prisma.InputJsonValue;
      }
    } catch {
      // fall through to comma-separated list
    }
  }
  const items = trimmed
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return items.length > 0 ? ({ apps: items } as Prisma.InputJsonValue) : Prisma.JsonNull;
}

// ───────────────────────────── 1. ServerNode CRUD ─────────────────────────────

const serverInputSchema = z.object({
  ipAddress: z
    .string()
    .trim()
    .min(3, "IP address is required")
    .regex(/^[0-9a-zA-Z.:-]+$/, "Invalid IP address format"),
  hostname: z.string().trim().min(2, "Hostname must be at least 2 characters"),
  displayName: z.string().trim().min(2, "Display name is required"),
  role: z.enum(serverRoleValues).default(ServerRole.ROBOT_UNATTENDED),
  environment: z.enum(envValues).default(Environment.PRODUCTION),
  site: z.string().trim().optional().nullable(),
  osVersion: z.string().trim().optional().nullable(),
  uipathVersion: z.string().trim().optional().nullable(),
  cpuCores: z.number().int().positive().max(512).optional().nullable(),
  ramGb: z.number().int().positive().max(4096).optional().nullable(),
  storageGb: z.number().positive().max(1_000_000).optional().nullable(),
  diskRaw: z.string().trim().optional().nullable(),
  supportAppsRaw: z.string().optional().nullable(),
  status: z.enum(nodeStatusValues).default(NodeStatus.ACTIVE),
  infraPicId: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
});

export async function createServerAction(
  raw: z.input<typeof serverInputSchema>,
): Promise<ActionResult<{ id: string }>> {
  const guard = await authorizeOperationalManager();
  if (!guard.ok) return { ok: false, error: guard.error };
  const parsed = serverInputSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid server input" };
  }
  const input = parsed.data;
  const sourceKey = input.hostname.toLowerCase();

  const [dupHost, dupIp] = await Promise.all([
    prisma.serverNode.findUnique({ where: { sourceKey } }),
    prisma.serverNode.findFirst({ where: { ipAddress: input.ipAddress } }),
  ]);
  if (dupHost) {
    return {
      ok: false,
      error: `Hostname "${dupHost.hostname}" already exists (${dupHost.ipAddress})`,
    };
  }
  if (dupIp) {
    return {
      ok: false,
      error: `IP address "${input.ipAddress}" is already registered on ${dupIp.hostname}`,
    };
  }

  const resolvedStorageGb =
    input.storageGb ?? (input.diskRaw ? parseDiskTotal(input.diskRaw) : null);

  const created = await withAudit(async (tx) => {
    const srv = await tx.serverNode.create({
      data: {
        sourceKey,
        ipAddress: input.ipAddress,
        hostname: input.hostname,
        displayName: input.displayName,
        role: input.role,
        environment: input.environment,
        site: input.site || null,
        osVersion: input.osVersion || null,
        uipathVersion: input.uipathVersion || null,
        cpuCores: input.cpuCores ?? null,
        ramGb: input.ramGb ?? null,
        storageGb: resolvedStorageGb,
        diskRaw: input.diskRaw || null,
        supportApps: parseSupportAppsInput(input.supportAppsRaw),
        status: input.status,
        infraPicId: input.infraPicId || null,
        notes: input.notes?.trim() || null,
      },
    });

    return {
      entityType: "ServerNode",
      entityId: srv.id,
      action: AuditAction.CREATE,
      source: ChangeSource.WEB,
      after: {
        ipAddress: srv.ipAddress,
        hostname: srv.hostname,
        displayName: srv.displayName,
        role: srv.role,
        environment: srv.environment,
        ramGb: srv.ramGb,
        status: srv.status,
      },
      result: srv,
    };
  });

  safeRevalidatePath("/", "layout");
  return { ok: true, data: { id: created.id } };
}

const updateServerSchema = serverInputSchema.extend({
  id: z.string().min(1, "Server ID is required"),
});

export async function updateServerAction(
  raw: z.input<typeof updateServerSchema>,
): Promise<ActionResult<{ capacityLevel?: string; capacityWarning?: string }>> {
  const guard = await authorizeOperationalManager();
  if (!guard.ok) return { ok: false, error: guard.error };
  const parsed = updateServerSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid server update" };
  }
  const input = parsed.data;
  const nextSourceKey = input.hostname.toLowerCase();

  const existing = await prisma.serverNode.findUnique({
    where: { id: input.id },
    include: {
      robots: {
        include: { project: true, runSlots: true },
      },
    },
  });
  if (!existing) return { ok: false, error: "Server node not found" };

  if (nextSourceKey !== existing.sourceKey) {
    const dupHost = await prisma.serverNode.findUnique({ where: { sourceKey: nextSourceKey } });
    if (dupHost && dupHost.id !== input.id) {
      return { ok: false, error: `Hostname "${input.hostname}" is already in use` };
    }
  }
  if (input.ipAddress !== existing.ipAddress) {
    const dupIp = await prisma.serverNode.findFirst({
      where: { ipAddress: input.ipAddress, id: { not: input.id } },
    });
    if (dupIp) {
      return {
        ok: false,
        error: `IP address "${input.ipAddress}" is already assigned to ${dupIp.hostname}`,
      };
    }
  }

  // Capacity Guard §3.1: Environment Isolation check against bound LIVE projects
  if (input.environment !== existing.environment) {
    for (const rob of existing.robots) {
      const check = validateEnvironmentIsolation(
        rob.project.lifecycleStatus,
        input.environment,
      );
      if (!check.valid) {
        return {
          ok: false,
          error: `Cannot change ${existing.hostname} to ${input.environment}: bound robot "${rob.robotName}" (${rob.project.projectCode}) is LIVE and requires a PRODUCTION server.`,
        };
      }
    }
  }

  // Capacity Guard §2.C: Re-evaluate RAM tier capacity against scheduled active/planned jobs
  const tiersRow = await prisma.appSetting.findUnique({ where: { key: "capacity_tiers" } });
  const tiers = Array.isArray(tiersRow?.value)
    ? (tiersRow!.value as unknown as CapacityTier[])
    : DEFAULT_CAPACITY_TIERS;
  const activeJobs = existing.robots.filter(
    (r) =>
      r.operationalStatus === BotStatus.ACTIVE ||
      r.operationalStatus === BotStatus.PLANNED,
  );
  const busyMinutes = activeJobs.reduce(
    (sum, r) => sum + Math.max(r.runSlots.length, 1) * r.durationMinutes,
    0,
  );
  const capScore = evaluateServerCapacity(
    input.ramGb ?? null,
    activeJobs.length,
    busyMinutes,
    tiers,
  );
  const capacityWarning =
    capScore.level === "Over Capacity"
      ? `Warning: ${input.hostname} has ${capScore.activeJobCount} active/planned jobs exceeding RAM tier limit (${capScore.maxAllowedJobs} jobs).`
      : undefined;

  const resolvedStorageGb =
    input.storageGb ?? (input.diskRaw ? parseDiskTotal(input.diskRaw) : null);

  await withAudit(async (tx) => {
    const after = await tx.serverNode.update({
      where: { id: input.id },
      data: {
        sourceKey: nextSourceKey,
        ipAddress: input.ipAddress,
        hostname: input.hostname,
        displayName: input.displayName,
        role: input.role,
        environment: input.environment,
        site: input.site || null,
        osVersion: input.osVersion || null,
        uipathVersion: input.uipathVersion || null,
        cpuCores: input.cpuCores ?? null,
        ramGb: input.ramGb ?? null,
        storageGb: resolvedStorageGb,
        diskRaw: input.diskRaw || null,
        ...(input.supportAppsRaw !== undefined
          ? { supportApps: parseSupportAppsInput(input.supportAppsRaw) }
          : {}),
        status: input.status,
        infraPicId: input.infraPicId || null,
        notes: input.notes?.trim() || null,
      },
    });

    return {
      entityType: "ServerNode",
      entityId: input.id,
      action: AuditAction.UPDATE,
      source: ChangeSource.WEB,
      before: {
        ipAddress: existing.ipAddress,
        hostname: existing.hostname,
        displayName: existing.displayName,
        role: existing.role,
        environment: existing.environment,
        cpuCores: existing.cpuCores,
        ramGb: existing.ramGb,
        storageGb: existing.storageGb,
        status: existing.status,
        infraPicId: existing.infraPicId,
      },
      after: {
        ipAddress: after.ipAddress,
        hostname: after.hostname,
        displayName: after.displayName,
        role: after.role,
        environment: after.environment,
        cpuCores: after.cpuCores,
        ramGb: after.ramGb,
        storageGb: after.storageGb,
        status: after.status,
        infraPicId: after.infraPicId,
      },
      result: undefined,
    };
  });

  safeRevalidatePath("/", "layout");
  return {
    ok: true,
    data: { capacityLevel: capScore.level, capacityWarning },
  };
}

const serverStatusSchema = z.object({
  id: z.string().min(1),
  status: z.enum(nodeStatusValues),
});

export async function updateServerStatusAction(
  id: string,
  status: NodeStatus,
): Promise<ActionResult> {
  const guard = await authorizeOperationalManager();
  if (!guard.ok) return { ok: false, error: guard.error };
  const parsed = serverStatusSchema.safeParse({ id, status });
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid server status" };
  }

  await withAudit(async (tx) => {
    const before = await tx.serverNode.findUniqueOrThrow({ where: { id: parsed.data.id } });
    const after = await tx.serverNode.update({
      where: { id: parsed.data.id },
      data: { status: parsed.data.status },
    });
    return {
      entityType: "ServerNode",
      entityId: parsed.data.id,
      action: AuditAction.UPDATE,
      source: ChangeSource.WEB,
      before: { status: before.status },
      after: { status: after.status },
      result: undefined,
    };
  });
  safeRevalidatePath("/", "layout");
  return { ok: true };
}

export interface ServerDeleteBlockers {
  robots: number;
  licenses: number;
  total: number;
}

const deleteServerSchema = z.object({
  id: z.string().min(1, "Server ID is required"),
});

export async function deleteServerAction(
  raw: z.input<typeof deleteServerSchema> | string,
): Promise<ActionResult<{ blockers?: ServerDeleteBlockers }>> {
  const guard = await authorizeOperationalManager();
  if (!guard.ok) return { ok: false, error: guard.error };
  const payload = typeof raw === "string" ? { id: raw } : raw;
  const parsed = deleteServerSchema.safeParse(payload);
  if (!parsed.success) {
    return { ok: false, error: "Invalid server ID" };
  }
  const { id } = parsed.data;

  const target = await prisma.serverNode.findUnique({
    where: { id },
    include: {
      _count: { select: { robots: true, licenses: true } },
    },
  });
  if (!target) return { ok: false, error: "Server node not found" };

  const blockers: ServerDeleteBlockers = {
    robots: target._count.robots,
    licenses: target._count.licenses,
    total: target._count.robots + target._count.licenses,
  };

  if (blockers.total > 0) {
    const parts: string[] = [];
    if (blockers.robots > 0) parts.push(`${blockers.robots} robot job(s)`);
    if (blockers.licenses > 0) parts.push(`${blockers.licenses} license(s)`);
    return {
      ok: false,
      error: `Cannot delete server "${target.hostname}" (${target.ipAddress}) because it still has ${parts.join(" and ")} attached. Reassign/detach them first, or set the server status to RETIRED.`,
      data: { blockers },
    };
  }

  await withAudit(async (tx) => {
    await tx.serverNode.delete({ where: { id } });
    return {
      entityType: "ServerNode",
      entityId: id,
      action: AuditAction.DELETE,
      source: ChangeSource.WEB,
      before: {
        ipAddress: target.ipAddress,
        hostname: target.hostname,
        displayName: target.displayName,
        role: target.role,
        environment: target.environment,
      },
      result: undefined,
    };
  });

  safeRevalidatePath("/", "layout");
  return { ok: true };
}

// ───────────────────────────── 2. License CRUD ─────────────────────────────

const createLicenseSchema = z.object({
  licenseCode: z.string().trim().min(2, "License code is required"),
  vendor: z.string().trim().min(2, "Vendor is required"),
  licenseType: z.enum(licenseTypeValues).default(LicenseType.UNATTENDED),
  account: z.string().trim().optional().nullable(),
  startDate: z.string().optional().nullable(),
  expiryDate: z.string().optional().nullable(), // null/empty = Unknown
  serverId: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
});

export async function createLicenseAction(
  raw: z.input<typeof createLicenseSchema>,
): Promise<ActionResult<{ id: string; healthStatus: LicenseHealthStatus }>> {
  const guard = await authorizeOperationalManager();
  if (!guard.ok) return { ok: false, error: guard.error };
  const parsed = createLicenseSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid license input" };
  }
  const input = parsed.data;

  const dup = await prisma.license.findUnique({
    where: { licenseCode: input.licenseCode },
  });
  if (dup) {
    return {
      ok: false,
      error: `License code "${input.licenseCode}" already exists`,
    };
  }

  const startDate = input.startDate ? normalizeDate(input.startDate, false).date : null;
  const expiryDate = input.expiryDate ? normalizeDate(input.expiryDate, false).date : null;
  const evalRes = evaluateLicenseExpiry(expiryDate, todayUtc());

  const created = await withAudit(async (tx) => {
    const srv = input.serverId
      ? await tx.serverNode.findUnique({ where: { id: input.serverId } })
      : null;

    const lic = await tx.license.create({
      data: {
        licenseCode: input.licenseCode,
        vendor: input.vendor,
        licenseType: input.licenseType,
        account: input.account || null,
        startDate,
        expiryDate,
        serverId: srv?.id ?? null,
        targetHost: srv?.hostname ?? null,
        targetIp: srv?.ipAddress ?? null,
        notes: input.notes?.trim() || null,
      },
    });

    return {
      entityType: "License",
      entityId: lic.id,
      action: AuditAction.CREATE,
      source: ChangeSource.WEB,
      after: {
        licenseCode: lic.licenseCode,
        vendor: lic.vendor,
        licenseType: lic.licenseType,
        serverId: lic.serverId,
        expiryDate: lic.expiryDate,
        healthStatus: evalRes.status,
      },
      result: lic,
    };
  });

  safeRevalidatePath("/", "layout");
  return { ok: true, data: { id: created.id, healthStatus: evalRes.status } };
}

const updateLicenseFullSchema = createLicenseSchema.extend({
  id: z.string().min(1, "License ID is required"),
});

export async function updateLicenseAction(
  raw: z.input<typeof updateLicenseFullSchema>,
): Promise<
  ActionResult<{
    healthStatus: LicenseHealthStatus;
    impactedRobotsCount: number;
    impactWarning?: string;
  }>
> {
  const guard = await authorizeOperationalManager();
  if (!guard.ok) return { ok: false, error: guard.error };
  const parsed = updateLicenseFullSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid license update" };
  }
  const input = parsed.data;

  const existing = await prisma.license.findUnique({
    where: { id: input.id },
    include: { robots: { select: { id: true, robotName: true, operationalStatus: true } } },
  });
  if (!existing) return { ok: false, error: "License not found" };

  if (input.licenseCode !== existing.licenseCode) {
    const dup = await prisma.license.findUnique({
      where: { licenseCode: input.licenseCode },
    });
    if (dup && dup.id !== input.id) {
      return { ok: false, error: `License code "${input.licenseCode}" is already used` };
    }
  }

  const startDate = input.startDate ? normalizeDate(input.startDate, false).date : null;
  const expiryDate = input.expiryDate ? normalizeDate(input.expiryDate, false).date : null;
  const evalRes = evaluateLicenseExpiry(expiryDate, todayUtc());

  let impactedRobotsCount = 0;
  let impactWarning: string | undefined;

  await withAudit(async (tx) => {
    const srv = input.serverId
      ? await tx.serverNode.findUnique({ where: { id: input.serverId } })
      : null;

    const after = await tx.license.update({
      where: { id: input.id },
      data: {
        licenseCode: input.licenseCode,
        vendor: input.vendor,
        licenseType: input.licenseType,
        account: input.account || null,
        startDate,
        expiryDate,
        serverId: srv?.id ?? null,
        targetHost: srv?.hostname ?? null,
        targetIp: srv?.ipAddress ?? null,
        notes: input.notes?.trim() || null,
      },
    });

    // Evaluate impact on linked robots (direct licenseId or robots on bound server for UiPath)
    const affectedRobots = await tx.robot.findMany({
      where: {
        OR: [
          { licenseId: after.id },
          ...(after.vendor === "UiPath" && after.serverId
            ? [{ serverId: after.serverId }]
            : []),
        ],
      },
      select: { id: true, robotName: true, operationalStatus: true },
    });
    impactedRobotsCount = affectedRobots.length;

    if (evalRes.status === "Expired" && affectedRobots.length > 0) {
      await tx.robot.updateMany({
        where: { id: { in: affectedRobots.map((r) => r.id) } },
        data: { needsReview: true },
      });
      impactWarning = `License ${after.licenseCode} is Expired and affects ${affectedRobots.length} robot job(s); flagged for review.`;
    }

    return {
      entityType: "License",
      entityId: input.id,
      action: AuditAction.UPDATE,
      source: ChangeSource.WEB,
      before: {
        licenseCode: existing.licenseCode,
        vendor: existing.vendor,
        licenseType: existing.licenseType,
        account: existing.account,
        startDate: existing.startDate,
        expiryDate: existing.expiryDate,
        serverId: existing.serverId,
      },
      after: {
        licenseCode: after.licenseCode,
        vendor: after.vendor,
        licenseType: after.licenseType,
        account: after.account,
        startDate: after.startDate,
        expiryDate: after.expiryDate,
        serverId: after.serverId,
        healthStatus: evalRes.status,
      },
      result: undefined,
    };
  });

  safeRevalidatePath("/", "layout");
  return {
    ok: true,
    data: { healthStatus: evalRes.status, impactedRobotsCount, impactWarning },
  };
}

const updateLicenseExpirySchema = z.object({
  id: z.string().min(1),
  expiryDate: z.string().optional().nullable(), // YYYY-MM-DD or empty -> Unknown (null)
  notes: z.string().optional().nullable(),
});

/** Decision #1: Edit UiPath (Unknown) or Microsoft 365 license expiry date directly in UI. */
export async function updateLicenseExpiryAction(
  raw: z.input<typeof updateLicenseExpirySchema>,
): Promise<ActionResult> {
  const guard = await authorizeOperationalManager();
  if (!guard.ok) return { ok: false, error: guard.error };
  const parsed = updateLicenseExpirySchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid license input" };
  }
  const { id, expiryDate, notes } = parsed.data;
  const nextExpiry = expiryDate ? normalizeDate(expiryDate, false).date : null;
  const evalRes = evaluateLicenseExpiry(nextExpiry, todayUtc());

  await withAudit(async (tx) => {
    const before = await tx.license.findUniqueOrThrow({ where: { id } });
    const after = await tx.license.update({
      where: { id },
      data: {
        expiryDate: nextExpiry,
        ...(notes !== undefined ? { notes: notes?.trim() || null } : {}),
      },
    });
    if (evalRes.status === "Expired") {
      await tx.robot.updateMany({
        where: { licenseId: id },
        data: { needsReview: true },
      });
    }
    return {
      entityType: "License",
      entityId: id,
      action: AuditAction.UPDATE,
      source: ChangeSource.WEB,
      before: { expiryDate: before.expiryDate, notes: before.notes },
      after: {
        expiryDate: after.expiryDate,
        notes: after.notes,
        healthStatus: evalRes.status,
      },
      result: undefined,
    };
  });

  safeRevalidatePath("/", "layout");
  return { ok: true };
}

const deleteLicenseSchema = z.object({
  id: z.string().min(1, "License ID is required"),
  unassignFirst: z.boolean().default(false),
});

export async function deleteLicenseAction(
  raw: z.input<typeof deleteLicenseSchema> | string,
): Promise<ActionResult<{ attachedRobots?: Array<{ id: string; robotName: string }> }>> {
  const guard = await authorizeOperationalManager();
  if (!guard.ok) return { ok: false, error: guard.error };
  const payload = typeof raw === "string" ? { id: raw, unassignFirst: false } : raw;
  const parsed = deleteLicenseSchema.safeParse(payload);
  if (!parsed.success) {
    return { ok: false, error: "Invalid license delete request" };
  }
  const { id, unassignFirst } = parsed.data;

  const target = await prisma.license.findUnique({
    where: { id },
    include: { robots: { select: { id: true, robotName: true } } },
  });
  if (!target) return { ok: false, error: "License not found" };

  if (target.robots.length > 0 && !unassignFirst) {
    const names = target.robots.map((r) => r.robotName).join(", ");
    return {
      ok: false,
      error: `Cannot delete license "${target.licenseCode}" because it is bound to ${target.robots.length} robot(s): ${names}. Unassign the robots first to proceed.`,
      data: { attachedRobots: target.robots },
    };
  }

  await withAudit(async (tx) => {
    if (target.robots.length > 0 && unassignFirst) {
      await tx.robot.updateMany({
        where: { licenseId: id },
        data: { licenseId: null },
      });
    }
    await tx.license.delete({ where: { id } });

    return {
      entityType: "License",
      entityId: id,
      action: AuditAction.DELETE,
      source: ChangeSource.WEB,
      before: {
        licenseCode: target.licenseCode,
        vendor: target.vendor,
        licenseType: target.licenseType,
        unassignedRobotCount: unassignFirst ? target.robots.length : 0,
      },
      result: undefined,
    };
  });

  safeRevalidatePath("/", "layout");
  return { ok: true };
}

// ───────────────────────────── 3. SftpEndpoint CRUD (No Credentials!) ─────────────────────────────

const sftpSchema = z.object({
  host: z.string().trim().min(2, "SFTP host / IP is required"),
  port: z.number().int().min(1).max(65535).optional().nullable().default(22),
  type: z.string().trim().min(1).max(32).default("SFTP"),
  description: z.string().trim().optional().nullable(),
});

export async function createSftpEndpointAction(
  raw: z.input<typeof sftpSchema>,
): Promise<ActionResult<{ id: string }>> {
  const guard = await authorizeOperationalManager();
  if (!guard.ok) return { ok: false, error: guard.error };
  const parsed = sftpSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid SFTP endpoint" };
  }
  const input = parsed.data;
  const effectivePort = input.port ?? 22;
  const sourceKey = `${input.host.toLowerCase()}:${effectivePort}`;

  const dup = await prisma.sftpEndpoint.findUnique({ where: { sourceKey } });
  if (dup) {
    return {
      ok: false,
      error: `SFTP endpoint "${input.host}:${effectivePort}" already exists`,
    };
  }

  const created = await withAudit(async (tx) => {
    const ep = await tx.sftpEndpoint.create({
      data: {
        sourceKey,
        host: input.host,
        port: effectivePort,
        type: input.type.toUpperCase(),
        description: input.description || null,
      },
    });
    return {
      entityType: "SftpEndpoint",
      entityId: ep.id,
      action: AuditAction.CREATE,
      source: ChangeSource.WEB,
      after: {
        host: ep.host,
        port: ep.port,
        type: ep.type,
        description: ep.description,
      },
      result: ep,
    };
  });

  safeRevalidatePath("/", "layout");
  return { ok: true, data: { id: created.id } };
}

const updateSftpSchema = sftpSchema.extend({
  id: z.string().min(1, "Endpoint ID is required"),
});

export async function updateSftpEndpointAction(
  raw: z.input<typeof updateSftpSchema>,
): Promise<ActionResult> {
  const guard = await authorizeOperationalManager();
  if (!guard.ok) return { ok: false, error: guard.error };
  const parsed = updateSftpSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid SFTP update" };
  }
  const input = parsed.data;
  const effectivePort = input.port ?? 22;
  const nextSourceKey = `${input.host.toLowerCase()}:${effectivePort}`;

  const existing = await prisma.sftpEndpoint.findUnique({ where: { id: input.id } });
  if (!existing) return { ok: false, error: "SFTP endpoint not found" };

  if (nextSourceKey !== existing.sourceKey) {
    const dup = await prisma.sftpEndpoint.findUnique({ where: { sourceKey: nextSourceKey } });
    if (dup && dup.id !== input.id) {
      return {
        ok: false,
        error: `SFTP endpoint "${input.host}:${effectivePort}" already exists`,
      };
    }
  }

  await withAudit(async (tx) => {
    const after = await tx.sftpEndpoint.update({
      where: { id: input.id },
      data: {
        sourceKey: nextSourceKey,
        host: input.host,
        port: effectivePort,
        type: input.type.toUpperCase(),
        description: input.description || null,
      },
    });
    return {
      entityType: "SftpEndpoint",
      entityId: input.id,
      action: AuditAction.UPDATE,
      source: ChangeSource.WEB,
      before: {
        host: existing.host,
        port: existing.port,
        type: existing.type,
        description: existing.description,
      },
      after: {
        host: after.host,
        port: after.port,
        type: after.type,
        description: after.description,
      },
      result: undefined,
    };
  });

  safeRevalidatePath("/", "layout");
  return { ok: true };
}

const deleteSftpSchema = z.object({
  id: z.string().min(1, "Endpoint ID is required"),
});

export async function deleteSftpEndpointAction(
  raw: z.input<typeof deleteSftpSchema> | string,
): Promise<ActionResult> {
  const guard = await authorizeOperationalManager();
  if (!guard.ok) return { ok: false, error: guard.error };
  const payload = typeof raw === "string" ? { id: raw } : raw;
  const parsed = deleteSftpSchema.safeParse(payload);
  if (!parsed.success) {
    return { ok: false, error: "Invalid endpoint ID" };
  }

  await withAudit(async (tx) => {
    const before = await tx.sftpEndpoint.findUniqueOrThrow({ where: { id: parsed.data.id } });
    await tx.sftpEndpoint.delete({ where: { id: parsed.data.id } });
    return {
      entityType: "SftpEndpoint",
      entityId: parsed.data.id,
      action: AuditAction.DELETE,
      source: ChangeSource.WEB,
      before: {
        host: before.host,
        port: before.port,
        type: before.type,
        description: before.description,
      },
      result: undefined,
    };
  });

  safeRevalidatePath("/", "layout");
  return { ok: true };
}
