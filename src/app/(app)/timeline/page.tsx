import { Suspense } from "react";
import { connection } from "next/server";
import { TimelineWorkspace } from "@/components/timeline/timeline-workspace";
import { enforceRouteAccess } from "@/lib/rbac-server";
import { getTimelineData } from "@/server/services/queries";

async function TimelineContent() {
  await connection();
  await enforceRouteAccess("/timeline");
  const data = await getTimelineData({});

  return (
    <TimelineWorkspace
      rangeStart={data.rangeStart}
      rangeEnd={data.rangeEnd}
      todayIso={data.todayIso}
      lanes={data.lanes}
    />
  );
}

export default function TimelinePage() {
  return (
    <Suspense
      fallback={
        <div className="py-12 text-center text-xs text-muted-foreground">
          Loading PIC Timeline &amp; Capacity...
        </div>
      }
    >
      <TimelineContent />
    </Suspense>
  );
}
