import { Suspense } from "react";
import { connection } from "next/server";
import {
  TaskRowDto,
  TasksWorkspace,
} from "@/components/tasks/tasks-workspace";
import { parseGlobalFilters } from "@/lib/filters";
import { toIsoDate } from "@/server/excel/normalize/dates";
import { getTasksData } from "@/server/services/queries";

async function TasksContent({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const filters = parseGlobalFilters(await searchParams);
  const { tasks, projects, pics } = await getTasksData(filters);

  const rows: TaskRowDto[] = tasks.map((t) => ({
    id: t.id,
    taskTitle: t.taskTitle,
    projectId: t.project.id,
    projectCode: t.project.projectCode,
    projectName: t.project.projectName,
    picId: t.pic?.id ?? null,
    picName: t.pic?.fullName ?? null,
    baselinePicName: t.baselinePic?.fullName ?? null,
    priority: t.priority,
    status: t.status,
    startDate: toIsoDate(t.startDate),
    dueDate: toIsoDate(t.dueDate),
    baselineStart: toIsoDate(t.baselineStart),
    baselineEnd: toIsoDate(t.baselineEnd),
    isRebaselined: t.isRebaselined,
    progressPct: t.progressPct,
    lastActivity: t.lastActivity,
    blockerNotes: t.blockerNotes,
    scheduleWarning: t.scheduleWarning,
    origin: t.origin,
  }));

  return (
    <TasksWorkspace
      tasks={rows}
      projects={projects}
      pics={pics.map((p) => ({
        id: p.id,
        fullName: p.fullName,
        team: p.team,
      }))}
    />
  );
}

export default function TasksPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <Suspense
      fallback={
        <div className="py-12 text-center text-xs text-muted-foreground">
          Loading PIC Workspace...
        </div>
      }
    >
      <TasksContent searchParams={searchParams} />
    </Suspense>
  );
}
