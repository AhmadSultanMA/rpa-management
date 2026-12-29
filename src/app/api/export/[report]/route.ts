import { connection } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { parseGlobalFilters } from "@/lib/filters";
import { prisma } from "@/lib/prisma";
import { isRouteAllowedForRole } from "@/lib/rbac";
import { todayUtc, toIsoDate } from "@/server/excel/normalize/dates";
import {
  buildComplianceReportData,
  renderComplianceMarkdown,
} from "@/server/export/compliance-report";
import {
  generateFleetScheduleWorkbook,
  generateFleetUtilizationWorkbook,
} from "@/server/export/fleet-reports";
import {
  buildUsecaseReviewRows,
  generateUsecaseReviewWorkbook,
} from "@/server/export/usecase-review";
import {
  buildWeeklyDigestData,
  renderWeeklyDigestMarkdown,
} from "@/server/export/weekly-digest";
import { generateFullWorkbookSnapshot } from "@/server/export/workbook-export";
import { getFleetReportsData } from "@/server/services/queries";

export async function GET(
  request: Request,
  context: { params: Promise<{ report: string }> },
) {
  await connection();
  const { report } = await context.params;
  const user = await getCurrentUser();
  if (!user) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isRouteAllowedForRole(user.role, `/api/export/${report}`)) {
    return Response.json(
      { error: "Forbidden: insufficient role permissions" },
      { status: 403 },
    );
  }
  const today = todayUtc();
  const dateSlug = toIsoDate(today) ?? "snapshot";

  if (report === "workbook") {
    const buffer = await generateFullWorkbookSnapshot(prisma, today);
    return new Response(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="rpa-management-snapshot-${dateSlug}.xlsx"`,
        "Cache-Control": "no-store",
      },
    });
  }

  if (report === "weekly-digest") {
    const data = await buildWeeklyDigestData(prisma, today);
    const md = renderWeeklyDigestMarkdown(data);
    return new Response(md, {
      status: 200,
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": `attachment; filename="rpa-weekly-digest-${dateSlug}.md"`,
        "Cache-Control": "no-store",
      },
    });
  }

  if (report === "compliance") {
    const data = await buildComplianceReportData(prisma, today);
    const md = renderComplianceMarkdown(data);
    return new Response(md, {
      status: 200,
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": `attachment; filename="rpa-infra-compliance-${dateSlug}.md"`,
        "Cache-Control": "no-store",
      },
    });
  }

  if (report === "usecase-review") {
    const url = new URL(request.url);
    const idsParam = url.searchParams.get("ids") ?? "";
    const ids = idsParam
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const rawParams: Record<string, string | undefined> = {};
    for (const [k, v] of url.searchParams.entries()) {
      rawParams[k] = v;
    }
    const filters = parseGlobalFilters(rawParams);
    const excludeRetired = url.searchParams.get("showRetired") === "0";
    const rows = await buildUsecaseReviewRows(prisma, {
      filters,
      ids,
      excludeRetired,
    });
    const buffer = generateUsecaseReviewWorkbook(rows);
    return new Response(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="rpa-usecase-review-${dateSlug}.xlsx"`,
        "Cache-Control": "no-store",
      },
    });
  }

  if (report === "fleet-utilization" || report === "fleet-schedule") {
    const url = new URL(request.url);
    const rawParams: Record<string, string | undefined> = {};
    for (const [k, v] of url.searchParams.entries()) {
      rawParams[k] = v;
    }
    const filters = parseGlobalFilters(rawParams);
    const role = url.searchParams.get("role") ?? undefined;
    const data = await getFleetReportsData({ ...filters, role });
    const buffer =
      report === "fleet-utilization"
        ? generateFleetUtilizationWorkbook(data)
        : generateFleetScheduleWorkbook(data);
    const filename =
      report === "fleet-utilization"
        ? `rpa-utilisasi-fleet-${dateSlug}.xlsx`
        : `rpa-automation-schedule-${dateSlug}.xlsx`;
    return new Response(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  }

  return Response.json(
    { error: `Unknown export report "${report}". Valid: workbook, weekly-digest, compliance, usecase-review, fleet-utilization, fleet-schedule` },
    { status: 404 },
  );
}
