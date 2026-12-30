"use client";

import { useEffect, useRef } from "react";
import { LifecycleStatus } from "@prisma/client";
import { CalendarIcon, RotateCcwIcon, SearchIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LIFECYCLE_META } from "@/lib/tokens";

export interface UsecaseProjectOptionDto {
  id: string;
  projectCode: string;
  projectName: string;
}

export interface TargetYearStatsDto {
  total: number;
  options: Array<{ year: string; count: number }>;
  noTargetCount: number;
}

export function UsecaseFilterBar({
  q,
  projectFilter,
  statusFilter,
  unitFilter,
  targetYear,
  projectOptions,
  unitOptions,
  targetYearStats,
  hasActiveFilter,
  onFilterChange,
  onReset,
}: {
  q: string;
  projectFilter: string;
  statusFilter: LifecycleStatus | "";
  unitFilter: string;
  targetYear: string;
  projectOptions: UsecaseProjectOptionDto[];
  unitOptions: string[];
  targetYearStats: TargetYearStatsDto;
  hasActiveFilter: boolean;
  onFilterChange: (
    overrides: Partial<{
      q: string;
      project: string;
      status: string;
      unit: string;
      targetYear: string;
    }>,
  ) => void;
  onReset: () => void;
}) {
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    };
  }, []);

  const commitSearch = (nextVal: string) => {
    if (searchTimerRef.current) {
      clearTimeout(searchTimerRef.current);
      searchTimerRef.current = null;
    }
    if (nextVal !== q) {
      onFilterChange({ q: nextVal });
    }
  };

  const selectCls =
    "h-8 rounded-lg border border-input bg-background px-2 text-xs text-foreground outline-none focus:border-ring";

  return (
    <div className="z-20 flex shrink-0 flex-wrap items-center gap-2 border-b bg-background px-4 py-2 print:hidden">
      {/* 1. Search input */}
      <div className="relative min-w-44 flex-1 sm:max-w-60">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          defaultValue={q}
          key={`q-${q}`}
          placeholder="Search Project"
          onChange={(e) => {
            const val = e.target.value;
            if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
            if (val === "" && q !== "") {
              commitSearch("");
              return;
            }
            searchTimerRef.current = setTimeout(() => {
              if (val.trim() !== q) {
                onFilterChange({ q: val.trim() });
              }
            }, 250);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              commitSearch((e.target as HTMLInputElement).value.trim());
            }
          }}
          onBlur={(e) => {
            commitSearch(e.target.value.trim());
          }}
          className="h-8 pl-8 text-xs"
        />
      </div>

      {/* 2. All Projects (N) */}
      <select
        aria-label="Filter by Project"
        value={projectFilter}
        onChange={(e) => onFilterChange({ project: e.target.value })}
        className={`${selectCls} max-w-52`}
      >
        <option value="">All Projects ({projectOptions.length})</option>
        {projectOptions.map((p) => (
          <option key={p.id} value={p.id}>
            {p.projectCode} — {p.projectName}
          </option>
        ))}
        {projectFilter &&
          !projectOptions.some((p) => p.id === projectFilter) && (
            <option value={projectFilter}>Selected Project</option>
          )}
      </select>

      {/* 3. All Statuses */}
      <select
        aria-label="Filter by Lifecycle Status"
        value={statusFilter}
        onChange={(e) => onFilterChange({ status: e.target.value })}
        className={selectCls}
      >
        <option value="">All Statuses</option>
        {(Object.keys(LIFECYCLE_META) as LifecycleStatus[]).map((st) => (
          <option key={st} value={st}>
            {LIFECYCLE_META[st].label}
          </option>
        ))}
      </select>

      {/* 4. All Units */}
      <select
        aria-label="Filter by Business Unit"
        value={unitFilter}
        onChange={(e) => onFilterChange({ unit: e.target.value })}
        className={selectCls}
      >
        <option value="">All Units</option>
        {unitOptions.map((u) => (
          <option key={u} value={u}>
            {u}
          </option>
        ))}
        {unitFilter && !unitOptions.includes(unitFilter) && (
          <option value={unitFilter}>{unitFilter}</option>
        )}
      </select>

      {/* 5. Target Live: All Years (N) — strictly from Project.targetGoLiveDate */}
      <div className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-input bg-background px-2 text-xs text-foreground focus-within:border-ring">
        <CalendarIcon className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="text-muted-foreground">Target Live:</span>
        <select
          aria-label="Filter by Target Live year"
          value={targetYear}
          onChange={(e) => onFilterChange({ targetYear: e.target.value })}
          className="bg-transparent text-xs text-foreground outline-none"
        >
          <option value="">All Years ({targetYearStats.total})</option>
          {targetYearStats.options.map((opt) => (
            <option key={opt.year} value={opt.year}>
              {opt.year} ({opt.count})
            </option>
          ))}
          {targetYear &&
            targetYear !== "none" &&
            !targetYearStats.options.some((o) => o.year === targetYear) && (
              <option value={targetYear}>{targetYear} (0)</option>
            )}
          <option value="none">
            Tanpa Target ({targetYearStats.noTargetCount})
          </option>
        </select>
      </div>

      {/* 6. Reset button (shown only when at least 1 local filter is active) */}
      {hasActiveFilter && (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={() => {
            if (searchTimerRef.current) {
              clearTimeout(searchTimerRef.current);
              searchTimerRef.current = null;
            }
            onReset();
          }}
        >
          <RotateCcwIcon className="size-3" />
          Reset
        </Button>
      )}
    </div>
  );
}
