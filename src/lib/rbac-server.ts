import { redirect } from "next/navigation";
import { UserRole } from "@prisma/client";
import { getCurrentUser, SessionUser } from "./auth";
import {
  ACCESS_DENIED_ADMIN_ONLY,
  ACCESS_DENIED_MANAGER_ONLY,
  ACCESS_DENIED_PROJECT_OWNER,
  ACCESS_DENIED_UNAUTHENTICATED,
  canEditProject,
  canManageInfraMaster,
  canMutateRobots,
  getDefaultHomeRoute,
  isRouteAllowedForRole,
} from "./rbac";

export {
  ACCESS_DENIED_ADMIN_ONLY,
  ACCESS_DENIED_MANAGER_ONLY,
  ACCESS_DENIED_PROJECT_OWNER,
  ACCESS_DENIED_UNAUTHENTICATED,
};

export async function enforceRouteAccess(
  pathname: string,
): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) {
    redirect(`/login?next=${encodeURIComponent(pathname)}`);
  }
  if (!isRouteAllowedForRole(user.role, pathname)) {
    redirect(getDefaultHomeRoute(user.role));
  }
  return user;
}

export type GuardResult =
  | { ok: true; user: SessionUser }
  | { ok: false; error: string };

/** Strictly ADMIN-only guard (Excel Sync, Governance Settings, PIC Directory). */
export async function authorizeAdmin(): Promise<GuardResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: ACCESS_DENIED_UNAUTHENTICATED };
  if (user.role !== UserRole.ADMIN) {
    return { ok: false, error: ACCESS_DENIED_ADMIN_ONLY };
  }
  return { ok: true, user };
}

/** Operational manager guard (ADMIN or REVIEWER): Create/Delete Usecase, Server/License/SFTP CRUD, Delete Robot. */
export async function authorizeOperationalManager(): Promise<GuardResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: ACCESS_DENIED_UNAUTHENTICATED };
  if (!canManageInfraMaster(user)) {
    return { ok: false, error: ACCESS_DENIED_MANAGER_ONLY };
  }
  return { ok: true, user };
}

/** Robot schedule mutation guard (ADMIN, REVIEWER, or OFFICER). */
export async function authorizeRobotMutation(): Promise<GuardResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: ACCESS_DENIED_UNAUTHENTICATED };
  if (!canMutateRobots(user)) {
    return { ok: false, error: ACCESS_DENIED_MANAGER_ONLY };
  }
  return { ok: true, user };
}

/** Project/Task/Business Impact/Interconnection/Reference edit guard (ADMIN & REVIEWER unrestricted; OFFICER own PIC only). */
export async function authorizeProjectEdit(
  projectLeadPicId: string | null | undefined,
): Promise<GuardResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: ACCESS_DENIED_UNAUTHENTICATED };
  if (!canEditProject(user, projectLeadPicId)) {
    return { ok: false, error: ACCESS_DENIED_PROJECT_OWNER };
  }
  return { ok: true, user };
}
