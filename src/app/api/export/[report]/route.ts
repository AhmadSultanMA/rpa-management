import { connection } from "next/server";
import { prisma } from "@/lib/prisma";
import { todayUtc, toIsoDate } from "@/server/excel/normalize/dates";
import {
  buildComplianceReportData,
  renderComplianceMarkdown,
} from "@/server/export/compliance-report";
import {
  buildWeeklyDigestData,
  renderWeeklyDigestMarkdown,
} from "@/server/export/weekly-digest";
import { generateFullWorkbookSnapshot } from "@/server/export/workbook-export";

export async function GET(
  _request: Request,
  context: { params: Promise<{ report: string }> },
) {
  await connection();
  const { report } = await context.params;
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

  return Response.json(
    { error: `Unknown export report "${report}". Valid: workbook, weekly-digest, compliance` },
    { status: 404 },
  );
}
