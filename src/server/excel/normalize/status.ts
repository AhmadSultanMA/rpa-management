import {
  BotStatus,
  Environment,
  LifecycleStatus,
  NodeStatus,
  PhaseStatus,
  Priority,
  TaskStatus,
} from "@prisma/client";
import { cleanLine } from "./text";

export function parseLifecycleStatus(value: unknown): LifecycleStatus {
  const s = (cleanLine(value) ?? "").toLowerCase().replace(/_/g, " ");
  if (!s || s === "not started") return LifecycleStatus.NOT_STARTED;
  if (s.includes("fs meeting")) return LifecycleStatus.FS_MEETING;
  if (s.includes("waiting cr")) return LifecycleStatus.WAITING_CR;
  if (s === "development" || s === "dev") return LifecycleStatus.DEVELOPMENT;
  if (s.includes("sit") || s.includes("uat")) return LifecycleStatus.SIT_UAT;
  if (s === "rcb") return LifecycleStatus.RCB;
  if (s === "deployment") return LifecycleStatus.DEPLOYMENT;
  if (s === "tmp") return LifecycleStatus.TMP;
  if (s === "ptr") return LifecycleStatus.PTR;
  if (s === "live" || s === "production") return LifecycleStatus.LIVE;
  if (s.includes("hold")) return LifecycleStatus.ON_HOLD;
  if (s.includes("retir") || s.includes("sunset")) return LifecycleStatus.RETIRED;
  return LifecycleStatus.NOT_STARTED;
}

export function parsePriority(value: unknown): Priority {
  const s = (cleanLine(value) ?? "").toLowerCase().replace(/_/g, " ");
  if (!s) return Priority.MEDIUM;
  if (s.includes("non active") || s.includes("non-active") || s === "inactive") {
    return Priority.NON_ACTIVE;
  }
  if (s.includes("crit")) return Priority.CRITICAL;
  if (s.includes("high")) return Priority.HIGH;
  if (s.includes("low")) return Priority.LOW;
  return Priority.MEDIUM;
}

export function parsePhaseStatus(value: unknown): PhaseStatus {
  const s = (cleanLine(value) ?? "").toLowerCase().replace(/_/g, " ");
  if (!s || s === "none") return PhaseStatus.NONE;
  if (s === "done" || s === "completed") return PhaseStatus.DONE;
  if (s.includes("hold")) return PhaseStatus.ON_HOLD;
  if (s.includes("progress") || s === "active") return PhaseStatus.ON_PROGRESS;
  return PhaseStatus.NONE;
}

/** Normalize Excel percent (0..1 or 0..100) into integer 0..100. */
export function parseProgressPct(value: unknown): number {
  if (value === null || value === undefined || value === "") return 0;
  let n: number;
  if (typeof value === "number") {
    n = value <= 1 && value >= 0 ? value * 100 : value;
  } else {
    const m = String(value).match(/(\d+(?:[.,]\d+)?)\s*%?/);
    if (!m) return 0;
    const raw = parseFloat(m[1].replace(",", "."));
    const hasPct = String(value).includes("%");
    n = !hasPct && raw <= 1 ? raw * 100 : raw;
  }
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}

/** Derive workflow TaskStatus from Excel stage + progress + blocker clues. */
export function deriveTaskStatus(
  stage: LifecycleStatus | null,
  progressPct: number,
  activityNote?: string | null,
): TaskStatus {
  if (stage === LifecycleStatus.ON_HOLD) return TaskStatus.BLOCKED;
  if (activityNote && /\b(waiting|terkendala|gagal|butuh open koneksi|blocked)\b/i.test(activityNote)) {
    if (progressPct < 100 && stage !== LifecycleStatus.LIVE) {
      // Keep IN_PROGRESS unless explicitly blocked/stalled? Actually skill says:
      // To Do, In Progress, Review, Done, Blocked. Let's mark REVIEW when SIT & UAT at 100%.
    }
  }
  if (stage === LifecycleStatus.LIVE || (progressPct >= 100 && stage !== LifecycleStatus.SIT_UAT && stage !== LifecycleStatus.DEVELOPMENT)) {
    return TaskStatus.DONE;
  }
  if (stage === LifecycleStatus.SIT_UAT && progressPct >= 90) {
    return TaskStatus.REVIEW;
  }
  if (progressPct >= 100) {
    return stage === LifecycleStatus.SIT_UAT ? TaskStatus.REVIEW : TaskStatus.DONE;
  }
  if (progressPct > 0 || stage === LifecycleStatus.DEVELOPMENT || stage === LifecycleStatus.SIT_UAT) {
    return TaskStatus.IN_PROGRESS;
  }
  return TaskStatus.TODO;
}

export function parseEnvironment(value: unknown): Environment {
  const s = (cleanLine(value) ?? "").toLowerCase().replace(/_/g, " ");
  if (s.includes("pc local") || s.includes("dekstop") || s.includes("desktop")) {
    return Environment.PC_LOCAL;
  }
  if (s.includes("prod") || s.startsWith("dc ")) return Environment.PRODUCTION;
  if (s.includes("uat") || s.includes("sit") || s.includes("qa")) return Environment.SIT_UAT;
  if (s.includes("dev")) return Environment.DEVELOPMENT;
  return Environment.PRODUCTION;
}

export function parseNodeStatus(value: unknown): NodeStatus {
  const s = (cleanLine(value) ?? "").toLowerCase().replace(/_/g, " ");
  if (!s || s === "active") return NodeStatus.ACTIVE;
  if (s.includes("non active") || s.includes("non-active") || s === "inactive") {
    return NodeStatus.NON_ACTIVE;
  }
  if (s.includes("maint")) return NodeStatus.MAINTENANCE;
  if (s.includes("retir") || s.includes("rusak")) return NodeStatus.RETIRED;
  return NodeStatus.ACTIVE;
}

export function deriveBotStatus(
  projectStatus: LifecycleStatus,
  notes?: string | null,
): BotStatus {
  if (notes && /scheduler\s+(belum\s+diaktifkan|dinonaktifkan)|disabled\s+schedule/i.test(notes)) {
    return BotStatus.INACTIVE;
  }
  switch (projectStatus) {
    case LifecycleStatus.LIVE:
      return BotStatus.ACTIVE;
    case LifecycleStatus.ON_HOLD:
    case LifecycleStatus.RETIRED:
      return BotStatus.INACTIVE;
    default:
      return BotStatus.PLANNED;
  }
}
