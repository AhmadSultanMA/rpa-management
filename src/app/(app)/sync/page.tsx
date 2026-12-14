import { Suspense } from "react";
import { connection } from "next/server";
import {
  AuditLogDto,
  BatchDto,
  ConflictDto,
  SyncWorkspace,
} from "@/components/sync/sync-workspace";
import { enforceRouteAccess } from "@/lib/rbac-server";
import { getSyncAndSettingsData } from "@/server/services/queries";

async function SyncContent() {
  await connection();
  await enforceRouteAccess("/sync");
  const { batches, conflicts, auditLogs } = await getSyncAndSettingsData();

  const batchDtos: BatchDto[] = batches.map((b) => ({
    id: b.id,
    fileName: b.fileName,
    fileSha256: b.fileSha256,
    mode: b.mode,
    createdAt: b.createdAt.toISOString().replace("T", " ").slice(0, 19),
    stats: (b.stats ?? {}) as BatchDto["stats"],
  }));

  const conflictDtos: ConflictDto[] = conflicts.map((c) => ({
    id: c.id,
    batchFileName: c.batch.fileName,
    entityType: c.entityType,
    entityId: c.entityId,
    excelValue: (c.excelValue ?? {}) as Record<string, unknown>,
    webValue: (c.webValue ?? {}) as Record<string, unknown>,
    state: c.state,
    createdAt: c.createdAt.toISOString().replace("T", " ").slice(0, 19),
  }));

  const auditDtos: AuditLogDto[] = auditLogs.map((a) => ({
    id: a.id,
    entityType: a.entityType,
    entityId: a.entityId,
    action: a.action,
    source: a.source,
    actorName: a.actorName,
    diffPayload:
      a.diffPayload && typeof a.diffPayload === "object"
        ? (a.diffPayload as Record<string, unknown>)
        : null,
    createdAt: a.createdAt.toISOString().replace("T", " ").slice(0, 19),
  }));

  return (
    <SyncWorkspace
      batches={batchDtos}
      conflicts={conflictDtos}
      auditLogs={auditDtos}
    />
  );
}

export default function SyncPage() {
  return (
    <Suspense
      fallback={
        <div className="py-12 text-center text-xs text-muted-foreground">
          Loading Excel Sync &amp; Audit Trail...
        </div>
      }
    >
      <SyncContent />
    </Suspense>
  );
}
