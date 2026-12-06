/**
 * Local Admin default actor constants for SyncAuditLog attribution.
 * This platform runs as a local admin workspace without header user-switching.
 */
export const LOCAL_ADMIN_ACTOR_ID = "local-admin";
export const LOCAL_ADMIN_DISPLAY_NAME = "Local Admin";

export async function getActivePicId(): Promise<string> {
  return LOCAL_ADMIN_ACTOR_ID;
}
