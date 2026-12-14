import { Suspense } from "react";
import { connection } from "next/server";
import { SettingsWorkspace } from "@/components/settings/settings-workspace";
import { enforceRouteAccess } from "@/lib/rbac-server";
import { getSyncAndSettingsData } from "@/server/services/queries";

async function SettingsContent() {
  await connection();
  await enforceRouteAccess("/settings");
  const { phaseWeights, capacityTiers, pics, projectsWithAliases } =
    await getSyncAndSettingsData();

  return (
    <SettingsWorkspace
      initialWeights={phaseWeights}
      initialTiers={capacityTiers}
      pics={pics.map((p) => ({
        id: p.id,
        fullName: p.fullName,
        email: p.email,
        role: p.role,
        team: p.team,
        isActive: p.isActive,
        aliases: p.aliases.map((a) => ({ id: a.id, alias: a.alias })),
        counts: {
          tasks: p._count.tasks,
          baselineTasks: p._count.baselineTasks,
          ledProjects: p._count.ledProjects,
          timelines: p._count.timelines,
          servers: p._count.servers,
        },
      }))}
      projectsWithAliases={projectsWithAliases}
    />
  );
}

export default function SettingsPage() {
  return (
    <Suspense
      fallback={
        <div className="py-12 text-center text-xs text-muted-foreground">
          Loading Governance Settings...
        </div>
      }
    >
      <SettingsContent />
    </Suspense>
  );
}
