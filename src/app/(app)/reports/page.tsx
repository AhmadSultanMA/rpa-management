import { Suspense } from "react";
import { connection } from "next/server";
import { ReportsWorkspace } from "@/components/reports/reports-workspace";
import { parseGlobalFilters } from "@/lib/filters";
import { enforceRouteAccess } from "@/lib/rbac-server";
import { getFleetReportsData } from "@/server/services/queries";

async function ReportsContent({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  await enforceRouteAccess("/reports");
  const sp = await searchParams;
  const filters = parseGlobalFilters(sp);
  const role = typeof sp.role === "string" ? sp.role : undefined;
  const data = await getFleetReportsData({ ...filters, role });

  return <ReportsWorkspace data={data} />;
}

export default function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <Suspense
      fallback={
        <div className="py-12 text-center text-xs text-muted-foreground">
          Loading RPA Fleet Reports...
        </div>
      }
    >
      <ReportsContent searchParams={searchParams} />
    </Suspense>
  );
}
