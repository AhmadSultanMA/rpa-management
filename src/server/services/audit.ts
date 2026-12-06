import { AuditAction, ChangeSource, Prisma, PrismaClient } from "@prisma/client";
import { prisma as defaultPrisma } from "@/lib/prisma";
import { LOCAL_ADMIN_ACTOR_ID } from "./active-pic";

export type DbClient = PrismaClient | Prisma.TransactionClient;

/** Compute shallow field-level diff { field: [before, after] } ignoring timestamps. */
export function computeDiff(
  before: Record<string, unknown> | null,
  after: Record<string, unknown> | null,
): Record<string, [unknown, unknown]> | null {
  if (!before && !after) return null;
  const skip = new Set(["createdAt", "updatedAt"]);
  const keys = new Set([
    ...Object.keys(before ?? {}),
    ...Object.keys(after ?? {}),
  ]);
  const diff: Record<string, [unknown, unknown]> = {};

  const norm = (v: unknown): unknown =>
    v instanceof Date ? v.toISOString() : v === undefined ? null : v;

  for (const k of keys) {
    if (skip.has(k)) continue;
    const bv = norm(before?.[k]);
    const av = norm(after?.[k]);
    if (JSON.stringify(bv) !== JSON.stringify(av)) {
      diff[k] = [bv, av];
    }
  }
  return Object.keys(diff).length > 0 ? diff : null;
}

export async function recordAuditLog(
  db: DbClient,
  params: {
    entityType: string;
    entityId: string;
    action: AuditAction;
    source: ChangeSource;
    changedById?: string | null;
    batchId?: string | null;
    before?: Record<string, unknown> | null;
    after?: Record<string, unknown> | null;
  },
): Promise<void> {
  const diffPayload = computeDiff(params.before ?? null, params.after ?? null);
  const resolvedActor =
    params.changedById !== undefined
      ? params.changedById
      : params.source === ChangeSource.WEB
        ? LOCAL_ADMIN_ACTOR_ID
        : null;

  await db.syncAuditLog.create({
    data: {
      entityType: params.entityType,
      entityId: params.entityId,
      action: params.action,
      source: params.source,
      changedById: resolvedActor,
      batchId: params.batchId ?? null,
      diffPayload: diffPayload ? (diffPayload as Prisma.InputJsonValue) : Prisma.JsonNull,
    },
  });
}

export interface WithAuditOperation<TResult> {
  entityType: string;
  entityId: string;
  action: AuditAction;
  source?: ChangeSource;
  changedById?: string | null;
  batchId?: string | null;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  result: TResult;
}

/**
 * Transactional wrapper for all Web CRUD mutations.
 * Executes `work(tx)` atomically and records a `SyncAuditLog` row attributed to
 * the consistent default local admin actor (`LOCAL_ADMIN_ACTOR_ID`).
 */
export async function withAudit<TResult>(
  work: (tx: Prisma.TransactionClient) => Promise<WithAuditOperation<TResult>>,
  client: PrismaClient = defaultPrisma,
): Promise<TResult> {
  return client.$transaction(async (tx) => {
    const outcome = await work(tx);
    await recordAuditLog(tx, {
      entityType: outcome.entityType,
      entityId: outcome.entityId,
      action: outcome.action,
      source: outcome.source ?? ChangeSource.WEB,
      changedById: outcome.changedById ?? LOCAL_ADMIN_ACTOR_ID,
      batchId: outcome.batchId ?? null,
      before: outcome.before ?? null,
      after: outcome.after ?? null,
    });
    return outcome.result;
  });
}
