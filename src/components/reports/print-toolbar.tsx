"use client";

import Link from "next/link";
import { ArrowLeftIcon, DownloadIcon, PrinterIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

export function PrintToolbar({
  reportSlug,
  title,
  queryString = "",
  backHref = "/sync",
  backLabel = "Back to Sync & Reports",
}: {
  reportSlug:
    | "weekly-digest"
    | "compliance"
    | "usecase-review"
    | "fleet-utilization"
    | "fleet-schedule";
  title: string;
  queryString?: string;
  backHref?: string;
  backLabel?: string;
}) {
  const isExcelReport =
    reportSlug === "usecase-review" ||
    reportSlug === "fleet-utilization" ||
    reportSlug === "fleet-schedule";
  const exportHref = queryString
    ? `/api/export/${reportSlug}?${queryString}`
    : `/api/export/${reportSlug}`;

  return (
    <div className="print:hidden sticky top-0 z-20 flex flex-wrap items-center justify-between gap-2 border-b bg-background/95 px-6 py-3 backdrop-blur-xs">
      <div className="flex items-center gap-3">
        <Link
          href={backHref}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          <ArrowLeftIcon className="size-3.5" />
          {backLabel}
        </Link>
        <span className="text-xs font-semibold text-foreground">{title}</span>
      </div>

      <div className="flex items-center gap-2">
        <a
          href={exportHref}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium hover:bg-muted"
        >
          <DownloadIcon className="size-3.5" />
          {isExcelReport ? "Export Excel (.xlsx)" : "Download Markdown (.md)"}
        </a>
        <Button size="sm" onClick={() => window.print()}>
          <PrinterIcon className="size-3.5" />
          {isExcelReport ? "Export PDF" : "Print / Save as PDF"}
        </Button>
      </div>
    </div>
  );
}
