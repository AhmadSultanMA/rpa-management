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
  AlertTriangleIcon,
  CpuIcon,
  HardDriveIcon,
  KeyRoundIcon,
  NetworkIcon,
  PencilIcon,
  PlusIcon,
  ServerIcon,
  Trash2Icon,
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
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
import { Textarea } from "@/components/ui/textarea";
import { formatMinuteWib } from "@/lib/format";
import { ENV_LABELS } from "@/lib/tokens";
import {
  createLicenseAction,
  createServerAction,
  createSftpEndpointAction,
  deleteLicenseAction,
  deleteServerAction,
  deleteSftpEndpointAction,
  updateLicenseAction,
  updateLicenseExpiryAction,
  updateServerAction,
  updateServerStatusAction,
  updateSftpEndpointAction,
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
  diskRaw: string | null;
  status: NodeStatus;
  infraPicId: string | null;
  infraPicName: string | null;
  notes: string | null;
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
  serverId: string | null;
  hostname: string;
  ipAddress: string;
  startDate: string | null;
  expiryDate: string | null;
  healthStatus: LicenseHealthStatus;
  daysRemaining: number | null;
  notes: string | null;
  attachedRobots: Array<{ id: string; robotName: string }>;
}

export interface SftpEndpointDto {
  id: string;
  host: string;
  port: number | null;
  type: string | null;
  description: string | null;
}

export interface InfraPicOptionDto {
  id: string;
  fullName: string;
  team: string;
  role: string;
}

const SERVER_ROLES: ServerRole[] = [
  "ROBOT_UNATTENDED",
  "ROBOT_ATTENDED",
  "ORCHESTRATOR",
  "DATABASE",
  "STUDIO",
];

const ENVIRONMENTS: Environment[] = [
  "PRODUCTION",
  "SIT_UAT",
  "DEVELOPMENT",
  "PC_LOCAL",
];

const NODE_STATUSES: NodeStatus[] = [
  "ACTIVE",
  "NON_ACTIVE",
  "MAINTENANCE",
  "RETIRED",
];

const LICENSE_TYPES: LicenseType[] = [
  "UNATTENDED",
  "ATTENDED",
  "STUDIO",
  "ORCHESTRATOR",
  "M365",
  "CONCURRENT",
];

function formatSupportApps(apps: Record<string, unknown> | null): string {
  if (!apps) return "";
  if (Array.isArray((apps as { apps?: unknown }).apps)) {
    return ((apps as { apps: string[] }).apps ?? []).join(", ");
  }
  return Object.entries(apps)
    .filter(([, v]) => Boolean(v))
    .map(([k, v]) => (v === true ? k : `${k}: ${String(v)}`))
    .join(", ");
}

export function InfraWorkspace({
  servers,
  licenses,
  sftpEndpoints,
  pics,
}: {
  servers: ServerCardDto[];
  licenses: LicenseRowDto[];
  sftpEndpoints: SftpEndpointDto[];
  pics: InfraPicOptionDto[];
}) {
  const [roleFilter, setRoleFilter] = useState<string>("ALL");
  const [selectedServerId, setSelectedServerId] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  // ── Server Modal & Delete State ──
  const [serverDialogOpen, setServerDialogOpen] = useState(false);
  const [editingServer, setEditingServer] = useState<ServerCardDto | null>(null);
  const [srvIp, setSrvIp] = useState("");
  const [srvHost, setSrvHost] = useState("");
  const [srvDisplay, setSrvDisplay] = useState("");
  const [srvRole, setSrvRole] = useState<ServerRole>("ROBOT_UNATTENDED");
  const [srvEnv, setSrvEnv] = useState<Environment>("PRODUCTION");
  const [srvSite, setSrvSite] = useState("");
  const [srvOs, setSrvOs] = useState("");
  const [srvUipath, setSrvUipath] = useState("");
  const [srvCpu, setSrvCpu] = useState("");
  const [srvRam, setSrvRam] = useState("");
  const [srvStorage, setSrvStorage] = useState("");
  const [srvDiskRaw, setSrvDiskRaw] = useState("");
  const [srvSupportApps, setSrvSupportApps] = useState("");
  const [srvStatus, setSrvStatus] = useState<NodeStatus>("ACTIVE");
  const [srvPicId, setSrvPicId] = useState("");
  const [srvNotes, setSrvNotes] = useState("");
  const [deleteServerTarget, setDeleteServerTarget] =
    useState<ServerCardDto | null>(null);

  // ── License Modal & Delete State ──
  const [licDialogOpen, setLicDialogOpen] = useState(false);
  const [editingLicense, setEditingLicense] = useState<LicenseRowDto | null>(null);
  const [licCode, setLicCode] = useState("");
  const [licVendor, setLicVendor] = useState("UiPath");
  const [licType, setLicType] = useState<LicenseType>("UNATTENDED");
  const [licAccount, setLicAccount] = useState("");
  const [licServerId, setLicServerId] = useState("");
  const [licStart, setLicStart] = useState("");
  const [licExpiry, setLicExpiry] = useState("");
  const [licNotes, setLicNotes] = useState("");
  const [deleteLicenseTarget, setDeleteLicenseTarget] =
    useState<LicenseRowDto | null>(null);

  // ── SFTP Modal & Delete State (Strictly Host/Port/Type/Description Only) ──
  const [sftpDialogOpen, setSftpDialogOpen] = useState(false);
  const [editingSftp, setEditingSftp] = useState<SftpEndpointDto | null>(null);
  const [sftpHost, setSftpHost] = useState("");
  const [sftpPort, setSftpPort] = useState("22");
  const [sftpType, setSftpType] = useState("SFTP");
  const [sftpDesc, setSftpDesc] = useState("");
  const [deleteSftpTarget, setDeleteSftpTarget] =
    useState<SftpEndpointDto | null>(null);

  const visibleServers = servers.filter(
    (s) => roleFilter === "ALL" || s.role === roleFilter,
  );
  const selectedServer =
    servers.find((s) => s.id === selectedServerId) ?? null;

  const openCreateServer = () => {
    setEditingServer(null);
    setSrvIp("");
    setSrvHost("");
    setSrvDisplay("");
    setSrvRole("ROBOT_UNATTENDED");
    setSrvEnv("PRODUCTION");
    setSrvSite("DC Sentul");
    setSrvOs("Windows Server 2019");
    setSrvUipath("");
    setSrvCpu("4");
    setSrvRam("16");
    setSrvStorage("100");
    setSrvDiskRaw("");
    setSrvSupportApps("");
    setSrvStatus("ACTIVE");
    setSrvPicId("");
    setSrvNotes("");
    setServerDialogOpen(true);
  };

  const openEditServer = (srv: ServerCardDto) => {
    setEditingServer(srv);
    setSrvIp(srv.ipAddress);
    setSrvHost(srv.hostname);
    setSrvDisplay(srv.displayName);
    setSrvRole(srv.role);
    setSrvEnv(srv.environment);
    setSrvSite(srv.site ?? "");
    setSrvOs(srv.osVersion ?? "");
    setSrvUipath(srv.uipathVersion ?? "");
    setSrvCpu(srv.cpuCores !== null ? String(srv.cpuCores) : "");
    setSrvRam(srv.ramGb !== null ? String(srv.ramGb) : "");
    setSrvStorage(srv.storageGb !== null ? String(srv.storageGb) : "");
    setSrvDiskRaw(srv.diskRaw ?? "");
    setSrvSupportApps(formatSupportApps(srv.supportApps));
    setSrvStatus(srv.status);
    setSrvPicId(srv.infraPicId ?? "");
    setSrvNotes(srv.notes ?? "");
    setServerDialogOpen(true);
  };

  const handleSubmitServer = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const payload = {
        ipAddress: srvIp,
        hostname: srvHost,
        displayName: srvDisplay || srvHost,
        role: srvRole,
        environment: srvEnv,
        site: srvSite || null,
        osVersion: srvOs || null,
        uipathVersion: srvUipath || null,
        cpuCores: srvCpu ? Number(srvCpu) : null,
        ramGb: srvRam ? Number(srvRam) : null,
        storageGb: srvStorage ? Number(srvStorage) : null,
        diskRaw: srvDiskRaw || null,
        supportAppsRaw: srvSupportApps || null,
        status: srvStatus,
        infraPicId: srvPicId || null,
        notes: srvNotes || null,
      };

      if (editingServer) {
        const res = await updateServerAction({ id: editingServer.id, ...payload });
        if (!res.ok) {
          toast.error(res.error ?? "Failed to update server");
          return;
        }
        if (res.data?.capacityWarning) {
          toast.warning(res.data.capacityWarning);
        } else {
          toast.success(`Server "${srvHost}" updated`);
        }
      } else {
        const res = await createServerAction(payload);
        if (!res.ok) {
          toast.error(res.error ?? "Failed to create server");
          return;
        }
        toast.success(`Server "${srvHost}" registered`);
      }
      setServerDialogOpen(false);
    });
  };

  const handleConfirmDeleteServer = () => {
    if (!deleteServerTarget) return;
    startTransition(async () => {
      const res = await deleteServerAction({ id: deleteServerTarget.id });
      if (!res.ok) {
        toast.error(res.error ?? "Server deletion blocked");
        return;
      }
      toast.success(`Server "${deleteServerTarget.hostname}" deleted`);
      if (selectedServerId === deleteServerTarget.id) setSelectedServerId(null);
      setDeleteServerTarget(null);
    });
  };

  const openCreateLicense = () => {
    setEditingLicense(null);
    setLicCode("");
    setLicVendor("UiPath");
    setLicType("UNATTENDED");
    setLicAccount("");
    setLicServerId("");
    setLicStart("");
    setLicExpiry("");
    setLicNotes("");
    setLicDialogOpen(true);
  };

  const openEditLicense = (lic: LicenseRowDto) => {
    setEditingLicense(lic);
    setLicCode(lic.licenseCode);
    setLicVendor(lic.vendor);
    setLicType(lic.licenseType);
    setLicAccount(lic.account ?? "");
    setLicServerId(lic.serverId ?? "");
    setLicStart(lic.startDate ?? "");
    setLicExpiry(lic.expiryDate ?? "");
    setLicNotes(lic.notes ?? "");
    setLicDialogOpen(true);
  };

  const handleSubmitLicense = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const payload = {
        licenseCode: licCode,
        vendor: licVendor,
        licenseType: licType,
        account: licAccount || null,
        serverId: licServerId || null,
        startDate: licStart || null,
        expiryDate: licExpiry || null,
        notes: licNotes || null,
      };
      if (editingLicense) {
        const res = await updateLicenseAction({ id: editingLicense.id, ...payload });
        if (!res.ok) {
          toast.error(res.error ?? "Failed to update license");
          return;
        }
        if (res.data?.impactWarning) {
          toast.warning(res.data.impactWarning);
        } else {
          toast.success(
            `License "${licCode}" updated (${res.data?.healthStatus ?? "OK"})`,
          );
        }
      } else {
        const res = await createLicenseAction(payload);
        if (!res.ok) {
          toast.error(res.error ?? "Failed to create license");
          return;
        }
        toast.success(
          `License "${licCode}" created (${res.data?.healthStatus ?? "OK"})`,
        );
      }
      setLicDialogOpen(false);
    });
  };

  const handleConfirmDeleteLicense = (unassignFirst: boolean) => {
    if (!deleteLicenseTarget) return;
    startTransition(async () => {
      const res = await deleteLicenseAction({
        id: deleteLicenseTarget.id,
        unassignFirst,
      });
      if (!res.ok) {
        toast.error(res.error ?? "License deletion blocked");
        return;
      }
      toast.success(`License "${deleteLicenseTarget.licenseCode}" deleted`);
      setDeleteLicenseTarget(null);
    });
  };

  const openCreateSftp = () => {
    setEditingSftp(null);
    setSftpHost("");
    setSftpPort("22");
    setSftpType("SFTP");
    setSftpDesc("");
    setSftpDialogOpen(true);
  };

  const openEditSftp = (ep: SftpEndpointDto) => {
    setEditingSftp(ep);
    setSftpHost(ep.host);
    setSftpPort(ep.port !== null ? String(ep.port) : "22");
    setSftpType(ep.type ?? "SFTP");
    setSftpDesc(ep.description ?? "");
    setSftpDialogOpen(true);
  };

  const handleSubmitSftp = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const payload = {
        host: sftpHost,
        port: sftpPort ? Number(sftpPort) : 22,
        type: sftpType || "SFTP",
        description: sftpDesc || null,
      };
      if (editingSftp) {
        const res = await updateSftpEndpointAction({
          id: editingSftp.id,
          ...payload,
        });
        if (!res.ok) {
          toast.error(res.error ?? "Failed to update SFTP endpoint");
          return;
        }
        toast.success(`Endpoint "${sftpHost}" updated`);
      } else {
        const res = await createSftpEndpointAction(payload);
        if (!res.ok) {
          toast.error(res.error ?? "Failed to add SFTP endpoint");
          return;
        }
        toast.success(`Endpoint "${sftpHost}" added`);
      }
      setSftpDialogOpen(false);
    });
  };

  const handleConfirmDeleteSftp = () => {
    if (!deleteSftpTarget) return;
    startTransition(async () => {
      const res = await deleteSftpEndpointAction({ id: deleteSftpTarget.id });
      if (!res.ok) {
        toast.error(res.error ?? "Could not delete endpoint");
        return;
      }
      toast.success(`Endpoint "${deleteSftpTarget.host}" deleted`);
      setDeleteSftpTarget(null);
    });
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">
          Infrastructure, Licenses &amp; Endpoints (IP RPA &amp; SFTP)
        </h1>
        <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
          <span className="font-mono font-medium tabular-nums">
            {servers.length}
          </span>{" "}
          server/VM nodes •{" "}
          <span className="font-mono font-medium tabular-nums">
            {licenses.length}
          </span>{" "}
          licenses •{" "}
          <span className="font-mono font-medium tabular-nums">
            {sftpEndpoints.length}
          </span>{" "}
          SFTP endpoints (credential-free)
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
            <NetworkIcon className="size-3.5" /> SFTP Reference (
            {sftpEndpoints.length})
          </TabsTrigger>
        </TabsList>

        {/* 1. SERVER NODES TAB */}
        <TabsContent value="servers" className="space-y-3 pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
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

            <Button size="sm" onClick={openCreateServer}>
              <PlusIcon className="size-4" />
              Add Server Node
            </Button>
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
                      <CardDescription className="font-mono text-xs tabular-nums">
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

                  <div className="grid grid-cols-3 gap-1.5 rounded-lg border bg-muted/20 p-2 font-mono text-[11px] tabular-nums">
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
                      <strong className="font-mono tabular-nums text-foreground">
                        {srv.capacity.activeJobCount} /{" "}
                        {srv.capacity.maxAllowedJobs}
                      </strong>{" "}
                      ({srv.capacity.timeUtilizationPct}% window)
                    </span>
                    <div
                      className="flex items-center gap-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <select
                        aria-label={`Node status for ${srv.hostname}`}
                        value={srv.status}
                        disabled={isPending}
                        onChange={(e) => {
                          const next = e.target.value as NodeStatus;
                          startTransition(async () => {
                            await updateServerStatusAction(srv.id, next);
                            toast.success(`Server ${srv.hostname} set to ${next}`);
                          });
                        }}
                        className="h-6 rounded border bg-background px-1 text-[11px]"
                      >
                        {NODE_STATUSES.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                      <Button
                        size="icon-xs"
                        variant="ghost"
                        onClick={() => openEditServer(srv)}
                        aria-label={`Edit ${srv.hostname}`}
                      >
                        <PencilIcon className="size-3 text-muted-foreground hover:text-foreground" />
                      </Button>
                      <Button
                        size="icon-xs"
                        variant="ghost"
                        onClick={() => setDeleteServerTarget(srv)}
                        aria-label={`Delete ${srv.hostname}`}
                      >
                        <Trash2Icon className="size-3 text-muted-foreground hover:text-rose-600" />
                      </Button>
                    </div>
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

        {/* 2. LICENSES TAB */}
        <TabsContent value="licenses" className="space-y-3 pt-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">
              Inline expiry edits &amp; full license management automatically trigger Capacity Guard compliance evaluation.
            </p>
            <Button size="sm" onClick={openCreateLicense}>
              <PlusIcon className="size-4" />
              Add License
            </Button>
          </div>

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
                  <TableHead className="text-right text-xs">Actions</TableHead>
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
                    <TableCell className="py-2 font-mono text-xs tabular-nums">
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
                        className="h-7 rounded border bg-background px-2 font-mono text-xs tabular-nums"
                      />
                    </TableCell>
                    <TableCell className="py-2">
                      <div className="flex items-center gap-2">
                        <LicenseHealthBadge status={lic.healthStatus} />
                        {lic.daysRemaining !== null && (
                          <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                            ({lic.daysRemaining}d)
                          </span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="py-2 text-right">
                      <div className="inline-flex items-center gap-1">
                        <Button
                          size="xs"
                          variant="outline"
                          disabled={isPending}
                          onClick={() => openEditLicense(lic)}
                        >
                          <PencilIcon className="size-3" />
                          Edit
                        </Button>
                        <Button
                          size="icon-xs"
                          variant="ghost"
                          disabled={isPending}
                          onClick={() => setDeleteLicenseTarget(lic)}
                          aria-label={`Delete license ${lic.licenseCode}`}
                        >
                          <Trash2Icon className="size-3.5 text-muted-foreground hover:text-rose-600" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </TabsContent>

        {/* 3. SFTP REFERENCE TAB (Host, Port, Type, Description ONLY — No Credentials!) */}
        <TabsContent value="sftp" className="space-y-3 pt-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">
              Operational SFTP/FTP endpoint registry. Usernames &amp; passwords are strictly excluded by governance policy.
            </p>
            <Button size="sm" onClick={openCreateSftp}>
              <PlusIcon className="size-4" />
              Add SFTP Endpoint
            </Button>
          </div>

          <div className="overflow-hidden rounded-xl border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-xs">Host / IP</TableHead>
                  <TableHead className="text-xs">Port</TableHead>
                  <TableHead className="text-xs">Protocol Type</TableHead>
                  <TableHead className="text-xs">Description</TableHead>
                  <TableHead className="text-right text-xs">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sftpEndpoints.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={5}
                      className="py-8 text-center text-xs text-muted-foreground"
                    >
                      No SFTP endpoints registered yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  sftpEndpoints.map((ep) => (
                    <TableRow key={ep.id}>
                      <TableCell className="py-2 font-mono text-xs font-semibold tabular-nums">
                        {ep.host}
                      </TableCell>
                      <TableCell className="py-2 font-mono text-xs tabular-nums">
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
                      <TableCell className="py-2 text-right">
                        <div className="inline-flex items-center gap-1">
                          <Button
                            size="xs"
                            variant="outline"
                            disabled={isPending}
                            onClick={() => openEditSftp(ep)}
                          >
                            <PencilIcon className="size-3" />
                            Edit
                          </Button>
                          <Button
                            size="icon-xs"
                            variant="ghost"
                            disabled={isPending}
                            onClick={() => setDeleteSftpTarget(ep)}
                            aria-label={`Delete endpoint ${ep.host}`}
                          >
                            <Trash2Icon className="size-3.5 text-muted-foreground hover:text-rose-600" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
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
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs tabular-nums">
                    {selectedServer.ipAddress}
                  </span>
                  <CapacityLevelBadge level={selectedServer.capacity.level} />
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => openEditServer(selectedServer)}
                  >
                    <PencilIcon className="size-3" /> Edit Specs
                  </Button>
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => setDeleteServerTarget(selectedServer)}
                  >
                    <Trash2Icon className="size-3 text-rose-500" /> Delete
                  </Button>
                </div>
                <SheetTitle className="text-base font-semibold">
                  {selectedServer.displayName} ({selectedServer.hostname})
                </SheetTitle>
                <SheetDescription className="text-xs">
                  {selectedServer.osVersion ?? "OS unspecified"} •{" "}
                  {selectedServer.site ?? ENV_LABELS[selectedServer.environment]}
                  {selectedServer.infraPicName
                    ? ` • PIC: ${selectedServer.infraPicName}`
                    : ""}
                </SheetDescription>
              </SheetHeader>

              {selectedServer.notes && (
                <div className="rounded-lg border bg-muted/20 p-2.5 text-xs text-muted-foreground">
                  {selectedServer.notes}
                </div>
              )}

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
                              className="rounded bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] font-medium tabular-nums text-emerald-700 dark:text-emerald-300"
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

      {/* Server Create / Edit Modal */}
      <Dialog open={serverDialogOpen} onOpenChange={setServerDialogOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <form onSubmit={handleSubmitServer} className="space-y-3">
            <DialogHeader>
              <DialogTitle>
                {editingServer
                  ? `Edit Server Node — ${editingServer.hostname}`
                  : "Register New Server / VM Node"}
              </DialogTitle>
              <DialogDescription className="text-xs">
                Capacity Guard validates RAM tiers and prevents moving LIVE bots off Production servers.
              </DialogDescription>
            </DialogHeader>

            <div className="grid grid-cols-3 gap-2 text-xs">
              <div>
                <label className="mb-1 block font-medium">IP Address *</label>
                <Input
                  required
                  value={srvIp}
                  onChange={(e) => setSrvIp(e.target.value)}
                  placeholder="10.0.1.250"
                  className="h-8 font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium">Hostname *</label>
                <Input
                  required
                  value={srvHost}
                  onChange={(e) => setSrvHost(e.target.value)}
                  placeholder="RPA-PROD-BOT9"
                  className="h-8 font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium">Display Name *</label>
                <Input
                  required
                  value={srvDisplay}
                  onChange={(e) => setSrvDisplay(e.target.value)}
                  placeholder="Prod Unattended #9"
                  className="h-8 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 text-xs">
              <div>
                <label className="mb-1 block font-medium">Server Role</label>
                <select
                  value={srvRole}
                  onChange={(e) => setSrvRole(e.target.value as ServerRole)}
                  className="h-8 w-full rounded-lg border bg-background px-2 text-xs"
                >
                  {SERVER_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block font-medium">Environment</label>
                <select
                  value={srvEnv}
                  onChange={(e) => setSrvEnv(e.target.value as Environment)}
                  className="h-8 w-full rounded-lg border bg-background px-2 text-xs"
                >
                  {ENVIRONMENTS.map((ev) => (
                    <option key={ev} value={ev}>
                      {ENV_LABELS[ev]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block font-medium">Status</label>
                <select
                  value={srvStatus}
                  onChange={(e) => setSrvStatus(e.target.value as NodeStatus)}
                  className="h-8 w-full rounded-lg border bg-background px-2 text-xs"
                >
                  {NODE_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 text-xs">
              <div>
                <label className="mb-1 block font-medium">CPU Cores</label>
                <Input
                  type="number"
                  min={1}
                  max={512}
                  value={srvCpu}
                  onChange={(e) => setSrvCpu(e.target.value)}
                  className="h-8 font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium">RAM (GB)</label>
                <Input
                  type="number"
                  min={1}
                  max={4096}
                  value={srvRam}
                  onChange={(e) => setSrvRam(e.target.value)}
                  className="h-8 font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium">Storage (GB)</label>
                <Input
                  type="number"
                  step="0.1"
                  min={1}
                  value={srvStorage}
                  onChange={(e) => setSrvStorage(e.target.value)}
                  className="h-8 font-mono text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 text-xs">
              <div>
                <label className="mb-1 block font-medium">Site / DC</label>
                <Input
                  value={srvSite}
                  onChange={(e) => setSrvSite(e.target.value)}
                  placeholder="DC Sentul / DRC"
                  className="h-8 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium">OS Version</label>
                <Input
                  value={srvOs}
                  onChange={(e) => setSrvOs(e.target.value)}
                  placeholder="Windows Server 2019"
                  className="h-8 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium">UiPath Version</label>
                <Input
                  value={srvUipath}
                  onChange={(e) => setSrvUipath(e.target.value)}
                  placeholder="2023.10.4"
                  className="h-8 font-mono text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <label className="mb-1 block font-medium">Infra / Assigned PIC</label>
                <select
                  value={srvPicId}
                  onChange={(e) => setSrvPicId(e.target.value)}
                  className="h-8 w-full rounded-lg border bg-background px-2 text-xs"
                >
                  <option value="">Unassigned</option>
                  {pics.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.fullName} ({p.team})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block font-medium">Disk Partition Detail</label>
                <Input
                  value={srvDiskRaw}
                  onChange={(e) => setSrvDiskRaw(e.target.value)}
                  placeholder="C:80 GB, D:50 GB"
                  className="h-8 text-xs"
                />
              </div>
            </div>

            <div className="space-y-1 text-xs">
              <label className="font-medium">Installed Support Apps</label>
              <Input
                value={srvSupportApps}
                onChange={(e) => setSrvSupportApps(e.target.value)}
                placeholder="Chrome, Excel, SAP GUI, WinSCP..."
                className="h-8 text-xs"
              />
            </div>

            <div className="space-y-1 text-xs">
              <label className="font-medium">Notes</label>
              <Textarea
                rows={2}
                value={srvNotes}
                onChange={(e) => setSrvNotes(e.target.value)}
                className="text-xs"
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setServerDialogOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={isPending}>
                {editingServer ? "Save Server Changes" : "Register Server"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Server Conditional Delete Dialog */}
      <Dialog
        open={!!deleteServerTarget}
        onOpenChange={(open) => {
          if (!open) setDeleteServerTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          {deleteServerTarget && (
            <div className="space-y-3">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
                  <AlertTriangleIcon className="size-4 text-rose-500" />
                  Delete Server — {deleteServerTarget.hostname}
                </DialogTitle>
                <DialogDescription className="text-xs">
                  Servers with attached robot schedulers or licenses cannot be permanently deleted.
                </DialogDescription>
              </DialogHeader>

              {deleteServerTarget.robots.length > 0 ||
              deleteServerTarget.licenses.length > 0 ? (
                <div className="space-y-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs">
                  <div className="font-semibold text-rose-700 dark:text-rose-300">
                    Deletion Blocked:
                  </div>
                  <ul className="list-inside list-disc font-mono text-[11px] tabular-nums">
                    <li>
                      Attached Robot Jobs: {deleteServerTarget.robots.length}
                    </li>
                    <li>
                      Bound Licenses: {deleteServerTarget.licenses.length}
                    </li>
                  </ul>
                  <p className="text-[11px] text-muted-foreground">
                    Move or detach the robot jobs &amp; licenses first, or mark this server as <strong>RETIRED</strong>.
                  </p>
                </div>
              ) : (
                <p className="rounded-lg border bg-muted/30 p-3 text-xs">
                  Server <strong>{deleteServerTarget.hostname}</strong> (
                  <code>{deleteServerTarget.ipAddress}</code>) has 0 attached robots and 0 licenses. Confirm permanent removal?
                </p>
              )}

              <DialogFooter className="gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setDeleteServerTarget(null)}
                >
                  Cancel
                </Button>
                {(deleteServerTarget.robots.length > 0 ||
                  deleteServerTarget.licenses.length > 0) &&
                  deleteServerTarget.status !== "RETIRED" && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={isPending}
                      onClick={() => {
                        const id = deleteServerTarget.id;
                        const host = deleteServerTarget.hostname;
                        startTransition(async () => {
                          await updateServerStatusAction(id, "RETIRED");
                          toast.success(`Server ${host} set to RETIRED`);
                          setDeleteServerTarget(null);
                        });
                      }}
                    >
                      Set to RETIRED Instead
                    </Button>
                  )}
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={
                    isPending ||
                    deleteServerTarget.robots.length > 0 ||
                    deleteServerTarget.licenses.length > 0
                  }
                  onClick={handleConfirmDeleteServer}
                >
                  Delete Server
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* License Create / Edit Modal */}
      <Dialog open={licDialogOpen} onOpenChange={setLicDialogOpen}>
        <DialogContent className="sm:max-w-lg">
          <form onSubmit={handleSubmitLicense} className="space-y-3">
            <DialogHeader>
              <DialogTitle>
                {editingLicense
                  ? `Edit License — ${editingLicense.licenseCode}`
                  : "Register New Software License"}
              </DialogTitle>
              <DialogDescription className="text-xs">
                Leave Expiry Date blank when unknown (tracked as Unknown compliance status).
              </DialogDescription>
            </DialogHeader>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <label className="mb-1 block font-medium">License Code *</label>
                <Input
                  required
                  value={licCode}
                  onChange={(e) => setLicCode(e.target.value)}
                  placeholder="LIC-UIPATH-UNATT-40"
                  className="h-8 font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium">Vendor *</label>
                <Input
                  required
                  value={licVendor}
                  onChange={(e) => setLicVendor(e.target.value)}
                  placeholder="UiPath / Microsoft 365"
                  className="h-8 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <label className="mb-1 block font-medium">License Type</label>
                <select
                  value={licType}
                  onChange={(e) => setLicType(e.target.value as LicenseType)}
                  className="h-8 w-full rounded-lg border bg-background px-2 text-xs"
                >
                  {LICENSE_TYPES.map((lt) => (
                    <option key={lt} value={lt}>
                      {lt}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block font-medium">Bound Server Node</label>
                <select
                  value={licServerId}
                  onChange={(e) => setLicServerId(e.target.value)}
                  className="h-8 w-full rounded-lg border bg-background px-2 text-xs"
                >
                  <option value="">Unassigned / Pool</option>
                  {servers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.hostname} ({s.ipAddress})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 text-xs">
              <div>
                <label className="mb-1 block font-medium">Account / Email</label>
                <Input
                  value={licAccount}
                  onChange={(e) => setLicAccount(e.target.value)}
                  placeholder="rpa.bot@bankbsi.co.id"
                  className="h-8 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium">Start Date</label>
                <Input
                  type="date"
                  value={licStart}
                  onChange={(e) => setLicStart(e.target.value)}
                  className="h-8 font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium">Expiry Date</label>
                <Input
                  type="date"
                  value={licExpiry}
                  onChange={(e) => setLicExpiry(e.target.value)}
                  className="h-8 font-mono text-xs"
                />
              </div>
            </div>

            <div className="space-y-1 text-xs">
              <label className="font-medium">Notes</label>
              <Textarea
                rows={2}
                value={licNotes}
                onChange={(e) => setLicNotes(e.target.value)}
                className="text-xs"
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setLicDialogOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={isPending}>
                {editingLicense ? "Save License" : "Create License"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* License Conditional Delete Dialog */}
      <Dialog
        open={!!deleteLicenseTarget}
        onOpenChange={(open) => {
          if (!open) setDeleteLicenseTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          {deleteLicenseTarget && (
            <div className="space-y-3">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
                  <AlertTriangleIcon className="size-4 text-rose-500" />
                  Delete License — {deleteLicenseTarget.licenseCode}
                </DialogTitle>
                <DialogDescription className="text-xs">
                  Verify bound robot assignments before removing this license record.
                </DialogDescription>
              </DialogHeader>

              {deleteLicenseTarget.attachedRobots.length > 0 ? (
                <div className="space-y-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs">
                  <div className="font-semibold text-amber-700 dark:text-amber-300">
                    Bound to {deleteLicenseTarget.attachedRobots.length} Robot Job(s):
                  </div>
                  <ul className="list-inside list-disc text-[11px]">
                    {deleteLicenseTarget.attachedRobots.map((r) => (
                      <li key={r.id}>{r.robotName}</li>
                    ))}
                  </ul>
                  <p className="text-[11px] text-muted-foreground">
                    Direct deletion is blocked while robots are bound. You can unassign these robots and delete the license in one audited step.
                  </p>
                </div>
              ) : (
                <p className="rounded-lg border bg-muted/30 p-3 text-xs">
                  License <code>{deleteLicenseTarget.licenseCode}</code> is not bound to any robot jobs. Confirm permanent removal?
                </p>
              )}

              <DialogFooter className="gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setDeleteLicenseTarget(null)}
                >
                  Cancel
                </Button>
                {deleteLicenseTarget.attachedRobots.length > 0 ? (
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    disabled={isPending}
                    onClick={() => handleConfirmDeleteLicense(true)}
                  >
                    Unassign {deleteLicenseTarget.attachedRobots.length} Robot(s) &amp; Delete
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    disabled={isPending}
                    onClick={() => handleConfirmDeleteLicense(false)}
                  >
                    Delete License
                  </Button>
                )}
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* SFTP Endpoint Create / Edit Modal (Strictly Credential-Free) */}
      <Dialog open={sftpDialogOpen} onOpenChange={setSftpDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={handleSubmitSftp} className="space-y-3">
            <DialogHeader>
              <DialogTitle>
                {editingSftp
                  ? `Edit SFTP Endpoint — ${editingSftp.host}`
                  : "Add SFTP / FTP Endpoint"}
              </DialogTitle>
              <DialogDescription className="text-xs">
                Stores host, port, protocol type, and functional description only (no credentials).
              </DialogDescription>
            </DialogHeader>

            <div className="grid grid-cols-3 gap-2 text-xs">
              <div className="col-span-2">
                <label className="mb-1 block font-medium">Host / IP *</label>
                <Input
                  required
                  value={sftpHost}
                  onChange={(e) => setSftpHost(e.target.value)}
                  placeholder="10.0.50.12 or sftp.partner.co.id"
                  className="h-8 font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium">Port</label>
                <Input
                  type="number"
                  min={1}
                  max={65535}
                  value={sftpPort}
                  onChange={(e) => setSftpPort(e.target.value)}
                  className="h-8 font-mono text-xs"
                />
              </div>
            </div>

            <div className="space-y-1 text-xs">
              <label className="font-medium">Protocol Type</label>
              <select
                value={sftpType}
                onChange={(e) => setSftpType(e.target.value)}
                className="h-8 w-full rounded-lg border bg-background px-2 text-xs"
              >
                <option value="SFTP">SFTP</option>
                <option value="FTPS">FTPS</option>
                <option value="FTP">FTP</option>
              </select>
            </div>

            <div className="space-y-1 text-xs">
              <label className="font-medium">Description / Usage</label>
              <Textarea
                rows={2}
                value={sftpDesc}
                onChange={(e) => setSftpDesc(e.target.value)}
                placeholder="Settlement files for QRIS / BI-FAST..."
                className="text-xs"
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setSftpDialogOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={isPending}>
                {editingSftp ? "Save Endpoint" : "Add Endpoint"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* SFTP Delete Confirmation Dialog */}
      <Dialog
        open={!!deleteSftpTarget}
        onOpenChange={(open) => {
          if (!open) setDeleteSftpTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-sm">
          {deleteSftpTarget && (
            <div className="space-y-3">
              <DialogHeader>
                <DialogTitle className="text-sm font-semibold">
                  Delete Endpoint — {deleteSftpTarget.host}
                </DialogTitle>
                <DialogDescription className="text-xs">
                  Remove <code>{deleteSftpTarget.host}:{deleteSftpTarget.port ?? 22}</code> from the SFTP reference registry?
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setDeleteSftpTarget(null)}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={isPending}
                  onClick={handleConfirmDeleteSftp}
                >
                  Delete Endpoint
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
