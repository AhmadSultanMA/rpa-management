import type { ServerRole } from "@prisma/client";

const naturalCollator = new Intl.Collator("en", {
  numeric: true,
  sensitivity: "base",
});

export function compareNaturalText(
  a?: string | null,
  b?: string | null,
): number {
  return naturalCollator.compare((a ?? "").trim(), (b ?? "").trim());
}

/**
 * Preserves existing ServerRole grouping order (`role: "asc"` in PostgreSQL ServerRole enum):
 * ROBOT_UNATTENDED -> ROBOT_ATTENDED -> STUDIO -> ORCHESTRATOR -> DATABASE.
 */
const SERVER_ROLE_ORDER: Record<ServerRole, number> = {
  ROBOT_UNATTENDED: 0,
  ROBOT_ATTENDED: 1,
  STUDIO: 2,
  ORCHESTRATOR: 3,
  DATABASE: 4,
};

export interface SortableServerNode {
  id: string;
  role: ServerRole;
  displayName: string;
  hostname: string;
  ipAddress: string;
}

export function compareServerNodes(
  a: SortableServerNode,
  b: SortableServerNode,
): number {
  const roleDiff =
    (SERVER_ROLE_ORDER[a.role] ?? 99) - (SERVER_ROLE_ORDER[b.role] ?? 99);
  if (roleDiff !== 0) return roleDiff;

  const displayDiff = compareNaturalText(a.displayName, b.displayName);
  if (displayDiff !== 0) return displayDiff;

  const hostDiff = compareNaturalText(a.hostname, b.hostname);
  if (hostDiff !== 0) return hostDiff;

  const ipDiff = compareNaturalText(a.ipAddress, b.ipAddress);
  if (ipDiff !== 0) return ipDiff;

  const idDiff = compareNaturalText(a.id, b.id);
  if (idDiff !== 0) return idDiff;

  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function sortServerNodes<T extends SortableServerNode>(
  nodes: readonly T[],
): T[] {
  return [...nodes].sort(compareServerNodes);
}
