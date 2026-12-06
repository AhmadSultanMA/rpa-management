"use client";

import { useState, useTransition } from "react";
import {
  BotStatus,
  Environment,
  LicenseType,
  NodeStatus,
  ServerRole,
} from "@prisma/client";
import {
  CpuIcon,
  HardDriveIcon,
  KeyRoundIcon,
  NetworkIcon,
  ServerIcon,
} from "lucide-react";
import { toast } from "sonner";
import { DayMatrix } from "@/components/robots/day-matrix";
import {
  BotStatusBadge,
  CapacityLevelBadge,
  LicenseHealthBadge,
} from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatMinuteWib } from "@/lib/format";
import { ENV_LABELS } from "@/lib/tokens";
import {
  updateLicenseExpiryAction,
  updateServerStatusAction,
} from "@/server/actions/infra-actions";
import type { ServerCapacityScore } from "@/server/domain/capacity-guard/capacity";
import type { LicenseHealthStatus } from "@/server/domain/capacity-guard/license";

export interface ServerCardDto {
  id: string;
  displayName: string;
  hostname: string;
  ipAddress: string;
  role: ServerRole;
  environment: Environment;
  site: string | null;
  osVersion: string | null;
  uipathVersion: string | null;
  cpuCores: number | null;
  ramGb: number | null;
  storageGb: number | null;
  status: NodeStatus;
  infraPicName: string | null;
  supportApps: Record<string, unknown> | null;
  capacity: ServerCapacityScore;
  licenses: Array<{
    id: string;
    licenseCode: string;
    vendor: string;
    licenseType: LicenseType;
    expiryDate: string | null;
    healthStatus: LicenseHealthStatus;
  }>;
  robots: Array<{
    id: string;
    robotName: string;
    projectCode: string;
    operationalStatus: BotStatus;
    durationMinutes: number;
    scheduleText: string | null;
    runSlots: number[];
  }>;
}

export interface LicenseRowDto {
  id: string;
  licenseCode: string;
  vendor: string;
  licenseType: LicenseType;
  account: string | null;
  hostname: string;
  ipAddress: string;
  startDate: string | null;
  expiryDate: string | null;
  healthStatus: LicenseHealthStatus;
  daysRemaining: number | null;
  notes: string | null;
}

export interface SftpEndpointDto {
  id: string;
  host: string;
  port: number | null;
  type: string | null;
  description: string | null;
}

export function InfraWorkspace({
  servers,
  licenses,
  sftpEndpoints,
}: {
  servers: ServerCardDto[];
  licenses: LicenseRowDto[];
  sftpEndpoints: SftpEndpointDto[];
}) {
  const [roleFilter, setRoleFilter] = useState<string>("ALL");
  const [selectedServerId, setSelectedServerId] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const visibleServers = servers.filter(
    (s) => roleFilter === "ALL" || s.role === roleFilter,
  );
  const selectedServer =
    servers.find((s) => s.id === selectedServerId) ?? null;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">
          Infrastructure, Licenses &amp; Endpoints (IP RPA &amp; SFTP)
        </h1>
        <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
          <span className="font-mono font-medium tabular-nums">{servers.length}</span> server/VM nodes • <span className="font-mono font-medium tabular-nums">{licenses.length}</span> licenses (UiPath expiry editable inline) • <span className="font-mono font-medium tabular-nums">{sftpEndpoints.length}</span> SFTP endpoints
        </p>
      </div>

      <Tabs defaultValue="servers" className="w-full">
        <TabsList>
          <TabsTrigger value="servers">
            <ServerIcon className="size-3.5" /> Server Nodes ({servers.length})
          </TabsTrigger>
          <TabsTrigger value="licenses">
            <KeyRoundIcon className="size-3.5" /> Licenses ({licenses.length})
          </TabsTrigger>
          <TabsTrigger value="sftp">
            <NetworkIcon className="size-3.5" /> SFTP Reference ({sftpEndpoints.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="servers" className="space-y-3 pt-3">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                ["ALL", `All (${servers.length})`],
                ["ROBOT_UNATTENDED", "Unattended Bots"],
                ["ROBOT_ATTENDED", "Attended Bots"],
                ["ORCHESTRATOR", "Orchestrator"],
                ["DATABASE", "Database"],
                ["STUDIO", "Studio Dev PCs"],
              ] as const
            ).map(([val, label]) => (
              <Button
                key={val}
                size="xs"
                variant={roleFilter === val ? "default" : "outline"}
                onClick={() => setRoleFilter(val)}
              >
                {label}
              </Button>
            ))}
          </div>

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {visibleServers.map((srv) => (
              <Card
                key={srv.id}
                onClick={() => setSelectedServerId(srv.id)}
                className="cursor-pointer transition hover:border-primary/50"
              >
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <CardTitle className="truncate text-sm font-semibold">
                        {srv.displayName}
                      </CardTitle>
                      <CardDescription className="font-mono text-xs">
                        {srv.ipAddress} • {srv.hostname}
                      </CardDescription>
                    </div>
                    <CapacityLevelBadge level={srv.capacity.level} />
                  </div>
                </CardHeader>

                <CardContent className="space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                    <span className="rounded bg-muted px-1.5 py-0.5 font-medium text-foreground">
                      {ENV_LABELS[srv.environment]}
                    </span>
                    {srv.uipathVersion && <span>UiPath {srv.uipathVersion}</span>}
                    {srv.infraPicName && <span>• PIC: {srv.infraPicName}</span>}
                  </div>

                  <div className="grid grid-cols-3 gap-1.5 rounded-lg border bg-muted/20 p-2 text-[11px]">
                    <div className="flex items-center gap-1">
                      <CpuIcon className="size-3 text-muted-foreground" />
                      <span>{srv.cpuCores ?? "—"} Core</span>
                    </div>
                    <div>
                      <span className="text-muted-foreground">RAM:</span>{" "}
                      <strong>{srv.ramGb ? `${srv.ramGb}G` : "—"}</strong>
                    </div>
                    <div className="flex items-center gap-1">
                      <HardDriveIcon className="size-3 text-muted-foreground" />
                      <span>{srv.storageGb ? `${srv.storageGb}G` : "—"}</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-muted-foreground">
                      Active Jobs:{" "}
                      <strong className="text-foreground">
                        {srv.capacity.activeJobCount} / {srv.capacity.maxAllowedJobs}
                      </strong>{" "}
                      ({srv.capacity.timeUtilizationPct}% window)
                    </span>
                    <select
                      aria-label={`Node status for ${srv.hostname}`}
                      value={srv.status}
                      disabled={isPending}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => {
                        e.stopPropagation();
                        const next = e.target.value as NodeStatus;
                        startTransition(async () => {
                          await updateServerStatusAction(srv.id, next);
                          toast.success(`Server ${srv.hostname} set to ${next}`);
                        });
                      }}
                      className="h-6 rounded border bg-background px-1 text-[11px]"
                    >
                      <option value="ACTIVE">ACTIVE</option>
                      <option value="NON_ACTIVE">NON_ACTIVE</option>
                      <option value="MAINTENANCE">MAINTENANCE</option>
                      <option value="RETIRED">RETIRED</option>
                    </select>
                  </div>

                  {srv.licenses.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {srv.licenses.map((l) => (
                        <LicenseHealthBadge key={l.id} status={l.healthStatus} />
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        </TabsContent>

        {/* Licenses Tab — inline editable expiry dates (Decision #1) */}
        <TabsContent value="licenses" className="pt-3">
          <div className="overflow-hidden rounded-xl border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-xs">License Code</TableHead>
                  <TableHead className="text-xs">Vendor &amp; Type</TableHead>
                  <TableHead className="text-xs">Bound Host / IP</TableHead>
                  <TableHead className="text-xs">Account</TableHead>
                  <TableHead className="text-xs">
                    Expiry Date (Editable)
                  </TableHead>
                  <TableHead className="text-xs">Compliance Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {licenses.map((lic) => (
                  <TableRow key={lic.id}>
                    <TableCell className="py-2 font-mono text-xs font-medium">
                      {lic.licenseCode}
                    </TableCell>
                    <TableCell className="py-2 text-xs">
                      <span className="font-medium">{lic.vendor}</span> •{" "}
                      <span className="text-muted-foreground">
                        {lic.licenseType}
                      </span>
                    </TableCell>
                    <TableCell className="py-2 font-mono text-xs">
                      {lic.hostname} ({lic.ipAddress})
                    </TableCell>
                    <TableCell className="py-2 text-xs text-muted-foreground">
                      {lic.account ?? "—"}
                    </TableCell>
                    <TableCell className="py-2">
                      <input
                        type="date"
                        defaultValue={lic.expiryDate ?? ""}
                        key={`lic-${lic.id}-${lic.expiryDate}`}
                        disabled={isPending}
                        aria-label={`Expiry date for ${lic.licenseCode}`}
                        onBlur={(e) => {
                          const next = e.target.value || null;
                          if (next !== lic.expiryDate) {
                            startTransition(async () => {
                              const res = await updateLicenseExpiryAction({
                                id: lic.id,
                                expiryDate: next,
                              });
                              if (!res.ok) {
                                toast.error(res.error ?? "Update failed");
                              } else {
                                toast.success(
                                  `License ${lic.licenseCode} expiry updated`,
                                );
                              }
                            });
                          }
                        }}
                        className="h-7 rounded border bg-background px-2 text-xs"
                      />
                    </TableCell>
                    <TableCell className="py-2">
                      <div className="flex items-center gap-2">
                        <LicenseHealthBadge status={lic.healthStatus} />
                        {lic.daysRemaining !== null && (
                          <span className="text-[11px] tabular-nums text-muted-foreground">
                            ({lic.daysRemaining}d)
                          </span>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </TabsContent>

        {/* SFTP Reference Tab (Decision #2: Host, Port, Type, Description only) */}
        <TabsContent value="sftp" className="pt-3">
          <div className="overflow-hidden rounded-xl border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-xs">Host / IP</TableHead>
                  <TableHead className="text-xs">Port</TableHead>
                  <TableHead className="text-xs">Protocol Type</TableHead>
                  <TableHead className="text-xs">Description</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sftpEndpoints.map((ep) => (
                  <TableRow key={ep.id}>
                    <TableCell className="py-2 font-mono text-xs font-semibold">
                      {ep.host}
                    </TableCell>
                    <TableCell className="py-2 font-mono text-xs">
                      {ep.port ?? "—"}
                    </TableCell>
                    <TableCell className="py-2 text-xs">
                      <span className="rounded bg-muted px-1.5 py-0.5 font-mono">
                        {ep.type ?? "SFTP"}
                      </span>
                    </TableCell>
                    <TableCell className="py-2 text-xs text-muted-foreground">
                      {ep.description ?? "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </TabsContent>
      </Tabs>

      {/* Server Contextual Drawer (rpa-web-ui-ux §3.2) */}
      <Sheet
        open={!!selectedServer}
        onOpenChange={(open) => {
          if (!open) setSelectedServerId(null);
        }}
      >
        <SheetContent
          side="right"
          className="w-full overflow-y-auto sm:max-w-xl"
        >
          {selectedServer && (
            <div className="space-y-4 p-4">
              <SheetHeader className="p-0 pr-8">
                <div className="flex items-center gap-2">
                  <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">
                    {selectedServer.ipAddress}
                  </span>
                  <CapacityLevelBadge level={selectedServer.capacity.level} />
                </div>
                <SheetTitle className="text-base font-semibold">
                  {selectedServer.displayName} ({selectedServer.hostname})
                </SheetTitle>
                <SheetDescription className="text-xs">
                  {selectedServer.osVersion ?? "OS unspecified"} •{" "}
                  {selectedServer.site ?? ENV_LABELS[selectedServer.environment]}
                </SheetDescription>
              </SheetHeader>

              {selectedServer.robots.length > 0 && (
                <DayMatrix
                  compact
                  mode="WHAT_IF"
                  robots={selectedServer.robots.map((r) => ({
                    id: r.id,
                    robotName: r.robotName,
                    serverId: selectedServer.id,
                    serverIp: selectedServer.ipAddress,
                    serverHostname: selectedServer.hostname,
                    serverDisplayName: selectedServer.displayName,
                    operationalStatus: r.operationalStatus,
                    durationMinutes: r.durationMinutes,
                    runSlots: r.runSlots,
                    scheduleText: r.scheduleText,
                  }))}
                />
              )}

              <div className="space-y-2">
                <h3 className="text-xs font-semibold">
                  Assigned Robot Jobs ({selectedServer.robots.length})
                </h3>
                {selectedServer.robots.length === 0 ? (
                  <p className="rounded-lg border p-3 text-xs text-muted-foreground">
                    No robot schedulers assigned to this machine.
                  </p>
                ) : (
                  selectedServer.robots.map((r) => (
                    <div
                      key={r.id}
                      className="space-y-1 rounded-lg border p-2.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium">{r.robotName}</span>
                        <BotStatusBadge status={r.operationalStatus} />
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        {r.projectCode} • {r.durationMinutes}m •{" "}
                        {r.scheduleText ?? "Scheduled"}
                      </div>
                      {r.runSlots.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {r.runSlots.map((m) => (
                            <span
                              key={m}
                              className="rounded bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-emerald-700 dark:text-emerald-300"
                            >
                              {formatMinuteWib(m)} WIB
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
