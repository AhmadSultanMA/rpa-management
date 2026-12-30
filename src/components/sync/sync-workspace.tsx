"use client";

import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { ConflictState } from "@prisma/client";
import {
  CheckIcon,
  DownloadIcon,
  FileSpreadsheetIcon,
  HistoryIcon,
  PrinterIcon,
  ShieldQuestionIcon,
  UploadIcon,
  XIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  resolveConflictAction,
  uploadExcelAction,
} from "@/server/actions/sync-actions";
import type { ImportExecutionResult } from "@/server/excel/importer";

export interface ConflictDto {
  id: string;
  batchFileName: string;
  entityType: string;
  entityId: string;
  excelValue: Record<string, unknown>;
  webValue: Record<string, unknown>;
  state: ConflictState;
  createdAt: string;
}

export interface BatchDto {
  id: string;
  fileName: string;
  fileSha256: string;
  mode: string;
  createdAt: string;
  stats: Record<string, { created: number; updated: number; unchanged: number; conflicts: number }>;
}

export interface AuditLogDto {
  id: string;
  entityType: string;
  entityId: string;
  action: string;
  source: string;
  actorName: string;
  diffPayload: Record<string, unknown> | null;
  createdAt: string;
}

export function SyncWorkspace({
  batches,
  conflicts,
  auditLogs,
}: {
  batches: BatchDto[];
  conflicts: ConflictDto[];
  auditLogs: AuditLogDto[];
}) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [importMode, setImportMode] = useState<"AUTO" | "REIMPORT" | "ROUNDTRIP">(
    "AUTO",
  );
  const [preview, setPreview] = useState<ImportExecutionResult | null>(null);
  const [isPending, startTransition] = useTransition();

  const runUpload = (dryRun: boolean) => {
    const file = fileRef.current?.files?.[0];
    if (!file) {
      toast.error("Choose an .xlsx workbook first");
      return;
    }
    startTransition(async () => {
      const fd = new FormData();
      fd.set("file", file);
      fd.set("dryRun", String(dryRun));
      if (importMode !== "AUTO") {
        fd.set("mode", importMode);
      }
      const res = await uploadExcelAction(fd);
      if (!res.ok || !res.data) {
        toast.error(res.error ?? "Import failed");
        return;
      }
      setPreview(res.data);
      toast.success(
        dryRun
          ? "Dry-run preview ready — no database rows altered yet"
          : `Workbook imported (${res.data.mode})`,
      );
    });
  };

  const pendingConflicts = conflicts.filter((c) => c.state === "PENDING");

  return (
    <div className="space-y-4">
      <div className="sticky -top-4 z-10 -mx-4 -mt-4 border-b bg-background px-4 py-3 md:-top-6 md:-mx-6 md:-mt-6 md:px-6">
        <h1 className="text-2xl font-bold tracking-tight">
          Excel Sync, Reporting Export &amp; Audit Trail
        </h1>
        <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
          6-sheet round-trip .xlsx snapshot export, print-ready executive reports, dry-run diff preview &amp; field-level audit logs
        </p>
      </div>

      {/* Export & Executive Reports Hub (Skill rpa-reporting-export §2) */}
      <div className="grid gap-3 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold">
              1. Full Workbook Snapshot (.xlsx)
            </CardTitle>
            <CardDescription className="text-xs">
              6 sheets (<code>Manage RPA</code>, <code>Ongoing Timeline</code>, <code>To Do List RPA</code>, <code>Manage Robot</code>, <code>IP RPA</code>, <code>Executive Summary &amp; Alerts</code>) + hidden <code>System_Record_ID</code>
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Link
              href="/api/export/workbook"
              prefetch={false}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/85"
            >
              <DownloadIcon className="size-3.5" />
              Download .xlsx Snapshot
            </Link>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold">
              2. Weekly PIC &amp; Project Digest
            </CardTitle>
            <CardDescription className="text-xs">
              7-day phase transitions, blocked/at-risk tasks per PIC &amp; 14-day Go-Live schedule
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <Link
              href="/reports/print/weekly-digest"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/85"
            >
              <PrinterIcon className="size-3.5" />
              Print / Save PDF
            </Link>
            <Link
              href="/api/export/weekly-digest"
              prefetch={false}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium hover:bg-muted"
            >
              <DownloadIcon className="size-3.5" />
              .md
            </Link>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold">
              3. Infra &amp; License Compliance
            </CardTitle>
            <CardDescription className="text-xs">
              Server inventory by environment, slot utilization per IP &amp; 30/60/90d license renewals
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <Link
              href="/reports/print/compliance"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/85"
            >
              <PrinterIcon className="size-3.5" />
              Print / Save PDF
            </Link>
            <Link
              href="/api/export/compliance"
              prefetch={false}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium hover:bg-muted"
            >
              <DownloadIcon className="size-3.5" />
              .md
            </Link>
          </CardContent>
        </Card>
      </div>

      {/* Upload & Preview Card */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-sm font-semibold">
            <FileSpreadsheetIcon className="size-4 text-emerald-600" />
            Idempotent Excel Workbook Re-Import (.xlsx)
          </CardTitle>
          <CardDescription className="text-xs">
            Records edited in the web UI carry <code>manualWebOverride = true</code> and are held in Conflict Review instead of being overwritten.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.xlsm"
              className="rounded-lg border bg-background px-2.5 py-1.5 text-xs file:mr-2 file:rounded file:border-0 file:bg-muted file:px-2 file:py-1 file:text-xs file:font-medium"
            />
            <select
              aria-label="Excel import mode"
              value={importMode}
              onChange={(e) =>
                setImportMode(
                  e.target.value as "AUTO" | "REIMPORT" | "ROUNDTRIP",
                )
              }
              className="h-8 rounded-lg border bg-background px-2 text-xs"
            >
              <option value="AUTO">Auto-Detect (Source or Round-Trip)</option>
              <option value="ROUNDTRIP">
                Round-Trip Snapshot (System_Record_ID)
              </option>
              <option value="REIMPORT">Legacy Source Workbook</option>
            </select>
            <Button
              variant="outline"
              size="sm"
              disabled={isPending}
              onClick={() => runUpload(true)}
            >
              Preview Diff (Dry-Run)
            </Button>
            <Button
              size="sm"
              disabled={isPending}
              onClick={() => runUpload(false)}
            >
              <UploadIcon className="size-3.5" />
              Commit Sync to Database
            </Button>
          </div>

          {preview && (
            <div className="space-y-2 rounded-lg border bg-muted/20 p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
                <span>
                  {preview.dryRun ? "Dry-Run Preview" : "Committed Batch"}:{" "}
                  {preview.report.fileName} ({preview.mode})
                </span>
                <span className="font-mono text-[11px] text-muted-foreground">
                  SHA-256: {preview.report.fileSha256.slice(0, 16)}…
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
                {Object.entries(preview.stats).map(([entity, st]) => (
                  <div
                    key={entity}
                    className="rounded border bg-card p-2 text-[11px]"
                  >
                    <div className="font-semibold capitalize">{entity}</div>
                    <div className="text-emerald-600">+{st.created} new</div>
                    <div className="text-blue-600">~{st.updated} upd</div>
                    <div className="text-muted-foreground">={st.unchanged} eq</div>
                    {st.conflicts > 0 && (
                      <div className="font-semibold text-rose-600">
                        !{st.conflicts} conflict
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Tabs defaultValue="conflicts" className="w-full">
        <TabsList>
          <TabsTrigger value="conflicts">
            <ShieldQuestionIcon className="size-3.5" /> Conflict Review (
            {pendingConflicts.length} pending)
          </TabsTrigger>
          <TabsTrigger value="audits">
            <HistoryIcon className="size-3.5" /> Sync Audit Log (
            {auditLogs.length})
          </TabsTrigger>
          <TabsTrigger value="batches">
            Import Batches ({batches.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="conflicts" className="space-y-2.5 pt-3">
          {conflicts.length === 0 ? (
            <div className="rounded-xl border bg-card py-10 text-center text-xs text-muted-foreground">
              Zero conflicts in queue — Web and Excel states are aligned.
            </div>
          ) : (
            conflicts.map((c) => (
              <Card key={c.id}>
                <CardContent className="space-y-2.5 p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-semibold">{c.entityType}</span>{" "}
                      <span className="font-mono text-muted-foreground">
                        ({c.entityId})
                      </span>{" "}
                      • Batch: {c.batchFileName}
                    </div>
                    {c.state === "PENDING" ? (
                      <div className="flex items-center gap-1.5">
                        <Button
                          size="xs"
                          variant="outline"
                          disabled={isPending}
                          onClick={() => {
                            startTransition(async () => {
                              await resolveConflictAction(c.id, "KEEP_WEB");
                              toast.success("Web value preserved");
                            });
                          }}
                        >
                          <XIcon className="size-3" /> Keep Web
                        </Button>
                        <Button
                          size="xs"
                          disabled={isPending}
                          onClick={() => {
                            startTransition(async () => {
                              await resolveConflictAction(c.id, "ACCEPT_EXCEL");
                              toast.success("Excel value accepted & applied");
                            });
                          }}
                        >
                          <CheckIcon className="size-3" /> Accept Excel
                        </Button>
                      </div>
                    ) : (
                      <span className="rounded bg-muted px-2 py-0.5 font-mono text-[11px]">
                        {c.state}
                      </span>
                    )}
                  </div>

                  <div className="grid gap-2 md:grid-cols-2">
                    <div className="rounded border bg-muted/20 p-2">
                      <div className="mb-1 font-semibold text-[11px]">
                        Current Web State (Protected)
                      </div>
                      <pre className="overflow-x-auto font-mono text-[11px] text-muted-foreground">
                        {JSON.stringify(c.webValue, null, 2)}
                      </pre>
                    </div>
                    <div className="rounded border bg-blue-500/5 p-2">
                      <div className="mb-1 font-semibold text-[11px] text-blue-700 dark:text-blue-300">
                        Incoming Excel Payload
                      </div>
                      <pre className="overflow-x-auto font-mono text-[11px] text-muted-foreground">
                        {JSON.stringify(c.excelValue, null, 2)}
                      </pre>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))
          )}
        </TabsContent>

        <TabsContent value="audits" className="pt-3">
          <div className="overflow-hidden rounded-xl border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-xs">Timestamp (UTC)</TableHead>
                  <TableHead className="text-xs">Actor (Active PIC)</TableHead>
                  <TableHead className="text-xs">Action / Source</TableHead>
                  <TableHead className="text-xs">Entity</TableHead>
                  <TableHead className="text-xs">Field Diff</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {auditLogs.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell className="py-2 font-mono text-[11px] text-muted-foreground">
                      {a.createdAt}
                    </TableCell>
                    <TableCell className="py-2 text-xs font-medium">
                      {a.actorName}
                    </TableCell>
                    <TableCell className="py-2 text-xs">
                      <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px]">
                        {a.action}
                      </span>{" "}
                      <span className="text-[11px] text-muted-foreground">
                        ({a.source})
                      </span>
                    </TableCell>
                    <TableCell className="py-2 text-xs">
                      {a.entityType}{" "}
                      <span className="font-mono text-[10px] text-muted-foreground">
                        {a.entityId.slice(0, 10)}
                      </span>
                    </TableCell>
                    <TableCell className="max-w-md truncate py-2 font-mono text-[11px] text-muted-foreground">
                      {a.diffPayload ? JSON.stringify(a.diffPayload) : "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </TabsContent>

        <TabsContent value="batches" className="pt-3">
          <div className="overflow-hidden rounded-xl border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-xs">Imported At</TableHead>
                  <TableHead className="text-xs">Workbook</TableHead>
                  <TableHead className="text-xs">Mode</TableHead>
                  <TableHead className="text-xs">SHA-256</TableHead>
                  <TableHead className="text-xs">Summary</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {batches.map((b) => (
                  <TableRow key={b.id}>
                    <TableCell className="py-2 font-mono text-[11px]">
                      {b.createdAt}
                    </TableCell>
                    <TableCell className="py-2 text-xs font-medium">
                      {b.fileName}
                    </TableCell>
                    <TableCell className="py-2 font-mono text-xs">
                      {b.mode}
                    </TableCell>
                    <TableCell className="py-2 font-mono text-[11px] text-muted-foreground">
                      {b.fileSha256.slice(0, 16)}…
                    </TableCell>
                    <TableCell className="py-2 text-xs text-muted-foreground">
                      {b.stats?.projects
                        ? `Projects +${b.stats.projects.created}/~${b.stats.projects.updated}, Tasks +${b.stats.tasks?.created ?? 0}/~${b.stats.tasks?.updated ?? 0}`
                        : "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
