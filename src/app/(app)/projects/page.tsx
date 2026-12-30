import { Suspense } from "react";
import { connection } from "next/server";
import {
  ProjectRowDto,
  ProjectsWorkspace,
} from "@/components/projects/projects-workspace";
import { getCurrentUser } from "@/lib/auth";
import { parseUsecaseFilters } from "@/lib/filters";
import { toIsoDate } from "@/server/excel/normalize/dates";
import { getUsecaseDirectoryData } from "@/server/services/queries";

async function ProjectsContent({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const filters = parseUsecaseFilters(await searchParams);
  const [
    { projects, projectOptions, unitOptions, targetYearStats, pics },
    currentUser,
  ] = await Promise.all([getUsecaseDirectoryData(filters), getCurrentUser()]);

  const rows: ProjectRowDto[] = projects.map((p) => ({
    id: p.id,
    projectCode: p.projectCode,
    projectName: p.projectName,
    businessUnit: p.businessUnit,
    lifecycleStatus: p.lifecycleStatus,
    priority: p.priority,
    leadPicId: p.leadPicId,
    leadPicName: p.leadPic?.fullName ?? null,
    picIdgName: p.picIdgName,
    picPmoName: p.picPmoName,
    picPmName: p.picPmName,
    picUserContact: p.picUserContact,
    crName: p.crName,
    projectRefCode: p.projectRefCode,
    interconnection: p.interconnection,
    requiredSoftware: p.requiredSoftware,
    description: p.description,
    progressNote: p.progressNote,
    packageVersion: p.packageVersion,
    startDate: toIsoDate(p.startDate),
    endDate: toIsoDate(p.endDate),
    targetGoLiveDate: toIsoDate(p.targetGoLiveDate),
    goLiveDate: toIsoDate(p.goLiveDate),
    overallProgress: p.overallProgress,
    recommendedStatus: p.recommendedStatus,
    isUnregistered: p.isUnregistered,
    phases: p.timelines.map((tl) => ({
      id: tl.id,
      phase: tl.phase,
      startDate: toIsoDate(tl.startDate),
      endDate: toIsoDate(tl.endDate),
      progressPct: tl.progressPct,
      phaseStatus: tl.phaseStatus,
      timelineStatus: tl.timelineStatus,
      note: tl.note,
      isApplicable: tl.isApplicable,
      datesLocked: tl.datesLocked,
    })),
    tasks: p.tasks.map((t) => ({
      id: t.id,
      taskTitle: t.taskTitle,
      picName: t.pic?.fullName ?? null,
      status: t.status,
      priority: t.priority,
      progressPct: t.progressPct,
      startDate: toIsoDate(t.startDate),
      dueDate: toIsoDate(t.dueDate),
      isRebaselined: t.isRebaselined,
      scheduleWarning: t.scheduleWarning,
    })),
    robots: p.robots.map((r) => ({
      id: r.id,
      robotName: r.robotName,
      operationalStatus: r.operationalStatus,
      scheduleFrequency: r.scheduleFrequency,
      scheduleText: r.scheduleText,
      durationMinutes: r.durationMinutes,
      serverHostname: r.server?.hostname ?? null,
      serverIp: r.server?.ipAddress ?? null,
      runSlots: r.runSlots.map((s) => s.startMinute),
    })),
  }));

  return (
    <ProjectsWorkspace
      projects={rows}
      projectOptions={projectOptions}
      unitOptions={unitOptions}
      targetYearStats={targetYearStats}
      currentUser={currentUser}
      pics={pics.map((p) => ({
        id: p.id,
        fullName: p.fullName,
        team: p.team,
      }))}
    />
  );
}

export default function ProjectsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <Suspense
      fallback={
        <div className="py-12 text-center text-xs text-muted-foreground">
          Loading Manage Usecase...
        </div>
      }
    >
      <ProjectsContent searchParams={searchParams} />
    </Suspense>
  );
}
