import { Suspense } from "react";
import { connection } from "next/server";
import { TimelineWorkspace } from "@/components/timeline/timeline-workspace";
import { parseGlobalFilters } from "@/lib/filters";
import { enforceRouteAccess } from "@/lib/rbac-server";
import { getTimelineData } from "@/server/services/queries";

async function TimelineContent({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  await enforceRouteAccess("/timeline");
  const filters = parseGlobalFilters(await searchParams);
  const data = await getTimelineData(filters);

  return (
    <TimelineWorkspace
      rangeStart={data.rangeStart}
      rangeEnd={data.rangeEnd}
      todayIso={data.todayIso}
      lanes={data.lanes}
    />
  );
}

export default function TimelinePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <Suspense
      fallback={
        <div className="py-12 text-center text-xs text-muted-foreground">
          Loading PIC Timeline &amp; Capacity...
        </div>
      }
    >
      <TimelineContent searchParams={searchParams} />
    </Suspense>
  );
}
