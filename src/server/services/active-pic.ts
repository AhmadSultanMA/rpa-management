import { getCurrentUser } from "@/lib/auth";

/**
 * Fallback actor constants when running outside an authenticated HTTP session
 * (e.g., CLI import scripts or automated database seeds).
 */
export const LOCAL_ADMIN_ACTOR_ID = "local-admin";
export const LOCAL_ADMIN_DISPLAY_NAME = "Local Admin";

/**
 * Resolves the authenticated User ID (`user.id`) for `SyncAuditLog.changedById`
 * and `ImportBatch.actorPicId`. Falls back to `LOCAL_ADMIN_ACTOR_ID` only when
 * invoked outside an authenticated user session.
 */
export async function getActivePicId(): Promise<string> {
  const user = await getCurrentUser();
  return user?.id ?? LOCAL_ADMIN_ACTOR_ID;
}
