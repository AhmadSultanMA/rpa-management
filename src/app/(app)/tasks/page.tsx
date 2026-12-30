import { Suspense } from "react";
import { connection } from "next/server";
import {
  TaskRowDto,
  TasksWorkspace,
} from "@/components/tasks/tasks-workspace";
import { enforceRouteAccess } from "@/lib/rbac-server";
import { toIsoDate } from "@/server/excel/normalize/dates";
import { getTasksData } from "@/server/services/queries";

async function TasksContent() {
  await connection();
  await enforceRouteAccess("/tasks");
  const { tasks, projects } = await getTasksData({});

  const rows: TaskRowDto[] = tasks.map((t) => ({
    id: t.id,
    taskTitle: t.taskTitle,
    projectId: t.project.id,
    projectCode: t.project.projectCode,
    projectName: t.project.projectName,
    picId: t.project.leadPicId ?? t.pic?.id ?? null,
    picName: t.project.leadPic?.fullName ?? t.pic?.fullName ?? null,
    baselinePicName: t.baselinePic?.fullName ?? null,
    priority: t.priority,
    status: t.status,
    startDate: toIsoDate(t.startDate),
    dueDate: toIsoDate(t.dueDate),
    baselineStart: toIsoDate(t.baselineStart),
    baselineEnd: toIsoDate(t.baselineEnd),
    isRebaselined: t.isRebaselined,
    lastActivity: t.lastActivity,
    blockerNotes: t.blockerNotes,
    scheduleWarning: t.scheduleWarning,
    origin: t.origin,
  }));

  return (
    <TasksWorkspace
      tasks={rows}
      projects={projects.map((p) => ({
        id: p.id,
        projectCode: p.projectCode,
        projectName: p.projectName,
        leadPicId: p.leadPicId,
        leadPicName: p.leadPic?.fullName ?? null,
      }))}
    />
  );
}

export default function TasksPage() {
  return (
    <Suspense
      fallback={
        <div className="py-12 text-center text-xs text-muted-foreground">
          Loading PIC Workspace...
        </div>
      }
    >
      <TasksContent />
    </Suspense>
  );
}
