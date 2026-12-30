"use client";

import { useState, useTransition } from "react";
import { PhaseType, PicRole, PicTeam } from "@prisma/client";
import { PlusIcon, SaveIcon, XIcon } from "lucide-react";
import { toast } from "sonner";
import {
  PicDirectory,
  PicDirectoryItemDto,
} from "@/components/settings/pic-directory";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PHASE_LABELS } from "@/lib/tokens";
import {
  addPicAliasAction,
  addProjectAliasAction,
  deletePicAliasAction,
  deleteProjectAliasAction,
  updateCapacityTiersAction,
  updatePhaseWeightsAction,
} from "@/server/actions/sync-actions";
import type { CapacityTier } from "@/server/domain/capacity-guard/capacity";

export function SettingsWorkspace({
  initialWeights,
  initialTiers,
  pics,
  projectsWithAliases,
}: {
  initialWeights: Record<PhaseType, number>;
  initialTiers: CapacityTier[];
  pics: Array<{
    id: string;
    fullName: string;
    email: string | null;
    role: PicRole;
    team: PicTeam;
    isActive: boolean;
    aliases: Array<{ id: string; alias: string }>;
    counts: {
      tasks: number;
      baselineTasks: number;
      ledProjects: number;
      timelines: number;
      servers: number;
    };
  }>;
  projectsWithAliases: Array<{
    id: string;
    projectCode: string;
    projectName: string;
    aliases: Array<{ id: string; alias: string }>;
  }>;
}) {
  const [weights, setWeights] = useState(initialWeights);
  const [tiers, setTiers] = useState(initialTiers);
  const [selectedPicId, setSelectedPicId] = useState(pics[0]?.id ?? "");
  const [newPicAlias, setNewPicAlias] = useState("");
  const [selectedProjId, setSelectedProjId] = useState(
    projectsWithAliases[0]?.id ?? "",
  );
  const [newProjAlias, setNewProjAlias] = useState("");
  const [isPending, startTransition] = useTransition();

  const totalWeight = Object.values(weights).reduce(
    (s, n) => s + Number(n || 0),
    0,
  );

  const picDirectoryItems: PicDirectoryItemDto[] = pics.map((p) => ({
    id: p.id,
    fullName: p.fullName,
    email: p.email,
    role: p.role,
    team: p.team,
    isActive: p.isActive,
    aliasesCount: p.aliases.length,
    counts: p.counts,
  }));

  return (
    <div className="space-y-4">
      <Tabs defaultValue="pics" className="w-full gap-0">
        <div className="sticky -top-4 z-10 -mx-4 -mt-4 space-y-2.5 border-b bg-background px-4 py-3 md:-top-6 md:-mx-6 md:-mt-6 md:px-6">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">
              PIC Directory, Governance &amp; Alias Dictionaries
            </h1>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
              Manage canonical PIC profiles, SDLC phase roll-up weights, server RAM capacity tiers, and Excel alias mappings
            </p>
          </div>

          <TabsList>
            <TabsTrigger value="pics">PIC Directory ({pics.length})</TabsTrigger>
            <TabsTrigger value="aliases">Alias Dictionaries</TabsTrigger>
            <TabsTrigger value="thresholds">
              Weights &amp; Capacity Tiers
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="pics" className="pt-3">
          <PicDirectory pics={picDirectoryItems} />
        </TabsContent>

        <TabsContent value="aliases" className="pt-3">
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-semibold">
                  PIC Alias Dictionary ({pics.length} Canonical PICs)
                </CardTitle>
                <CardDescription className="text-xs">
                  Maps shorthand/typo names across sheets (e.g. &quot;Andhin&quot;, &quot;Pak Untung&quot;, &quot;Faiq&quot;) to canonical PIC records
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!newPicAlias.trim()) return;
                    startTransition(async () => {
                      const res = await addPicAliasAction(
                        selectedPicId,
                        newPicAlias,
                      );
                      if (!res.ok)
                        toast.error(res.error ?? "Could not add alias");
                      else {
                        setNewPicAlias("");
                        toast.success("PIC alias added");
                      }
                    });
                  }}
                  className="flex gap-2"
                >
                  <select
                    value={selectedPicId}
                    onChange={(e) => setSelectedPicId(e.target.value)}
                    className="h-8 rounded-lg border bg-background px-2 text-xs"
                  >
                    {pics.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.fullName} {!p.isActive ? "(Inactive)" : ""}
                      </option>
                    ))}
                  </select>
                  <Input
                    value={newPicAlias}
                    onChange={(e) => setNewPicAlias(e.target.value)}
                    placeholder="New alias / nickname..."
                    className="h-8 flex-1 text-xs"
                  />
                  <Button type="submit" size="sm" disabled={isPending}>
                    <PlusIcon className="size-3.5" /> Add
                  </Button>
                </form>

                <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
                  {pics.map((p) => (
                    <div key={p.id} className="rounded-lg border p-2">
                      <div className="font-semibold">
                        {p.fullName}{" "}
                        <span className="font-normal text-muted-foreground">
                          ({p.team}
                          {!p.isActive ? " • Inactive" : ""})
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {p.aliases.map((a) => (
                          <span
                            key={a.id}
                            className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 font-mono text-[10px]"
                          >
                            {a.alias}
                            <button
                              type="button"
                              onClick={() => {
                                startTransition(async () => {
                                  await deletePicAliasAction(a.id);
                                });
                              }}
                              aria-label={`Remove alias ${a.alias}`}
                              className="hover:text-rose-600"
                            >
                              <XIcon className="size-2.5" />
                            </button>
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-semibold">
                  Project Alias Dictionary
                </CardTitle>
                <CardDescription className="text-xs">
                  Resolves naming variations between Manage RPA, To Do List RPA &amp; Ongoing Timeline
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!newProjAlias.trim()) return;
                    startTransition(async () => {
                      const res = await addProjectAliasAction(
                        selectedProjId,
                        newProjAlias,
                      );
                      if (!res.ok)
                        toast.error(res.error ?? "Could not add alias");
                      else {
                        setNewProjAlias("");
                        toast.success("Project alias added");
                      }
                    });
                  }}
                  className="flex gap-2"
                >
                  <select
                    value={selectedProjId}
                    onChange={(e) => setSelectedProjId(e.target.value)}
                    className="h-8 max-w-52 rounded-lg border bg-background px-2 text-xs"
                  >
                    {projectsWithAliases.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.projectCode} — {p.projectName}
                      </option>
                    ))}
                  </select>
                  <Input
                    value={newProjAlias}
                    onChange={(e) => setNewProjAlias(e.target.value)}
                    placeholder="Alternate sheet title..."
                    className="h-8 flex-1 text-xs"
                  />
                  <Button type="submit" size="sm" disabled={isPending}>
                    <PlusIcon className="size-3.5" /> Add
                  </Button>
                </form>

                <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
                  {projectsWithAliases
                    .filter((p) => p.aliases.length > 0)
                    .map((p) => (
                      <div key={p.id} className="rounded-lg border p-2">
                        <div className="font-medium">
                          <span className="font-mono text-muted-foreground">
                            {p.projectCode}
                          </span>{" "}
                          {p.projectName}
                        </div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {p.aliases.map((a) => (
                            <span
                              key={a.id}
                              className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 font-mono text-[10px]"
                            >
                              {a.alias}
                              <button
                                type="button"
                                onClick={() => {
                                  startTransition(async () => {
                                    await deleteProjectAliasAction(a.id);
                                  });
                                }}
                                aria-label={`Remove alias ${a.alias}`}
                                className="hover:text-rose-600"
                              >
                                <XIcon className="size-2.5" />
                              </button>
                            </span>
                          ))}
                        </div>
                      </div>
                    ))}
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="thresholds" className="pt-3">
          <div className="grid gap-4 lg:grid-cols-2">
            {/* Phase Weights (Decision #5) */}
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-semibold">
                  SDLC Phase Progress Weights (Total: {totalWeight}%)
                </CardTitle>
                <CardDescription className="text-xs">
                  Default: DEV 40% • TMP 5% • SIT &amp; UAT 30% • RCB 15% • Go-Live 10% (auto-normalized when TMP is not applicable)
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                {(Object.keys(PHASE_LABELS) as PhaseType[]).map((ph) => (
                  <div
                    key={ph}
                    className="flex items-center justify-between gap-3"
                  >
                    <span className="font-medium">{PHASE_LABELS[ph]}</span>
                    <Input
                      type="number"
                      min={0}
                      max={100}
                      value={weights[ph]}
                      onChange={(e) =>
                        setWeights((prev) => ({
                          ...prev,
                          [ph]: Number(e.target.value),
                        }))
                      }
                      className="h-8 w-24 text-right font-mono text-xs tabular-nums"
                    />
                  </div>
                ))}
                <Button
                  size="sm"
                  disabled={isPending}
                  onClick={() => {
                    startTransition(async () => {
                      const res = await updatePhaseWeightsAction(weights);
                      if (!res.ok)
                        toast.error(res.error ?? "Failed to save weights");
                      else toast.success("Phase weights saved");
                    });
                  }}
                >
                  <SaveIcon className="size-3.5" /> Save Phase Weights
                </Button>
              </CardContent>
            </Card>

            {/* Server RAM Capacity Tiers (Decision #4) */}
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-semibold">
                  Server RAM Capacity Guard Tiers
                </CardTitle>
                <CardDescription className="text-xs">
                  Maximum scheduled active bot jobs per day allowed by server RAM size
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2.5 text-xs">
                {tiers.map((tier, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between gap-2 rounded border p-2"
                  >
                    <span className="font-medium">
                      {tier.maxRamGb === null
                        ? "Above highest tier (>24 GB)"
                        : `RAM ≤ ${tier.maxRamGb} GB`}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span className="text-muted-foreground">
                        Max jobs/day:
                      </span>
                      <Input
                        type="number"
                        min={1}
                        max={50}
                        value={tier.maxActiveJobsPerDay}
                        onChange={(e) =>
                          setTiers((prev) =>
                            prev.map((t, i) =>
                              i === idx
                                ? {
                                    ...t,
                                    maxActiveJobsPerDay: Number(e.target.value),
                                  }
                                : t,
                            ),
                          )
                        }
                        className="h-7 w-20 text-right font-mono text-xs tabular-nums"
                      />
                    </div>
                  </div>
                ))}
                <Button
                  size="sm"
                  disabled={isPending}
                  onClick={() => {
                    startTransition(async () => {
                      const res = await updateCapacityTiersAction(tiers);
                      if (!res.ok)
                        toast.error(res.error ?? "Failed to save tiers");
                      else toast.success("Capacity tiers updated");
                    });
                  }}
                >
                  <SaveIcon className="size-3.5" /> Save Capacity Tiers
                </Button>
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
