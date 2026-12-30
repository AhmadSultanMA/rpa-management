"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useSearchParams } from "next/navigation";
import {
  BotStatus,
  Environment,
  LicenseType,
  LifecycleStatus,
  NodeStatus,
  Priority,
  ScheduleFreq,
  ServerRole,
} from "@prisma/client";
import {
  AlertTriangleIcon,
  ChevronRightIcon,
  ChevronsDownUpIcon,
  ChevronsUpDownIcon,
  ClockIcon,
  CpuIcon,
  DatabaseIcon,
  HardDriveIcon,
  PencilIcon,
  PlusIcon,
  RotateCcwIcon,
  SearchIcon,
  Trash2Icon,
  XIcon,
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
import { Textarea } from "@/components/ui/textarea";
import type { SessionUser } from "@/lib/auth";
import { formatMinuteWib } from "@/lib/format";
import { sortServerNodes } from "@/lib/natural-sort";
import { canManageInfraMaster, canMutateRobots } from "@/lib/rbac";
import { BOT_STATUS_META, ENV_LABELS, LICENSE_TYPE_META } from "@/lib/tokens";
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
import {
  deleteRobotAction,
  updateRobotStatusAction,
  upsertRobotAction,
} from "@/server/actions/robot-actions";
import type { ServerCapacityScore } from "@/server/domain/capacity-guard/capacity";
import type { LicenseHealthStatus } from "@/server/domain/capacity-guard/license";
import type { ServerBotTimeline } from "@/server/domain/capacity-guard/robot-timeline";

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
  botTimeline: ServerBotTimeline;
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
    projectId: string;
    projectCode: string;
    projectName: string;
    projectPriority: Priority;
    licenseId: string | null;
    licenseCode: string | null;
    operationalStatus: BotStatus;
    scheduleFrequency: ScheduleFreq;
    activeDays: string[];
    monthDays: number[] | null;
    intervalMinutes: number | null;
    windowStartMin: number | null;
    windowEndMin: number | null;
    durationMinutes: number;
    scheduleText: string | null;
    notes: string | null;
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
  serverDisplayName: string | null;
  hostname: string;
  ipAddress: string;
  startDate: string | null;
  expiryDate: string | null;
  healthStatus: LicenseHealthStatus;
  daysRemaining: number | null;
  notes: string | null;
  attachedRobots: Array<{
    id: string;
    robotName: string;
    serverIp: string | null;
    serverHostname: string | null;
    serverDisplayName: string | null;
  }>;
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
  "DATABASE",
];

const WEEKDAY_CODES = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"] as const;

function parseTimeStrToMin(val: string): number | null {
  const m = val.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return hh * 60 + mm;
}

function minToInputTime(min: number | null): string {
  if (min === null || min === undefined) return "";
  return formatMinuteWib(min);
}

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

function matchesServerNodeQuery(
  srv: Pick<ServerCardDto, "displayName" | "hostname" | "ipAddress">,
  rawQuery: string,
): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  return (
    srv.displayName.toLowerCase().includes(q) ||
    srv.hostname.toLowerCase().includes(q) ||
    srv.ipAddress.toLowerCase().includes(q)
  );
}

function matchesLicenseQuery(lic: LicenseRowDto, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  const candidates: Array<string | null | undefined> = [
    lic.licenseCode,
    lic.vendor,
    lic.account,
    lic.notes,
    lic.serverDisplayName,
    lic.hostname !== "—" ? lic.hostname : null,
    lic.ipAddress !== "—" ? lic.ipAddress : null,
    ...lic.attachedRobots.flatMap((r) => [
      r.robotName,
      r.serverIp,
      r.serverHostname,
      r.serverDisplayName,
    ]),
  ];
  return candidates.some((val) => val && val.toLowerCase().includes(q));
}

export function InfraWorkspace({
  servers,
  licenses,
  sftpEndpoints,
  pics,
  botProjects,
  eligibleBotServers,
  selectableBotLicenses,
  currentUser = null,
}: {
  servers: ServerCardDto[];
  licenses: LicenseRowDto[];
  sftpEndpoints: SftpEndpointDto[];
  pics: InfraPicOptionDto[];
  botProjects: Array<{
    id: string;
    projectCode: string;
    projectName: string;
    lifecycleStatus: LifecycleStatus;
    priority: Priority;
  }>;
  eligibleBotServers: Array<{
    id: string;
    displayName: string;
    hostname: string;
    ipAddress: string;
    environment: Environment;
  }>;
  selectableBotLicenses: Array<{
    id: string;
    licenseCode: string;
    vendor: string;
    licenseType: LicenseType;
    serverId: string | null;
    serverHostname: string | null;
  }>;
  currentUser?: SessionUser | null;
}) {
  const canEditBots = canMutateRobots(currentUser);
  const canEditInfra = canManageInfraMaster(currentUser);
  const searchParams = useSearchParams();
  const rawTab = searchParams.get("tab");
  const activeTab: "servers" | "timeline" | "licenses" | "sftp" =
    rawTab === "timeline" || rawTab === "bot-map"
      ? "timeline"
      : rawTab === "licenses"
        ? "licenses"
        : rawTab === "sftp"
          ? "sftp"
          : "servers";

  // Isolated per-sub-menu local search & pill states (persisted per active tab in URL)
  const [serverQ, setServerQ] = useState<string>(() =>
    activeTab === "servers" ? (searchParams.get("serverQ") ?? "") : "",
  );
  const [roleFilter, setRoleFilter] = useState<string>(() => {
    if (activeTab !== "servers") return "ALL";
    const raw = searchParams.get("serverRole") ?? "";
    return SERVER_ROLES.includes(raw as ServerRole) ? raw : "ALL";
  });

  const [timelineQ, setTimelineQ] = useState<string>(() =>
    activeTab === "timeline" ? (searchParams.get("timelineQ") ?? "") : "",
  );
  const [timelineRole, setTimelineRole] = useState<
    "ALL" | "ROBOT_UNATTENDED" | "ROBOT_ATTENDED"
  >(() => {
    if (activeTab !== "timeline") return "ALL";
    const raw = searchParams.get("timelineRole") ?? "";
    return raw === "ROBOT_UNATTENDED" || raw === "ROBOT_ATTENDED" ? raw : "ALL";
  });

  const [licenseQ, setLicenseQ] = useState<string>(() =>
    activeTab === "licenses" ? (searchParams.get("licenseQ") ?? "") : "",
  );
  const [licenseTypeFilter, setLicenseTypeFilter] = useState<
    "ALL" | LicenseType
  >(() => {
    if (activeTab !== "licenses") return "ALL";
    const raw = searchParams.get("licenseType") ?? "";
    return LICENSE_TYPES.includes(raw as LicenseType)
      ? (raw as LicenseType)
      : "ALL";
  });

  const syncInfraTabUrl = (
    tab: "servers" | "timeline" | "licenses" | "sftp",
    params: Record<string, string | undefined>,
  ) => {
    if (typeof window === "undefined") return;
    const sp = new URLSearchParams();
    sp.set("tab", tab);
    for (const [k, v] of Object.entries(params)) {
      if (v && v !== "ALL" && v.trim() !== "") {
        sp.set(k, v.trim());
      }
    }
    window.history.replaceState(null, "", `/infrastructure?${sp.toString()}`);
  };

  const updateServerFilters = (nextQ: string, nextRole: string) => {
    setServerQ(nextQ);
    setRoleFilter(nextRole);
    syncInfraTabUrl("servers", {
      serverQ: nextQ,
      serverRole: nextRole,
    });
  };

  const updateTimelineFilters = (
    nextQ: string,
    nextRole: "ALL" | "ROBOT_UNATTENDED" | "ROBOT_ATTENDED",
  ) => {
    setTimelineQ(nextQ);
    setTimelineRole(nextRole);
    syncInfraTabUrl("timeline", {
      timelineQ: nextQ,
      timelineRole: nextRole,
    });
  };

  const updateLicenseFilters = (
    nextQ: string,
    nextType: "ALL" | LicenseType,
  ) => {
    setLicenseQ(nextQ);
    setLicenseTypeFilter(nextType);
    syncInfraTabUrl("licenses", {
      licenseQ: nextQ,
      licenseType: nextType,
    });
  };

  // Reset main scroll container and clean inactive tab filters when switching sidebar sub-menu tab
  useEffect(() => {
    document.querySelector("main")?.scrollTo({ top: 0 });
    queueMicrotask(() => {
      if (activeTab !== "servers") {
        setServerQ("");
        setRoleFilter("ALL");
      }
      if (activeTab !== "timeline") {
        setTimelineQ("");
        setTimelineRole("ALL");
      }
      if (activeTab !== "licenses") {
        setLicenseQ("");
        setLicenseTypeFilter("ALL");
      }
    });
  }, [activeTab]);
  const [selectedServerId, setSelectedServerId] = useState<string | null>(null);
  const [expandedBotServers, setExpandedBotServers] = useState<Set<string>>(
    () => new Set(),
  );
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

  // ── Bot Job Register / Edit / Delete State (Moved from /robots) ──
  const [botDialogOpen, setBotDialogOpen] = useState(false);
  const [editingBot, setEditingBot] = useState<
    (ServerCardDto["robots"][number] & { serverId: string }) | null
  >(null);
  const [deleteBotTarget, setDeleteBotTarget] = useState<
    (ServerCardDto["robots"][number] & { serverIp: string }) | null
  >(null);
  const [botName, setBotName] = useState("");
  const [botProjectId, setBotProjectId] = useState(botProjects[0]?.id ?? "");
  const [botServerId, setBotServerId] = useState(eligibleBotServers[0]?.id ?? "");
  const [botLicenseId, setBotLicenseId] = useState("");
  const [botFreq, setBotFreq] = useState<ScheduleFreq>("DAILY");
  const [botDays, setBotDays] = useState<string[]>([
    "MON",
    "TUE",
    "WED",
    "THU",
    "FRI",
  ]);
  const [botMonthDaysRaw, setBotMonthDaysRaw] = useState("");
  const [botIntervalMin, setBotIntervalMin] = useState("");
  const [botWindowStart, setBotWindowStart] = useState("");
  const [botWindowEnd, setBotWindowEnd] = useState("");
  const [botSlots, setBotSlots] = useState<number[]>([480, 840]);
  const [botSlotInput, setBotSlotInput] = useState("09:00");
  const [botScheduleText, setBotScheduleText] = useState("");
  const [botDuration, setBotDuration] = useState(30);
  const [botStatus, setBotStatus] = useState<BotStatus>("ACTIVE");
  const [botNotes, setBotNotes] = useState("");
  const [botOverrideCollision, setBotOverrideCollision] = useState(false);

  const openCreateBot = (presetServerId?: string) => {
    setEditingBot(null);
    setBotName("");
    setBotProjectId(botProjects[0]?.id ?? "");
    setBotServerId(presetServerId ?? eligibleBotServers[0]?.id ?? "");
    setBotLicenseId("");
    setBotFreq("DAILY");
    setBotDays(["MON", "TUE", "WED", "THU", "FRI"]);
    setBotMonthDaysRaw("");
    setBotIntervalMin("");
    setBotWindowStart("");
    setBotWindowEnd("");
    setBotSlots([480, 840]);
    setBotSlotInput("09:00");
    setBotScheduleText("");
    setBotDuration(30);
    setBotStatus("ACTIVE");
    setBotNotes("");
    setBotOverrideCollision(false);
    setBotDialogOpen(true);
  };

  const openEditBot = (srv: ServerCardDto, r: ServerCardDto["robots"][number]) => {
    setEditingBot({ ...r, serverId: srv.id });
    setBotName(r.robotName);
    setBotProjectId(r.projectId);
    setBotServerId(srv.id);
    setBotLicenseId(r.licenseId ?? "");
    setBotFreq(r.scheduleFrequency);
    setBotDays(r.activeDays.includes("ALL") ? [...WEEKDAY_CODES] : [...r.activeDays]);
    setBotMonthDaysRaw(r.monthDays ? r.monthDays.join(", ") : "");
    setBotIntervalMin(r.intervalMinutes !== null ? String(r.intervalMinutes) : "");
    setBotWindowStart(minToInputTime(r.windowStartMin));
    setBotWindowEnd(minToInputTime(r.windowEndMin));
    setBotSlots([...r.runSlots].sort((a, b) => a - b));
    setBotSlotInput("08:00");
    setBotScheduleText(r.scheduleText ?? "");
    setBotDuration(r.durationMinutes);
    setBotStatus(r.operationalStatus);
    setBotNotes(r.notes ?? "");
    setBotOverrideCollision(false);
    setBotDialogOpen(true);
  };

  const handleAddBotSlot = () => {
    const min = parseTimeStrToMin(botSlotInput);
    if (min === null) {
      toast.error("Enter a valid 24h time (HH:MM)");
      return;
    }
    setBotSlots((prev) =>
      prev.includes(min) ? prev : [...prev, min].sort((a, b) => a - b),
    );
  };

  const handleSubmitBot = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedMonthDays = botMonthDaysRaw
      .split(/[,\s]+/)
      .map((x) => Number(x.trim()))
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= 31);

    startTransition(async () => {
      const res = await upsertRobotAction({
        id: editingBot?.id,
        robotName: botName,
        projectId: botProjectId,
        serverId: botServerId,
        licenseId: botLicenseId || null,
        scheduleFrequency: botFreq,
        scheduleText: botScheduleText || null,
        activeDays: botDays.length === 7 ? ["ALL"] : botDays,
        monthDays: parsedMonthDays.length > 0 ? parsedMonthDays : null,
        intervalMinutes: botIntervalMin ? Number(botIntervalMin) : null,
        windowStartMin: botWindowStart ? parseTimeStrToMin(botWindowStart) : null,
        windowEndMin: botWindowEnd ? parseTimeStrToMin(botWindowEnd) : null,
        runSlotMinutes: botSlots,
        durationMinutes: botDuration,
        operationalStatus: botStatus,
        notes: botNotes || null,
        allowCollisionOverride: botOverrideCollision,
      });
      if (!res.ok) {
        toast.error(res.error ?? "Bot scheduler validation rejected");
        return;
      }
      toast.success(
        editingBot
          ? `Bot job "${botName}" updated`
          : `Bot job "${botName}" registered`,
      );
      setBotDialogOpen(false);
    });
  };

  const sortedServers = useMemo(() => sortServerNodes(servers), [servers]);

  const searchMatchedServers = useMemo(
    () => sortedServers.filter((s) => matchesServerNodeQuery(s, serverQ)),
    [sortedServers, serverQ],
  );
  const visibleServers = useMemo(
    () =>
      searchMatchedServers.filter(
        (s) => roleFilter === "ALL" || s.role === roleFilter,
      ),
    [searchMatchedServers, roleFilter],
  );

  const baseBotTimelineServers = useMemo(
    () =>
      sortedServers.filter(
        (s) =>
          s.role === "ROBOT_UNATTENDED" ||
          s.role === "ROBOT_ATTENDED" ||
          s.robots.length > 0,
      ),
    [sortedServers],
  );
  const searchMatchedTimelineServers = useMemo(
    () =>
      baseBotTimelineServers.filter((s) =>
        matchesServerNodeQuery(s, timelineQ),
      ),
    [baseBotTimelineServers, timelineQ],
  );
  const botTimelineServers = useMemo(
    () =>
      searchMatchedTimelineServers.filter(
        (s) => timelineRole === "ALL" || s.role === timelineRole,
      ),
    [searchMatchedTimelineServers, timelineRole],
  );

  const searchMatchedLicenses = useMemo(
    () => licenses.filter((l) => matchesLicenseQuery(l, licenseQ)),
    [licenses, licenseQ],
  );
  const visibleLicenses = useMemo(
    () =>
      searchMatchedLicenses.filter(
        (l) =>
          licenseTypeFilter === "ALL" || l.licenseType === licenseTypeFilter,
      ),
    [searchMatchedLicenses, licenseTypeFilter],
  );
  const allBotServersExpanded =
    botTimelineServers.length > 0 &&
    botTimelineServers.every((s) => expandedBotServers.has(s.id));
  const allBotServersCollapsed = expandedBotServers.size === 0;

  const toggleBotServer = (serverId: string) => {
    setExpandedBotServers((prev) => {
      const next = new Set(prev);
      if (next.has(serverId)) {
        next.delete(serverId);
      } else {
        next.add(serverId);
      }
      return next;
    });
  };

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
      <div className="sticky -top-4 z-10 -mx-4 -mt-4 space-y-2.5 border-b bg-background px-4 py-3 md:-top-6 md:-mx-6 md:-mt-6 md:px-6 print:hidden">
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

        {/* Active Sub-Menu Sticky Toolbar (isolated per sub-menu) */}
        {activeTab === "servers" &&
          (() => {
            const countMatchedByRole = (role: ServerRole) =>
              searchMatchedServers.filter((s) => s.role === role).length;
            return (
              <div className="space-y-2">
                {/* 1. Local Search by Server Name & IP (above role pills) */}
                <div className="relative max-w-sm">
                  <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    type="text"
                    value={serverQ}
                    onChange={(e) =>
                      updateServerFilters(e.target.value, roleFilter)
                    }
                    placeholder="Search nama server atau IP..."
                    aria-label="Search Server Nodes by name or IP"
                    className="h-8 pr-7 pl-8 text-xs"
                  />
                  {serverQ.length > 0 && (
                    <button
                      type="button"
                      onClick={() => updateServerFilters("", roleFilter)}
                      aria-label="Clear server search"
                      className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-muted-foreground transition hover:bg-muted hover:text-foreground"
                    >
                      <XIcon className="size-3.5" />
                    </button>
                  )}
                </div>

                {/* 2. Role Pills with dynamic (N) counts + Add Server Node */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {(
                      [
                        ["ALL", `All (${searchMatchedServers.length})`],
                        [
                          "ROBOT_UNATTENDED",
                          `Unattended Bots (${countMatchedByRole("ROBOT_UNATTENDED")})`,
                        ],
                        [
                          "ROBOT_ATTENDED",
                          `Attended Bots (${countMatchedByRole("ROBOT_ATTENDED")})`,
                        ],
                        [
                          "ORCHESTRATOR",
                          `Orchestrator (${countMatchedByRole("ORCHESTRATOR")})`,
                        ],
                        [
                          "DATABASE",
                          `Database (${countMatchedByRole("DATABASE")})`,
                        ],
                        [
                          "STUDIO",
                          `Studio Dev PCs (${countMatchedByRole("STUDIO")})`,
                        ],
                      ] as const
                    ).map(([val, label]) => {
                      const isActive = roleFilter === val;
                      return (
                        <Button
                          key={val}
                          type="button"
                          size="xs"
                          variant={isActive ? "default" : "outline"}
                          onClick={() => updateServerFilters(serverQ, val)}
                          className={
                            isActive
                              ? "rounded-full border border-[#00A39D] bg-[#00A39D] px-3 text-white hover:bg-[#008C87]"
                              : "rounded-full px-3"
                          }
                        >
                          {label}
                        </Button>
                      );
                    })}
                  </div>

                  {canEditInfra && (
                    <Button size="sm" onClick={openCreateServer}>
                      <PlusIcon className="size-4" />
                      Add Server Node
                    </Button>
                  )}
                </div>
              </div>
            );
          })()}

        {activeTab === "timeline" && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">
                Struktur terpadu{" "}
                <strong>1 Server — 1 Bot Runner — Banyak Jobs</strong>{" "}
                menggunakan mesin FIFO 24 jam (1.440 menit/hari), lengkap dengan
                register/edit bot &amp; pemetaan slot kosong.
              </p>
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  size="xs"
                  variant="outline"
                  disabled={
                    allBotServersExpanded || botTimelineServers.length === 0
                  }
                  onClick={() =>
                    setExpandedBotServers(
                      new Set(botTimelineServers.map((s) => s.id)),
                    )
                  }
                >
                  <ChevronsUpDownIcon className="size-3.5" />
                  Expand All
                </Button>
                <Button
                  size="xs"
                  variant="outline"
                  disabled={allBotServersCollapsed}
                  onClick={() => setExpandedBotServers(new Set())}
                >
                  <ChevronsDownUpIcon className="size-3.5" />
                  Collapse All
                </Button>
                {canEditBots && (
                  <Button size="sm" onClick={() => openCreateBot()}>
                    <PlusIcon className="size-4" />
                    Register Bot Job
                  </Button>
                )}
              </div>
            </div>

            {/* Local Filter: Search by Server Name & IP + Role Pills */}
            <div className="relative max-w-sm">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="text"
                value={timelineQ}
                onChange={(e) =>
                  updateTimelineFilters(e.target.value, timelineRole)
                }
                placeholder="Search nama server atau IP..."
                aria-label="Search Timeline servers by name or IP"
                className="h-8 pr-7 pl-8 text-xs"
              />
              {timelineQ.length > 0 && (
                <button
                  type="button"
                  onClick={() => updateTimelineFilters("", timelineRole)}
                  aria-label="Clear timeline search"
                  className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-muted-foreground transition hover:bg-muted hover:text-foreground"
                >
                  <XIcon className="size-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  ["ALL", `All (${searchMatchedTimelineServers.length})`],
                  [
                    "ROBOT_UNATTENDED",
                    `Unattended Bots (${searchMatchedTimelineServers.filter((s) => s.role === "ROBOT_UNATTENDED").length})`,
                  ],
                  [
                    "ROBOT_ATTENDED",
                    `Attended Bots (${searchMatchedTimelineServers.filter((s) => s.role === "ROBOT_ATTENDED").length})`,
                  ],
                ] as const
              ).map(([val, label]) => {
                const isActive = timelineRole === val;
                return (
                  <Button
                    key={val}
                    type="button"
                    size="xs"
                    variant={isActive ? "default" : "outline"}
                    onClick={() => updateTimelineFilters(timelineQ, val)}
                    className={
                      isActive
                        ? "rounded-full border border-[#00A39D] bg-[#00A39D] px-3 text-white hover:bg-[#008C87]"
                        : "rounded-full px-3"
                    }
                  >
                    {label}
                  </Button>
                );
              })}
            </div>
          </div>
        )}

        {activeTab === "licenses" &&
          (() => {
            const countMatchedByLicenseType = (type: LicenseType) =>
              searchMatchedLicenses.filter((l) => l.licenseType === type)
                .length;
            return (
              <div className="space-y-2">
                {/* 1. Local Search by License Name/Code/Vendor/Account & Bound Server IP/Host */}
                <div className="relative max-w-sm">
                  <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    type="text"
                    value={licenseQ}
                    onChange={(e) =>
                      updateLicenseFilters(e.target.value, licenseTypeFilter)
                    }
                    placeholder="Search nama lisensi atau IP..."
                    aria-label="Search Licenses by name or IP"
                    className="h-8 pr-7 pl-8 text-xs"
                  />
                  {licenseQ.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        updateLicenseFilters("", licenseTypeFilter)
                      }
                      aria-label="Clear license search"
                      className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-muted-foreground transition hover:bg-muted hover:text-foreground"
                    >
                      <XIcon className="size-3.5" />
                    </button>
                  )}
                </div>

                {/* 2. LicenseType Pills (5 active enums, matching Server Nodes pills) + Add License */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {(
                      [
                        ["ALL", `All (${searchMatchedLicenses.length})`],
                        [
                          "UNATTENDED",
                          `Unattended (${countMatchedByLicenseType("UNATTENDED")})`,
                        ],
                        [
                          "ATTENDED",
                          `Attended (${countMatchedByLicenseType("ATTENDED")})`,
                        ],
                        [
                          "STUDIO",
                          `Studio (${countMatchedByLicenseType("STUDIO")})`,
                        ],
                        [
                          "ORCHESTRATOR",
                          `Orchestrator (${countMatchedByLicenseType("ORCHESTRATOR")})`,
                        ],
                        [
                          "DATABASE",
                          `Database (${countMatchedByLicenseType("DATABASE")})`,
                        ],
                      ] as const
                    ).map(([val, label]) => {
                      const isActive = licenseTypeFilter === val;
                      return (
                        <Button
                          key={val}
                          type="button"
                          size="xs"
                          variant={isActive ? "default" : "outline"}
                          onClick={() => updateLicenseFilters(licenseQ, val)}
                          className={
                            isActive
                              ? "rounded-full border border-[#00A39D] bg-[#00A39D] px-3 text-white hover:bg-[#008C87]"
                              : "rounded-full px-3"
                          }
                        >
                          {label}
                        </Button>
                      );
                    })}
                  </div>

                  {canEditInfra && (
                    <Button size="sm" onClick={openCreateLicense}>
                      <PlusIcon className="size-4" />
                      Add License
                    </Button>
                  )}
                </div>
              </div>
            );
          })()}

        {activeTab === "sftp" && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">
              Operational SFTP/FTP endpoint registry. Usernames &amp; passwords
              are strictly excluded by governance policy.
            </p>
            {canEditInfra && (
              <Button size="sm" onClick={openCreateSftp}>
                <PlusIcon className="size-4" />
                Add SFTP Endpoint
              </Button>
            )}
          </div>
        )}
      </div>

      {/* 1. SERVER NODES VIEW */}
      {activeTab === "servers" && (
        <div className="space-y-3">
          {visibleServers.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 rounded-xl border bg-card py-12 text-center text-xs text-muted-foreground">
              <span>
                Tidak ada server node yang cocok dengan filter / pencarian saat
                ini.
              </span>
              {(serverQ.trim().length > 0 || roleFilter !== "ALL") && (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => updateServerFilters("", "ALL")}
                >
                  <RotateCcwIcon className="size-3" />
                  Reset Filter
                </Button>
              )}
            </div>
          ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {visibleServers.map((srv) => (
              <Card
                key={srv.id}
                onClick={() => setSelectedServerId(srv.id)}
                className="cursor-pointer transition hover:border-primary/50"
              >
                <CardHeader className="pb-2">
                  <div className="flex min-w-0 items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <CardTitle
                        title={srv.displayName}
                        className="truncate text-sm font-semibold"
                      >
                        {srv.displayName}
                      </CardTitle>
                      <CardDescription
                        title={`${srv.ipAddress} • ${srv.hostname}`}
                        className="truncate font-mono text-xs tabular-nums"
                      >
                        {srv.ipAddress} • {srv.hostname}
                      </CardDescription>
                    </div>
                    <div className="shrink-0">
                      <CapacityLevelBadge level={srv.capacity.level} />
                    </div>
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

                  <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                    <span className="text-muted-foreground">
                      24h Load:{" "}
                      <strong className="font-mono tabular-nums text-foreground">
                        {srv.botTimeline.usedMinutes}m / 1.440m
                      </strong>{" "}
                      ({srv.botTimeline.freeMinutes}m free)
                    </span>
                    <div
                      className="flex items-center gap-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <select
                        aria-label={`Node status for ${srv.hostname}`}
                        value={srv.status}
                        disabled={!canEditInfra || isPending}
                        onChange={(e) => {
                          const next = e.target.value as NodeStatus;
                          startTransition(async () => {
                            await updateServerStatusAction(srv.id, next);
                            toast.success(`Server ${srv.hostname} set to ${next}`);
                          });
                        }}
                        className="h-6 rounded border bg-background px-1 text-[11px] disabled:opacity-60"
                      >
                        {NODE_STATUSES.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                      {canEditInfra && (
                        <>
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
                        </>
                      )}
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
          )}
        </div>
      )}

      {/* 1B. 1 SERVER -> 1 BOT -> MANY JOBS + 24H FREE / IDLE SLOT MAP */}
      {activeTab === "timeline" && (
        <div className="space-y-3">
          {botTimelineServers.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 rounded-xl border bg-card py-12 text-center text-xs text-muted-foreground">
              <span>
                Tidak ada server robot yang cocok dengan pencarian saat ini.
              </span>
              {(timelineQ.trim().length > 0 || timelineRole !== "ALL") && (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => updateTimelineFilters("", "ALL")}
                >
                  <RotateCcwIcon className="size-3" />
                  Reset Filter
                </Button>
              )}
            </div>
          ) : (
          <div className="space-y-2.5">
            {botTimelineServers.map((srv) => {
              const tl = srv.botTimeline;
              const isExpanded = expandedBotServers.has(srv.id);
              return (
                <Card key={srv.id} size="sm" className="transition hover:border-primary/40">
                  <CardHeader
                    role="button"
                    tabIndex={0}
                    aria-expanded={isExpanded}
                    onClick={() => toggleBotServer(srv.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        toggleBotServer(srv.id);
                      }
                    }}
                    className={`cursor-pointer select-none ${isExpanded ? "border-b pb-3" : ""}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <ChevronRightIcon
                          className={`size-4 shrink-0 text-muted-foreground transition-transform duration-150 ${isExpanded ? "rotate-90 text-foreground" : ""}`}
                        />
                        <div className="min-w-0">
                          <CardTitle className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                            <span>{srv.displayName}</span>
                            <span className="text-muted-foreground">→</span>
                            <span className="rounded bg-teal-500/15 px-2 py-0.5 font-mono text-xs text-teal-700 dark:text-teal-300">
                              {tl.botRunnerName}
                            </span>
                          </CardTitle>
                          <CardDescription className="font-mono text-xs tabular-nums">
                            {srv.ipAddress} • {srv.hostname} • {srv.robots.length} jobs
                          </CardDescription>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 font-mono text-xs tabular-nums">
                        <span>
                          Used: <strong>{tl.usedMinutes}m</strong> ({tl.utilizationPct24h}%)
                        </span>
                        <span className="text-[#00A39D]">
                          Free: <strong>{tl.freeMinutes}m</strong> ({tl.freePct24h}%)
                        </span>
                        <CapacityLevelBadge level={srv.capacity.level} />
                        {canEditBots && (
                          <Button
                            size="xs"
                            variant="outline"
                            onClick={(e) => {
                              e.stopPropagation();
                              openCreateBot(srv.id);
                            }}
                            onKeyDown={(e) => e.stopPropagation()}
                          >
                            <PlusIcon className="size-3" /> Add Job
                          </Button>
                        )}
                      </div>
                    </div>
                  </CardHeader>

                  {isExpanded && (
                    <CardContent className="space-y-3">
                      {srv.robots.length > 0 && (
                        <DayMatrix
                          compact
                          mode="WHAT_IF"
                          robots={srv.robots.map((r) => ({
                            id: r.id,
                            robotName: r.robotName,
                            projectId: r.projectId,
                            projectCode: r.projectCode,
                            projectName: r.projectName,
                            projectPriority: r.projectPriority,
                            serverId: srv.id,
                            serverIp: srv.ipAddress,
                            serverHostname: srv.hostname,
                            serverDisplayName: srv.displayName,
                            operationalStatus: r.operationalStatus,
                            scheduleFrequency: r.scheduleFrequency,
                            activeDays: r.activeDays,
                            durationMinutes: r.durationMinutes,
                            runSlots: r.runSlots,
                            scheduleText: r.scheduleText,
                          }))}
                        />
                      )}

                      <div className="grid gap-3 lg:grid-cols-2">
                        {/* Jobs List under 1 Bot */}
                        <div className="space-y-1.5 rounded-lg border bg-muted/15 p-2.5">
                          <div className="text-xs font-semibold">
                            Jobs on {tl.botRunnerName} ({tl.blocks.length} scheduled blocks)
                          </div>
                          {tl.blocks.length === 0 ? (
                            <p className="text-xs text-muted-foreground">
                              No scheduled jobs — 100% idle (1.440m free).
                            </p>
                          ) : (
                            <div className="max-h-48 space-y-1 overflow-y-auto pr-1 text-xs">
                              {tl.blocks.map((b) => (
                                <div
                                  key={b.blockId}
                                  className="flex items-center justify-between gap-2 rounded border bg-background px-2 py-1"
                                >
                                  <div className="min-w-0">
                                    <div className="truncate font-medium">
                                      <span className="font-mono text-[10px] text-muted-foreground">
                                        [{b.projectPriority}]
                                      </span>{" "}
                                      {b.robotName}
                                    </div>
                                    <div className="font-mono text-[10px] text-muted-foreground">
                                      Req {formatMinuteWib(b.requestedStart)} → FIFO{" "}
                                      {formatMinuteWib(b.effectiveStart)}–{formatMinuteWib(b.effectiveEnd)} ({b.durationMinutes}m)
                                    </div>
                                  </div>
                                  <div className="flex shrink-0 items-center gap-1">
                                    <span
                                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${b.visualState === "FORCED_COLLISION"
                                        ? "bg-rose-600 text-white"
                                        : b.visualState === "PLANNED"
                                          ? "bg-slate-500/20 text-slate-700 dark:text-slate-300"
                                          : "bg-teal-500/15 text-teal-700 dark:text-teal-300"
                                        }`}
                                    >
                                      {b.visualState}
                                    </span>
                                    {(() => {
                                      const rawBot = srv.robots.find((x) => x.id === b.jobId);
                                      if (!rawBot) return null;
                                      return (
                                        <>
                                          {canEditBots && (
                                            <Button
                                              size="icon-xs"
                                              variant="ghost"
                                              onClick={() => openEditBot(srv, rawBot)}
                                              aria-label={`Edit bot ${rawBot.robotName}`}
                                            >
                                              <PencilIcon className="size-3 text-muted-foreground hover:text-foreground" />
                                            </Button>
                                          )}
                                          {canEditInfra && (
                                            <Button
                                              size="icon-xs"
                                              variant="ghost"
                                              onClick={() =>
                                                setDeleteBotTarget({
                                                  ...rawBot,
                                                  serverIp: srv.ipAddress,
                                                })
                                              }
                                              aria-label={`Delete bot ${rawBot.robotName}`}
                                            >
                                              <Trash2Icon className="size-3 text-muted-foreground hover:text-rose-600" />
                                            </Button>
                                          )}
                                        </>
                                      );
                                    })()}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* 24-Hour Free / Idle Slot Map */}
                        <div className="space-y-1.5 rounded-lg border bg-muted/15 p-2.5">
                          <div className="flex items-center gap-1.5 text-xs font-semibold">
                            <ClockIcon className="size-3.5 text-[#00A39D]" />
                            24-Hour Idle / Free Time Slots ({tl.freeSlots.length} windows, {tl.freeMinutes}m total)
                          </div>
                          {tl.freeSlots.length === 0 ? (
                            <p className="text-xs text-rose-600">
                              0m free — entire 1.440-minute 24h window occupied.
                            </p>
                          ) : (
                            <div className="flex max-h-48 flex-wrap gap-1.5 overflow-y-auto">
                              {tl.freeSlots.map((fs, idx) => {
                                const hrs = Math.floor(fs.durationMinutes / 60);
                                const mins = fs.durationMinutes % 60;
                                return (
                                  <span
                                    key={idx}
                                    className="rounded-md border border-teal-500/30 bg-teal-500/10 px-2 py-1 font-mono text-[11px] tabular-nums text-teal-800 dark:text-teal-200"
                                  >
                                    {formatMinuteWib(fs.startMin)}–{formatMinuteWib(fs.endMin)}{" "}
                                    <span className="opacity-75">
                                      ({hrs > 0 ? `${hrs}h ` : ""}{mins}m)
                                    </span>
                                  </span>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    </CardContent>
                  )}
                </Card>
              );
            })}
          </div>
          )}
        </div>
      )}

      {/* 2. LICENSES VIEW */}
      {activeTab === "licenses" && (
        <div className="space-y-3">
          <div className="overflow-hidden rounded-xl border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-xs">License Code</TableHead>
                  <TableHead className="text-xs">Vendor &amp; Type</TableHead>
                  <TableHead className="text-xs">Bound Host / IP</TableHead>
                  <TableHead className="text-xs">Account</TableHead>
                  <TableHead className="text-xs">
                    {canEditInfra ? "Expiry Date (Editable)" : "Expiry Date"}
                  </TableHead>
                  <TableHead className="text-xs">Compliance Status</TableHead>
                  {canEditInfra && (
                    <TableHead className="text-right text-xs">Actions</TableHead>
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibleLicenses.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={canEditInfra ? 7 : 6}
                      className="py-10 text-center text-xs text-muted-foreground"
                    >
                      <div className="flex flex-col items-center justify-center gap-2">
                        <span>
                          Tidak ada lisensi yang cocok dengan filter / pencarian
                          saat ini.
                        </span>
                        {(licenseQ.trim().length > 0 ||
                          licenseTypeFilter !== "ALL") && (
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            onClick={() => updateLicenseFilters("", "ALL")}
                          >
                            <RotateCcwIcon className="size-3" />
                            Reset Filter
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ) : (
                  visibleLicenses.map((lic) => (
                  <TableRow key={lic.id}>
                    <TableCell className="py-2 font-mono text-xs font-medium">
                      {lic.licenseCode}
                    </TableCell>
                    <TableCell className="py-2 text-xs">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-medium">{lic.vendor}</span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium leading-none ${LICENSE_TYPE_META[lic.licenseType]?.badgeClass ?? ""}`}
                        >
                          {lic.licenseType === "DATABASE" && (
                            <DatabaseIcon className="size-2.5" />
                          )}
                          {LICENSE_TYPE_META[lic.licenseType]?.label ?? lic.licenseType}
                        </span>
                      </div>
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
                        disabled={!canEditInfra || isPending}
                        aria-label={`Expiry date for ${lic.licenseCode}`}
                        onBlur={(e) => {
                          if (!canEditInfra) return;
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
                        className="h-7 rounded border bg-background px-2 font-mono text-xs tabular-nums disabled:opacity-70"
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
                    {canEditInfra && (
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
                    )}
                  </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      {/* 3. SFTP REFERENCE VIEW (Host, Port, Type, Description ONLY — No Credentials!) */}
      {activeTab === "sftp" && (
        <div className="space-y-3">
          <div className="overflow-hidden rounded-xl border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-xs">Host / IP</TableHead>
                  <TableHead className="text-xs">Port</TableHead>
                  <TableHead className="text-xs">Protocol Type</TableHead>
                  <TableHead className="text-xs">Description</TableHead>
                  {canEditInfra && (
                    <TableHead className="text-right text-xs">Actions</TableHead>
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {sftpEndpoints.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={canEditInfra ? 5 : 4}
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
                      {canEditInfra && (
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
                      )}
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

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
                  {canEditInfra && (
                    <>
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
                    </>
                  )}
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
                    projectId: r.projectId,
                    projectCode: r.projectCode,
                    projectName: r.projectName,
                    projectPriority: r.projectPriority,
                    serverId: selectedServer.id,
                    serverIp: selectedServer.ipAddress,
                    serverHostname: selectedServer.hostname,
                    serverDisplayName: selectedServer.displayName,
                    operationalStatus: r.operationalStatus,
                    scheduleFrequency: r.scheduleFrequency,
                    activeDays: r.activeDays,
                    durationMinutes: r.durationMinutes,
                    runSlots: r.runSlots,
                    scheduleText: r.scheduleText,
                  }))}
                />
              )}

              <div className="space-y-1.5 rounded-lg border bg-muted/20 p-2.5 text-xs">
                <div className="flex items-center justify-between font-semibold">
                  <span>1 Bot Runner: {selectedServer.botTimeline.botRunnerName}</span>
                  <span className="font-mono text-[11px] tabular-nums text-[#00A39D]">
                    {selectedServer.botTimeline.usedMinutes}m used / {selectedServer.botTimeline.freeMinutes}m free (24h)
                  </span>
                </div>
                <div className="flex flex-wrap gap-1 pt-1">
                  {selectedServer.botTimeline.freeSlots.map((fs, i) => (
                    <span
                      key={i}
                      className="rounded border border-teal-500/30 bg-teal-500/10 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-teal-800 dark:text-teal-200"
                    >
                      Free {formatMinuteWib(fs.startMin)}–{formatMinuteWib(fs.endMin)} ({fs.durationMinutes}m)
                    </span>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold">
                    Assigned Robot Jobs ({selectedServer.robots.length})
                  </h3>
                  {canEditBots && (
                    <Button
                      size="xs"
                      variant="outline"
                      onClick={() => openCreateBot(selectedServer.id)}
                    >
                      <PlusIcon className="size-3" /> Register Bot Job
                    </Button>
                  )}
                </div>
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
                        <div className="flex items-center gap-1.5">
                          <BotStatusBadge status={r.operationalStatus} />
                          {canEditBots && (
                            <>
                              <select
                                aria-label={`Status for ${r.robotName}`}
                                value={r.operationalStatus}
                                disabled={isPending}
                                onChange={(e) => {
                                  const next = e.target.value as BotStatus;
                                  startTransition(async () => {
                                    await updateRobotStatusAction(r.id, next);
                                    toast.success("Bot status updated");
                                  });
                                }}
                                className="h-6 rounded border bg-background px-1 text-[10px]"
                              >
                                {(Object.keys(BOT_STATUS_META) as BotStatus[]).map(
                                  (st) => (
                                    <option key={st} value={st}>
                                      {st}
                                    </option>
                                  ),
                                )}
                              </select>
                              <Button
                                size="icon-xs"
                                variant="ghost"
                                onClick={() => openEditBot(selectedServer, r)}
                                aria-label={`Edit ${r.robotName}`}
                              >
                                <PencilIcon className="size-3" />
                              </Button>
                            </>
                          )}
                          {canEditInfra && (
                            <Button
                              size="icon-xs"
                              variant="ghost"
                              onClick={() =>
                                setDeleteBotTarget({
                                  ...r,
                                  serverIp: selectedServer.ipAddress,
                                })
                              }
                              aria-label={`Delete ${r.robotName}`}
                            >
                              <Trash2Icon className="size-3 text-rose-500" />
                            </Button>
                          )}
                        </div>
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
                <label className="mb-1 block font-bold">Display Name *</label>
                <Input
                  required
                  value={srvDisplay}
                  onChange={(e) => setSrvDisplay(e.target.value)}
                  placeholder="Prod Unattended #9"
                  className="h-8 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block font-bold">IP Address *</label>
                <Input
                  required
                  value={srvIp}
                  onChange={(e) => setSrvIp(e.target.value)}
                  placeholder="10.0.1.250"
                  className="h-8 font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block font-bold">Hostname *</label>
                <Input
                  required
                  value={srvHost}
                  onChange={(e) => setSrvHost(e.target.value)}
                  placeholder="RPA-PROD-BOT9"
                  className="h-8 font-mono text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 text-xs">
              <div>
                <label className="mb-1 block font-bold">Server Role</label>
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
                <label className="mb-1 block font-bold">Environment</label>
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
                <label className="mb-1 block font-bold">Status</label>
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
                <label className="mb-1 block font-bold">CPU Cores</label>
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
                <label className="mb-1 block font-bold">RAM (GB)</label>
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
                <label className="mb-1 block font-bold">Storage (GB)</label>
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
                <label className="mb-1 block font-bold">Site / DC</label>
                <Input
                  value={srvSite}
                  onChange={(e) => setSrvSite(e.target.value)}
                  placeholder="DC Sentul / DRC"
                  className="h-8 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block font-bold">OS Version</label>
                <Input
                  value={srvOs}
                  onChange={(e) => setSrvOs(e.target.value)}
                  placeholder="Windows Server 2019"
                  className="h-8 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block font-bold">UiPath Version</label>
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
                <label className="mb-1 block font-bold">Infra / Assigned PIC</label>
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
                <label className="mb-1 block font-bold">Disk Partition Detail</label>
                <Input
                  value={srvDiskRaw}
                  onChange={(e) => setSrvDiskRaw(e.target.value)}
                  placeholder="C:80 GB, D:50 GB"
                  className="h-8 text-xs"
                />
              </div>
            </div>

            <div className="space-y-1 text-xs">
              <label className="font-bold">Installed Support Apps</label>
              <Input
                value={srvSupportApps}
                onChange={(e) => setSrvSupportApps(e.target.value)}
                placeholder="Chrome, Excel, SAP GUI, WinSCP..."
                className="h-8 text-xs"
              />
            </div>

            <div className="space-y-1 text-xs">
              <label className="font-bold">Notes</label>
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
                <label className="mb-1 block font-bold">License Code *</label>
                <Input
                  required
                  value={licCode}
                  onChange={(e) => setLicCode(e.target.value)}
                  placeholder="LIC-UIPATH-UNATT-40"
                  className="h-8 font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block font-bold">Vendor *</label>
                <Input
                  required
                  value={licVendor}
                  onChange={(e) => setLicVendor(e.target.value)}
                  placeholder="UiPath / Oracle / SQL Server"
                  className="h-8 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <label className="mb-1 block font-bold">License Type</label>
                <select
                  value={licType}
                  onChange={(e) => setLicType(e.target.value as LicenseType)}
                  className="h-8 w-full rounded-lg border bg-background px-2 text-xs"
                >
                  {LICENSE_TYPES.map((lt) => (
                    <option key={lt} value={lt}>
                      {LICENSE_TYPE_META[lt].label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block font-bold">Bound Server Node</label>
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
                <label className="mb-1 block font-bold">Account / Email</label>
                <Input
                  value={licAccount}
                  onChange={(e) => setLicAccount(e.target.value)}
                  placeholder="rpa.bot@bankbsi.co.id"
                  className="h-8 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block font-bold">Start Date</label>
                <Input
                  type="date"
                  value={licStart}
                  onChange={(e) => setLicStart(e.target.value)}
                  className="h-8 font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block font-bold">Expiry Date</label>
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
                <label className="mb-1 block font-bold">Host / IP *</label>
                <Input
                  required
                  value={sftpHost}
                  onChange={(e) => setSftpHost(e.target.value)}
                  placeholder="10.0.50.12 or sftp.partner.co.id"
                  className="h-8 font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block font-bold">Port</label>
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

      {/* Register / Edit Bot Job & Multi-Slot Modal */}
      <Dialog open={botDialogOpen} onOpenChange={setBotDialogOpen}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
          <form onSubmit={handleSubmitBot} className="space-y-3">
            <DialogHeader>
              <DialogTitle>
                {editingBot
                  ? `Edit Bot Job — ${editingBot.robotName}`
                  : "Register Bot Job & Execution Slots"}
              </DialogTitle>
              <DialogDescription className="text-xs">
                Unified 24h FIFO scheduler with Environment Isolation, License Compliance &amp; Forced Collision checks.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-1 text-xs">
              <label className="font-medium">Job / Process Name *</label>
              <Input
                required
                value={botName}
                onChange={(e) => setBotName(e.target.value)}
                placeholder="e.g. Otomasi Rekonsiliasi QRIS..."
              />
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <label className="mb-1 block font-bold">Master Project *</label>
                <select
                  value={botProjectId}
                  onChange={(e) => setBotProjectId(e.target.value)}
                  className="h-8 w-full rounded-lg border bg-background px-2 text-xs"
                >
                  {botProjects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.projectCode} — {p.projectName} ({p.lifecycleStatus})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block font-bold">
                  Target Active Server ({eligibleBotServers.length}) *
                </label>
                <select
                  value={botServerId}
                  onChange={(e) => setBotServerId(e.target.value)}
                  className="h-8 w-full rounded-lg border bg-background px-2 text-xs"
                >
                  {eligibleBotServers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.displayName} — {s.ipAddress} ({ENV_LABELS[s.environment]})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 text-xs">
              <div>
                <label className="mb-1 block font-bold">Assigned License</label>
                <select
                  value={botLicenseId}
                  onChange={(e) => setBotLicenseId(e.target.value)}
                  className="h-8 w-full rounded-lg border bg-background px-2 text-xs"
                >
                  <option value="">Auto (Server UiPath License)</option>
                  {selectableBotLicenses.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.licenseCode} ({l.vendor} • {l.licenseType})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block font-bold">Frequency</label>
                <select
                  value={botFreq}
                  onChange={(e) => setBotFreq(e.target.value as ScheduleFreq)}
                  className="h-8 w-full rounded-lg border bg-background px-2 text-xs"
                >
                  <option value="DAILY">DAILY</option>
                  <option value="WEEKLY">WEEKLY</option>
                  <option value="MONTHLY">MONTHLY</option>
                  <option value="INTERVAL">INTERVAL</option>
                  <option value="EVENT_TRIGGERED">EVENT_TRIGGERED</option>
                  <option value="ON_DEMAND">ON_DEMAND</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block font-bold">
                  Duration (min) *
                </label>
                <Input
                  type="number"
                  min={1}
                  max={1440}
                  value={botDuration}
                  onChange={(e) => setBotDuration(Number(e.target.value))}
                  className="h-8 font-mono text-xs tabular-nums"
                />
              </div>
            </div>

            <div className="space-y-1 text-xs">
              <div className="flex items-center justify-between">
                <label className="font-medium">Active Execution Days</label>
                <button
                  type="button"
                  onClick={() => setBotDays([...WEEKDAY_CODES])}
                  className="text-[11px] text-primary hover:underline"
                >
                  Select All 7 Days
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {WEEKDAY_CODES.map((day) => {
                  const active = botDays.includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      onClick={() =>
                        setBotDays((prev) =>
                          prev.includes(day)
                            ? prev.length > 1
                              ? prev.filter((d) => d !== day)
                              : prev
                            : [...prev, day],
                        )
                      }
                      className={`rounded-md border px-2 py-1 font-mono text-[11px] font-medium transition ${active
                        ? "border-primary bg-primary text-primary-foreground"
                        : "bg-background text-muted-foreground hover:bg-muted"
                        }`}
                    >
                      {day}
                    </button>
                  );
                })}
              </div>
            </div>

            {botFreq === "MONTHLY" && (
              <div className="space-y-1 text-xs">
                <label className="font-medium">
                  Month Dates (1–31, comma-separated)
                </label>
                <Input
                  value={botMonthDaysRaw}
                  onChange={(e) => setBotMonthDaysRaw(e.target.value)}
                  placeholder="1, 15, 28"
                  className="h-8 font-mono text-xs"
                />
              </div>
            )}

            {botFreq === "INTERVAL" && (
              <div className="grid grid-cols-3 gap-2 text-xs">
                <div>
                  <label className="mb-1 block font-bold">
                    Every N Minutes
                  </label>
                  <Input
                    type="number"
                    min={5}
                    max={1440}
                    value={botIntervalMin}
                    onChange={(e) => setBotIntervalMin(e.target.value)}
                    placeholder="60"
                    className="h-8 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-bold">Window Start</label>
                  <Input
                    type="time"
                    value={botWindowStart}
                    onChange={(e) => setBotWindowStart(e.target.value)}
                    className="h-8 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-bold">Window End</label>
                  <Input
                    type="time"
                    value={botWindowEnd}
                    onChange={(e) => setBotWindowEnd(e.target.value)}
                    className="h-8 font-mono text-xs"
                  />
                </div>
              </div>
            )}

            {/* Multi-Slot Execution Time Manager */}
            <div className="space-y-2 rounded-lg border bg-muted/20 p-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-semibold">
                  <ClockIcon className="size-3.5 text-[#00A39D]" />
                  Execution Time Slots WIB ({botSlots.length})
                </span>
                <div className="flex items-center gap-1.5">
                  <Input
                    type="time"
                    value={botSlotInput}
                    onChange={(e) => setBotSlotInput(e.target.value)}
                    className="h-7 w-28 font-mono text-xs"
                  />
                  <Button
                    type="button"
                    size="xs"
                    variant="secondary"
                    onClick={handleAddBotSlot}
                  >
                    <PlusIcon className="size-3" /> Add Slot
                  </Button>
                </div>
              </div>

              {botSlots.length === 0 ? (
                <p className="text-[11px] text-muted-foreground">
                  No fixed WIB start slots configured.
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {botSlots.map((min) => (
                    <span
                      key={min}
                      className="inline-flex items-center gap-1 rounded-md border bg-background px-2 py-0.5 font-mono text-xs font-medium tabular-nums"
                    >
                      {formatMinuteWib(min)} WIB
                      <button
                        type="button"
                        onClick={() =>
                          setBotSlots((prev) => prev.filter((x) => x !== min))
                        }
                        aria-label={`Remove slot ${formatMinuteWib(min)}`}
                        className="text-muted-foreground hover:text-rose-600"
                      >
                        <XIcon className="size-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <label className="mb-1 block font-bold">
                  Operational Status
                </label>
                <select
                  value={botStatus}
                  onChange={(e) => setBotStatus(e.target.value as BotStatus)}
                  className="h-8 w-full rounded-lg border bg-background px-2 text-xs"
                >
                  {(Object.keys(BOT_STATUS_META) as BotStatus[]).map((st) => (
                    <option key={st} value={st}>
                      {BOT_STATUS_META[st].label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block font-bold">
                  Schedule Label (Optional)
                </label>
                <Input
                  value={botScheduleText}
                  onChange={(e) => setBotScheduleText(e.target.value)}
                  placeholder="Auto-generated from slots if empty"
                  className="h-8 text-xs"
                />
              </div>
            </div>

            <div className="space-y-1 text-xs">
              <label className="font-medium">Operational Notes</label>
              <Textarea
                rows={2}
                value={botNotes}
                onChange={(e) => setBotNotes(e.target.value)}
                className="text-xs"
              />
            </div>

            <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <input
                type="checkbox"
                checked={botOverrideCollision}
                onChange={(e) => setBotOverrideCollision(e.target.checked)}
              />
              Force save even if a 24h Forced Collision is detected
            </label>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setBotDialogOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={isPending}>
                {editingBot ? "Validate & Update Bot" : "Validate & Register Bot"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Bot Confirmation Dialog */}
      <Dialog
        open={!!deleteBotTarget}
        onOpenChange={(open) => {
          if (!open) setDeleteBotTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          {deleteBotTarget && (
            <div className="space-y-3">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
                  <AlertTriangleIcon className="size-4 text-rose-500" />
                  Delete Bot Job — {deleteBotTarget.robotName}
                </DialogTitle>
                <DialogDescription className="text-xs">
                  Removes this bot scheduler and its{" "}
                  <strong>{deleteBotTarget.runSlots.length}</strong> execution slot(s) from{" "}
                  <code>{deleteBotTarget.serverIp}</code> and updates the 24h free-slot map.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setDeleteBotTarget(null)}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={isPending}
                  onClick={() => {
                    const target = deleteBotTarget;
                    startTransition(async () => {
                      const res = await deleteRobotAction({ id: target.id });
                      if (!res.ok) {
                        toast.error(res.error ?? "Failed to remove bot job");
                        return;
                      }
                      toast.success(
                        `Removed "${target.robotName}" (${res.data?.deletedRunSlots ?? 0} slots cleared)`,
                      );
                      setDeleteBotTarget(null);
                    });
                  }}
                >
                  Delete Bot Job
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
