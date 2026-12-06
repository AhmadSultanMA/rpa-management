import { Suspense } from "react";
import { connection } from "next/server";
import {
  RobotRowDto,
  RobotsWorkspace,
} from "@/components/robots/robots-workspace";
import { parseGlobalFilters } from "@/lib/filters";
import { evaluateLicenseExpiry } from "@/server/domain/capacity-guard/license";
import { todayUtc } from "@/server/excel/normalize/dates";
import { getRobotsData } from "@/server/services/queries";

async function RobotsContent({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const filters = parseGlobalFilters(await searchParams);
  const today = todayUtc();
  const {
    robots,
    eligibleServers,
    allLicenses,
    projects,
    liveCollisions,
    whatIfCollisions,
  } = await getRobotsData(filters);

  const rows: RobotRowDto[] = robots.map((r) => ({
    id: r.id,
    robotName: r.robotName,
    projectId: r.project.id,
    projectCode: r.project.projectCode,
    projectName: r.project.projectName,
    projectStatus: r.project.lifecycleStatus,
    serverId: r.server?.id ?? null,
    serverDisplayName: r.server?.displayName ?? null,
    serverHostname: r.server?.hostname ?? null,
    serverIp: r.server?.ipAddress ?? null,
    serverEnv: r.server?.environment ?? null,
    licenseId: r.licenseId,
    licenseCode: r.license?.licenseCode ?? null,
    scheduleFrequency: r.scheduleFrequency,
    scheduleText: r.scheduleText,
    activeDays: Array.isArray(r.activeDays)
      ? (r.activeDays as string[])
      : ["ALL"],
    monthDays: Array.isArray(r.monthDays) ? (r.monthDays as number[]) : null,
    intervalMinutes: r.intervalMinutes,
    windowStartMin: r.windowStartMin,
    windowEndMin: r.windowEndMin,
    durationMinutes: r.durationMinutes,
    durationIsDefault: r.durationIsDefault,
    operationalStatus: r.operationalStatus,
    notes: r.notes,
    runSlots: r.runSlots.map((s) => s.startMinute),
    needsReview: r.needsReview,
  }));

  const validLicenses = allLicenses
    .filter((l) => evaluateLicenseExpiry(l.expiryDate, today).status !== "Expired")
    .map((l) => ({
      id: l.id,
      licenseCode: l.licenseCode,
      vendor: l.vendor,
      licenseType: l.licenseType,
      serverId: l.serverId,
      serverHostname: l.server?.hostname ?? null,
    }));

  return (
    <RobotsWorkspace
      robots={rows}
      eligibleServers={eligibleServers.map((s) => ({
        id: s.id,
        displayName: s.displayName,
        hostname: s.hostname,
        ipAddress: s.ipAddress,
        environment: s.environment,
      }))}
      licenses={validLicenses}
      projects={projects}
      liveCollisions={liveCollisions}
      whatIfCollisions={whatIfCollisions}
    />
  );
}

export default function RobotsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <Suspense
      fallback={
        <div className="py-12 text-center text-xs text-muted-foreground">
          Loading Bot Scheduler &amp; Operations...
        </div>
      }
    >
      <RobotsContent searchParams={searchParams} />
    </Suspense>
  );
}
