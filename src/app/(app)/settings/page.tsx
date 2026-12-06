import { Suspense } from "react";
import { connection } from "next/server";
import { SettingsWorkspace } from "@/components/settings/settings-workspace";
import { getSyncAndSettingsData } from "@/server/services/queries";

async function SettingsContent() {
  await connection();
  const { phaseWeights, capacityTiers, pics, projectsWithAliases } =
    await getSyncAndSettingsData();

  return (
    <SettingsWorkspace
      initialWeights={phaseWeights}
      initialTiers={capacityTiers}
      pics={pics.map((p) => ({
        id: p.id,
        fullName: p.fullName,
        team: p.team,
        aliases: p.aliases.map((a) => ({ id: a.id, alias: a.alias })),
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
