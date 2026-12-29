import { Environment, LifecycleStatus } from "@prisma/client";

export interface GlobalFilters {
  q?: string;
  project?: string; // projectId
  pic?: string;     // picId
  env?: Environment;
  status?: LifecycleStatus;
  unit?: string;
  goLiveYear?: string; // "YYYY" or "none" (Actual Go Live / Project.goLiveDate only)
}

const VALID_ENVS = new Set<string>(Object.values(Environment));
const VALID_STATUSES = new Set<string>(Object.values(LifecycleStatus));

export function parseGlobalFilters(
  raw: Record<string, string | string[] | undefined>,
): GlobalFilters {
  const first = (v: string | string[] | undefined): string | undefined => {
    const val = Array.isArray(v) ? v[0] : v;
    return val && val !== "ALL" && val.trim() !== "" ? val.trim() : undefined;
  };

  const envRaw = first(raw.env);
  const statusRaw = first(raw.status);
  const goLiveYearRaw = first(raw.goLiveYear);
  const goLiveYear =
    goLiveYearRaw &&
    (goLiveYearRaw.toLowerCase() === "none" || /^\d{4}$/.test(goLiveYearRaw))
      ? goLiveYearRaw.toLowerCase()
      : undefined;

  return {
    q: first(raw.q),
    project: first(raw.project),
    pic: first(raw.pic),
    env: envRaw && VALID_ENVS.has(envRaw) ? (envRaw as Environment) : undefined,
    status:
      statusRaw && VALID_STATUSES.has(statusRaw)
        ? (statusRaw as LifecycleStatus)
        : undefined,
    unit: first(raw.unit),
    goLiveYear,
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
  if (filters.goLiveYear) sp.set("goLiveYear", filters.goLiveYear);
  const s = sp.toString();
  return s ? `?${s}` : "";
}
