import { Suspense } from "react";
import { connection } from "next/server";
import {
  InfraWorkspace,
  LicenseRowDto,
  ServerCardDto,
} from "@/components/infrastructure/infra-workspace";
import { getCurrentUser } from "@/lib/auth";
import { parseGlobalFilters } from "@/lib/filters";
import { toIsoDate } from "@/server/excel/normalize/dates";
import { getInfrastructureData } from "@/server/services/queries";

async function InfraContent({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const [filters, currentUser] = await Promise.all([
    searchParams.then(parseGlobalFilters),
    getCurrentUser(),
  ]);
  const {
    servers,
    licenses,
    sftpEndpoints,
    activePics,
    botProjects,
    eligibleBotServers,
    selectableBotLicenses,
  } = await getInfrastructureData(filters);

  const serverCards: ServerCardDto[] = servers.map((s) => ({
    id: s.id,
    displayName: s.displayName,
    hostname: s.hostname,
    ipAddress: s.ipAddress,
    role: s.role,
    environment: s.environment,
    site: s.site,
    osVersion: s.osVersion,
    uipathVersion: s.uipathVersion,
    cpuCores: s.cpuCores,
    ramGb: s.ramGb,
    storageGb: s.storageGb,
    diskRaw: s.diskRaw,
    status: s.status,
    infraPicId: s.infraPicId,
    infraPicName: s.infraPic?.fullName ?? null,
    notes: s.notes,
    supportApps:
      s.supportApps && typeof s.supportApps === "object"
        ? (s.supportApps as Record<string, unknown>)
        : null,
    capacity: s.capacity,
    botTimeline: s.botTimeline,
    licenses: s.evaluatedLicenses.map((l) => ({
      id: l.id,
      licenseCode: l.licenseCode,
      vendor: l.vendor,
      licenseType: l.licenseType,
      expiryDate: toIsoDate(l.expiryDate),
      healthStatus: l.eval.status,
    })),
    robots: s.robots.map((r) => ({
      id: r.id,
      robotName: r.robotName,
      projectId: r.project.id,
      projectCode: r.project.projectCode,
      projectName: r.project.projectName,
      projectPriority: r.project.priority,
      licenseId: r.licenseId,
      licenseCode: r.license?.licenseCode ?? null,
      operationalStatus: r.operationalStatus,
      scheduleFrequency: r.scheduleFrequency,
      activeDays: Array.isArray(r.activeDays) ? (r.activeDays as string[]) : ["ALL"],
      monthDays: Array.isArray(r.monthDays) ? (r.monthDays as number[]) : null,
      intervalMinutes: r.intervalMinutes,
      windowStartMin: r.windowStartMin,
      windowEndMin: r.windowEndMin,
      durationMinutes: r.durationMinutes,
      scheduleText: r.scheduleText,
      notes: r.notes,
      runSlots: r.runSlots.map((slot) => slot.startMinute),
    })),
  }));

  const licenseRows: LicenseRowDto[] = licenses.map((l) => ({
    id: l.id,
    licenseCode: l.licenseCode,
    vendor: l.vendor,
    licenseType: l.licenseType,
    account: l.account,
    serverId: l.serverId,
    hostname: l.server?.hostname ?? l.targetHost ?? "—",
    ipAddress: l.server?.ipAddress ?? l.targetIp ?? "—",
    startDate: toIsoDate(l.startDate),
    expiryDate: toIsoDate(l.expiryDate),
    healthStatus: l.eval.status,
    daysRemaining: l.eval.daysRemaining,
    notes: l.notes,
    attachedRobots: l.robots.map((r) => ({ id: r.id, robotName: r.robotName })),
  }));

  return (
    <InfraWorkspace
      servers={serverCards}
      licenses={licenseRows}
      sftpEndpoints={sftpEndpoints}
      pics={activePics}
      botProjects={botProjects}
      eligibleBotServers={eligibleBotServers.map((s) => ({
        id: s.id,
        displayName: s.displayName,
        hostname: s.hostname,
        ipAddress: s.ipAddress,
        environment: s.environment,
      }))}
      selectableBotLicenses={selectableBotLicenses}
      currentUser={currentUser}
    />
  );
}

export default function InfrastructurePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <Suspense
      fallback={
        <div className="py-12 text-center text-xs text-muted-foreground">
          Loading Infrastructure &amp; Licenses...
        </div>
      }
    >
      <InfraContent searchParams={searchParams} />
    </Suspense>
  );
}
