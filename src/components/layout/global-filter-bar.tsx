"use client";

import { useMemo } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Environment, LifecycleStatus } from "@prisma/client";
import { FilterIcon, RotateCcwIcon, SearchIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CORE_ASP_PICS, ENV_LABELS, LIFECYCLE_META } from "@/lib/tokens";
import type { ShellPicOption } from "./top-navbar";

export interface ShellProjectOption {
  id: string;
  projectCode: string;
  projectName: string;
}

export function GlobalFilterBar({
  pics,
  projects,
  units,
}: {
  pics: ShellPicOption[];
  projects: ShellProjectOption[];
  units: string[];
}) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();

  const mainPics = useMemo(() => {
    const coreOrder = new Map<string, number>(
      CORE_ASP_PICS.map((name, idx) => [name.toLowerCase(), idx]),
    );
    return pics
      .filter((p) => coreOrder.has(p.fullName.toLowerCase()))
      .sort(
        (a, b) =>
          (coreOrder.get(a.fullName.toLowerCase()) ?? 99) -
          (coreOrder.get(b.fullName.toLowerCase()) ?? 99),
      );
  }, [pics]);

  // Hide cross-filter bar on Executive Dashboard (/), /sync, and /settings
  if (
    pathname === "/" ||
    pathname.startsWith("/sync") ||
    pathname.startsWith("/settings")
  ) {
    return null;
  }

  const q = searchParams.get("q") ?? "";
  const project = searchParams.get("project") ?? "";
  const pic = searchParams.get("pic") ?? "";
  const env = searchParams.get("env") ?? "";
  const status = searchParams.get("status") ?? "";
  const unit = searchParams.get("unit") ?? "";

  const hasActiveFilter = !!(q || project || pic || env || status || unit);

  const updateParam = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams.toString());
    if (!value || value === "ALL") {
      next.delete(key);
    } else {
      next.set(key, value);
    }
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  const resetAll = () => {
    router.replace(pathname, { scroll: false });
  };

  const selectCls =
    "h-8 rounded-lg border border-input bg-background px-2 text-xs text-foreground outline-none focus:border-ring";

  return (
    <div className="z-20 flex shrink-0 flex-wrap items-center gap-2 border-b bg-background px-4 py-2 print:hidden">
      <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <FilterIcon className="size-3.5" />
        <span className="hidden sm:inline">Cross-Filter:</span>
      </div>

      <div className="relative min-w-44 flex-1 sm:max-w-60">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          defaultValue={q}
          key={`q-${q}`}
          placeholder="Search project, task, IP..."
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              updateParam("q", (e.target as HTMLInputElement).value.trim());
            }
          }}
          onBlur={(e) => {
            if (e.target.value.trim() !== q) {
              updateParam("q", e.target.value.trim());
            }
          }}
          className="h-8 pl-8 text-xs"
        />
      </div>

      <select
        aria-label="Filter by Project"
        value={project}
        onChange={(e) => updateParam("project", e.target.value)}
        className={`${selectCls} max-w-52`}
      >
        <option value="">All Projects ({projects.length})</option>
        {projects.map((p) => (
          <option key={p.id} value={p.id}>
            {p.projectCode} — {p.projectName}
          </option>
        ))}
      </select>

      <select
        aria-label="Filter by PIC"
        value={pic}
        onChange={(e) => updateParam("pic", e.target.value)}
        className={`${selectCls} max-w-48`}
      >
        <option value="">All Main PICs ({mainPics.length})</option>
        {mainPics.map((p) => (
          <option key={p.id} value={p.id}>
            {p.fullName}
          </option>
        ))}
      </select>

      <select
        aria-label="Filter by Lifecycle Status"
        value={status}
        onChange={(e) => updateParam("status", e.target.value)}
        className={selectCls}
      >
        <option value="">All Statuses</option>
        {(Object.keys(LIFECYCLE_META) as LifecycleStatus[]).map((st) => (
          <option key={st} value={st}>
            {LIFECYCLE_META[st].label}
          </option>
        ))}
      </select>

      <select
        aria-label="Filter by Environment"
        value={env}
        onChange={(e) => updateParam("env", e.target.value)}
        className={selectCls}
      >
        <option value="">All Environments</option>
        {(Object.keys(ENV_LABELS) as Environment[]).map((ev) => (
          <option key={ev} value={ev}>
            {ENV_LABELS[ev]}
          </option>
        ))}
      </select>

      <select
        aria-label="Filter by Business Unit"
        value={unit}
        onChange={(e) => updateParam("unit", e.target.value)}
        className={selectCls}
      >
        <option value="">All Units</option>
        {units.map((u) => (
          <option key={u} value={u}>
            {u}
          </option>
        ))}
      </select>

      {hasActiveFilter && (
        <Button variant="ghost" size="xs" onClick={resetAll}>
          <RotateCcwIcon className="size-3" />
          Reset
        </Button>
      )}
    </div>
  );
}
