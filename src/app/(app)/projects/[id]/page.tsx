import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import {
  ProjectDetailDto,
  ProjectDetailWorkspace,
} from "@/components/projects/project-detail-workspace";
import { getCurrentUser } from "@/lib/auth";
import { toIsoDate } from "@/server/excel/normalize/dates";
import { getProjectDetailData } from "@/server/services/queries";

async function ProjectDetailContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await connection();
  const { id } = await params;
  const [data, currentUser] = await Promise.all([
    getProjectDetailData(id),
    getCurrentUser(),
  ]);
  if (!data) notFound();

  const { project, pics, todayIso } = data;
  const dto: ProjectDetailDto = {
    id: project.id,
    projectCode: project.projectCode,
    projectName: project.projectName,
    businessUnit: project.businessUnit,
    lifecycleStatus: project.lifecycleStatus,
    priority: project.priority,
    leadPicId: project.leadPicId,
    leadPicName: project.leadPic?.fullName ?? null,
    productOwnerUnit: project.productOwnerUnit,
    picUserName: project.picUserName,
    picUserContact: project.picUserContact,
    picIdgName: project.picIdgName,
    picPmoName: project.picPmoName,
    picPmName: project.picPmName,
    crName: project.crName,
    crDate: toIsoDate(project.crDate),
    projectRefCode: project.projectRefCode,
    projectRefRaw: project.projectRefRaw,
    interconnection: project.interconnection,
    requiredSoftware: project.requiredSoftware,
    description: project.description,
    progressNote: project.progressNote,
    costEfficiencyBefore: project.costEfficiencyBefore,
    costEfficiencyAfter: project.costEfficiencyAfter,
    productivityBefore: project.productivityBefore,
    productivityAfter: project.productivityAfter,
    processBefore: project.processBefore,
    processAfter: project.processAfter,
    qualityRiskBefore: project.qualityRiskBefore,
    qualityRiskAfter: project.qualityRiskAfter,
    packageVersion: project.packageVersion,
    startDate: toIsoDate(project.startDate),
    endDate: toIsoDate(project.endDate),
    targetGoLiveDate: toIsoDate(project.targetGoLiveDate),
    goLiveDate: toIsoDate(project.goLiveDate),
    overallProgress: project.overallProgress,
    recommendedStatus: project.recommendedStatus,
    isUnregistered: project.isUnregistered,
    references: project.references.map((ref) => ({
      id: ref.id,
      folderName: ref.folderName,
      folderUrl: ref.folderUrl,
      sortOrder: ref.sortOrder,
    })),
    interconnections: project.interconnections.map((ic) => ({
      id: ic.id,
      connectionName: ic.connectionName,
      ipAddress: ic.ipAddress,
      sortOrder: ic.sortOrder,
    })),
    phases: project.timelines.map((tl) => ({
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
    tasks: project.tasks.map((t) => ({
      id: t.id,
      taskTitle: t.taskTitle,
      picId: t.picId,
      picName: t.pic?.fullName ?? project.leadPic?.fullName ?? null,
      baselinePicName: t.baselinePic?.fullName ?? null,
      priority: t.priority,
      stage: t.stage,
      status: t.status,
      startDate: toIsoDate(t.startDate),
      dueDate: toIsoDate(t.dueDate),
      baselineStart: toIsoDate(t.baselineStart),
      baselineEnd: toIsoDate(t.baselineEnd),
      isRebaselined: t.isRebaselined,
      progressPct: t.progressPct,
      blockerNotes: t.blockerNotes,
      lastActivity: t.lastActivity,
      scheduleWarning: t.scheduleWarning,
      origin: t.origin,
      timelineId: t.timeline?.id ?? null,
      phaseName: t.timeline?.phase ?? null,
      phaseEndDate: toIsoDate(t.timeline?.endDate),
    })),
    robots: project.robots.map((r) => ({
      id: r.id,
      robotName: r.robotName,
      operationalStatus: r.operationalStatus,
      scheduleFrequency: r.scheduleFrequency,
      scheduleText: r.scheduleText,
      durationMinutes: r.durationMinutes,
      serverHostname: r.server?.hostname ?? null,
      serverIp: r.server?.ipAddress ?? null,
      licenseCode: r.license?.licenseCode ?? null,
      runSlots: r.runSlots.map((s) => s.startMinute),
    })),
  };

  return (
    <ProjectDetailWorkspace
      project={dto}
      currentUser={currentUser}
      pics={pics.map((p) => ({
        id: p.id,
        fullName: p.fullName,
        team: p.team,
        role: p.role,
      }))}
      todayIso={todayIso}
    />
  );
}

export default function ProjectDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="py-12 text-center text-xs text-muted-foreground">
          Loading Project Detail Workspace...
        </div>
      }
    >
      <ProjectDetailContent params={params} />
    </Suspense>
  );
}
