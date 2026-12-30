import { Environment, LifecycleStatus } from "@prisma/client";

export interface GlobalFilters {
  q?: string;
  project?: string; // projectId
  pic?: string;     // picId
  env?: Environment;
  status?: LifecycleStatus;
  unit?: string;
}

/**
 * Isolated local filters strictly for Manage Usecase (/projects),
 * Unified Review PDF (/reports/print/usecase-review), and Usecase Excel Export (/api/export/usecase-review).
 * Ignores legacy/cross-page params such as pic, env, and goLiveYear.
 */
export interface UsecaseFilters {
  q?: string;
  project?: string; // projectId
  status?: LifecycleStatus;
  unit?: string;
  targetYear?: string; // "YYYY" or "none" (strictly Project.targetGoLiveDate UTC)
  showRetired?: boolean; // default true; false when showRetired === "0" or "false"
}

const VALID_ENVS = new Set<string>(Object.values(Environment));
const VALID_STATUSES = new Set<string>(Object.values(LifecycleStatus));

function firstParam(v: string | string[] | undefined): string | undefined {
  const val = Array.isArray(v) ? v[0] : v;
  return val && val !== "ALL" && val.trim() !== "" ? val.trim() : undefined;
}

export function parseGlobalFilters(
  raw: Record<string, string | string[] | undefined>,
): GlobalFilters {
  const envRaw = firstParam(raw.env);
  const statusRaw = firstParam(raw.status);

  return {
    q: firstParam(raw.q),
    project: firstParam(raw.project),
    pic: firstParam(raw.pic),
    env: envRaw && VALID_ENVS.has(envRaw) ? (envRaw as Environment) : undefined,
    status:
      statusRaw && VALID_STATUSES.has(statusRaw)
        ? (statusRaw as LifecycleStatus)
        : undefined,
    unit: firstParam(raw.unit),
  };
}

export function buildFilterQueryString(filters: GlobalFilters): string {
  const sp = new URLSearchParams();
  if (filters.q) sp.set("q", filters.q);
  if (filters.project) sp.set("project", filters.project);
  if (filters.pic) sp.set("pic", filters.pic);
  if (filters.env) sp.set("env", filters.env);
  if (filters.status) sp.set("status", filters.status);
  if (filters.unit) sp.set("unit", filters.unit);
  const s = sp.toString();
  return s ? `?${s}` : "";
}

export function parseUsecaseFilters(
  raw: Record<string, string | string[] | undefined>,
): UsecaseFilters {
  const statusRaw = firstParam(raw.status);
  const targetYearRaw = firstParam(raw.targetYear);
  const targetYear =
    targetYearRaw &&
    (targetYearRaw.toLowerCase() === "none" || /^\d{4}$/.test(targetYearRaw))
      ? targetYearRaw.toLowerCase()
      : undefined;

  const showRetiredRaw = firstParam(raw.showRetired)?.toLowerCase();
  const showRetired =
    showRetiredRaw === "0" || showRetiredRaw === "false" ? false : true;

  return {
    q: firstParam(raw.q) ?? firstParam(raw.search),
    project: firstParam(raw.project),
    status:
      statusRaw && VALID_STATUSES.has(statusRaw)
        ? (statusRaw as LifecycleStatus)
        : undefined,
    unit: firstParam(raw.unit),
    targetYear,
    showRetired,
  };
}
