import { UserRole } from "@prisma/client";
import type { SessionUser } from "./auth";

export const ACCESS_DENIED_UNAUTHENTICATED =
  "Akses ditolak: Silakan login terlebih dahulu.";
export const ACCESS_DENIED_ADMIN_ONLY =
  "Akses ditolak: Tindakan ini hanya dapat dilakukan oleh ADMIN.";
export const ACCESS_DENIED_MANAGER_ONLY =
  "Akses ditolak: Tindakan ini hanya dapat dilakukan oleh ADMIN atau REVIEWER.";
export const ACCESS_DENIED_PROJECT_OWNER =
  "Akses ditolak: Anda hanya dapat mengedit use case yang ditugaskan kepada PIC Anda sendiri.";

export function getDefaultHomeRoute(role: UserRole): string {
  switch (role) {
    case UserRole.OFFICER:
      return "/projects";
    case UserRole.ADMIN:
    case UserRole.REVIEWER:
    default:
      return "/";
  }
}

export function getAllowedNavHrefs(role?: UserRole | null): ReadonlySet<string> {
  switch (role) {
    case UserRole.ADMIN:
      return new Set([
        "/",
        "/projects",
        "/infrastructure",
        "/reports",
        "/sync",
        "/settings",
      ]);
    case UserRole.OFFICER:
      return new Set(["/projects", "/infrastructure"]);
    case UserRole.REVIEWER:
      return new Set(["/", "/projects", "/infrastructure", "/reports"]);
    default:
      return new Set();
  }
}

export function isRouteAllowedForRole(
  role: UserRole,
  pathname: string,
): boolean {
  if (role === UserRole.ADMIN) return true;

  if (role === UserRole.OFFICER) {
    if (pathname === "/projects" || pathname.startsWith("/projects/")) {
      return true;
    }
    if (
      pathname === "/infrastructure" ||
      pathname.startsWith("/infrastructure/")
    ) {
      return true;
    }
    // Manage Usecase checklist preview & filtered Excel export
    if (
      pathname === "/reports/print/usecase-review" ||
      pathname === "/api/export/usecase-review"
    ) {
      return true;
    }
    return false;
  }

  if (role === UserRole.REVIEWER) {
    if (pathname === "/") return true;
    if (pathname === "/projects" || pathname.startsWith("/projects/")) {
      return true;
    }
    if (
      pathname === "/infrastructure" ||
      pathname.startsWith("/infrastructure/")
    ) {
      return true;
    }
    if (pathname === "/reports" || pathname.startsWith("/reports/print/")) {
      return true;
    }
    if (pathname.startsWith("/api/export/")) {
      return true;
    }
    return false;
  }

  return false;
}

// ───────────────────────────── UI & Action Predicates ─────────────────────────────

export function isAdminUser(
  user?: Pick<SessionUser, "role"> | null,
): boolean {
  return user?.role === UserRole.ADMIN;
}

export function canCreateOrDeleteProject(
  user?: Pick<SessionUser, "role"> | null,
): boolean {
  return user?.role === UserRole.ADMIN || user?.role === UserRole.REVIEWER;
}

export function canReassignProjectPic(
  user?: Pick<SessionUser, "role"> | null,
): boolean {
  return user?.role === UserRole.ADMIN || user?.role === UserRole.REVIEWER;
}

export function canEditProject(
  user: Pick<SessionUser, "role" | "picId"> | null | undefined,
  projectLeadPicId: string | null | undefined,
): boolean {
  if (!user) return false;
  if (user.role === UserRole.ADMIN || user.role === UserRole.REVIEWER) {
    return true;
  }
  if (user.role === UserRole.OFFICER) {
    return Boolean(
      user.picId && projectLeadPicId && user.picId === projectLeadPicId,
    );
  }
  return false;
}

export function canMutateRobots(
  user?: Pick<SessionUser, "role"> | null,
): boolean {
  return (
    user?.role === UserRole.ADMIN ||
    user?.role === UserRole.REVIEWER ||
    user?.role === UserRole.OFFICER
  );
}

export function canManageInfraMaster(
  user?: Pick<SessionUser, "role"> | null,
): boolean {
  return user?.role === UserRole.ADMIN || user?.role === UserRole.REVIEWER;
}
