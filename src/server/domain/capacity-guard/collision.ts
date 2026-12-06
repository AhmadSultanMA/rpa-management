import { BotStatus, ScheduleFreq } from "@prisma/client";
import { formatMinutes } from "../../excel/normalize/duration";
import { DayCode } from "../../excel/normalize/schedule";

export interface SchedulableRobot {
  id: string;
  robotName: string;
  serverId: string | null;
  serverIp: string | null;
  serverHostname?: string | null;
  operationalStatus: BotStatus;
  scheduleFrequency: ScheduleFreq;
  activeDays: DayCode[];
  monthDays?: number[] | null;
  intervalMinutes?: number | null;
  windowStartMin?: number | null;
  windowEndMin?: number | null;
  durationMinutes: number;
  runSlots: number[]; // start minutes since 00:00 WIB
}

export interface ScheduleCollision {
  serverIp: string;
  serverId: string | null;
  serverHostname: string | null;
  robotAId: string;
  robotAName: string;
  slotAStart: number;
  slotAEnd: number;
  robotBId: string;
  robotBName: string;
  slotBStart: number;
  slotBEnd: number;
  sharedDays: DayCode[];
  summary: string;
}

const ALL_DAYS: DayCode[] = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"];
const BUFFER_MINUTES = 5;

function expandDays(days: DayCode[]): Set<DayCode> {
  if (!days || days.length === 0 || days.includes("ALL")) {
    return new Set(ALL_DAYS);
  }
  return new Set(days);
}

function intersectDays(a: DayCode[], b: DayCode[]): DayCode[] {
  const sa = expandDays(a);
  const sb = expandDays(b);
  return ALL_DAYS.filter((d) => sa.has(d) && sb.has(d));
}

function monthDaysDisjoint(a?: number[] | null, b?: number[] | null): boolean {
  if (!a || a.length === 0 || !b || b.length === 0) return false;
  const sb = new Set(b);
  return !a.some((d) => sb.has(d));
}

/** Expand explicit runSlots or interval windows (capped cleanly) for collision checks. */
export function effectiveRunSlots(robot: SchedulableRobot): number[] {
  if (robot.runSlots.length > 0) return robot.runSlots;
  if (
    robot.scheduleFrequency === ScheduleFreq.INTERVAL &&
    robot.intervalMinutes &&
    robot.intervalMinutes >= 15 &&
    robot.windowStartMin !== null &&
    robot.windowStartMin !== undefined &&
    robot.windowEndMin !== null &&
    robot.windowEndMin !== undefined
  ) {
    const out: number[] = [];
    for (let t = robot.windowStartMin; t <= robot.windowEndMin; t += robot.intervalMinutes) {
      out.push(t);
    }
    return out;
  }
  return [];
}

/**
 * Skill rpa-bot-capacity-guard §2.B:
 * Two robots collide when on the same Server/IP, both active (or planned in WHAT_IF mode),
 * share execution days, and [startA, startA + durA + 5) overlaps [startB, startB + durB + 5).
 */
export function detectScheduleCollisions(
  robots: SchedulableRobot[],
  mode: "LIVE" | "WHAT_IF" = "LIVE",
): ScheduleCollision[] {
  const eligible = robots.filter((r) => {
    if (!r.serverIp && !r.serverId) return false;
    if (mode === "LIVE") return r.operationalStatus === BotStatus.ACTIVE;
    return (
      r.operationalStatus === BotStatus.ACTIVE ||
      r.operationalStatus === BotStatus.PLANNED
    );
  });

  const byServer = new Map<string, SchedulableRobot[]>();
  for (const r of eligible) {
    const key = r.serverIp ?? r.serverId!;
    const list = byServer.get(key) ?? [];
    list.push(r);
    byServer.set(key, list);
  }

  const collisions: ScheduleCollision[] = [];

  for (const [, group] of byServer) {
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const A = group[i];
        const B = group[j];
        if (monthDaysDisjoint(A.monthDays, B.monthDays)) continue;

        const sharedDays = intersectDays(A.activeDays, B.activeDays);
        if (sharedDays.length === 0) continue;

        const slotsA = effectiveRunSlots(A);
        const slotsB = effectiveRunSlots(B);

        for (const sa of slotsA) {
          const ea = sa + A.durationMinutes + BUFFER_MINUTES;
          for (const sb of slotsB) {
            const eb = sb + B.durationMinutes + BUFFER_MINUTES;
            if (sa < eb && sb < ea) {
              const ip = A.serverIp ?? B.serverIp ?? "unknown";
              collisions.push({
                serverIp: ip,
                serverId: A.serverId ?? B.serverId,
                serverHostname: A.serverHostname ?? B.serverHostname ?? null,
                robotAId: A.id,
                robotAName: A.robotName,
                slotAStart: sa,
                slotAEnd: ea,
                robotBId: B.id,
                robotBName: B.robotName,
                slotBStart: sb,
                slotBEnd: eb,
                sharedDays,
                summary: `${ip}: "${A.robotName}" (${formatMinutes(sa)}–${formatMinutes(ea)}) overlaps "${B.robotName}" (${formatMinutes(sb)}–${formatMinutes(eb)})`,
              });
            }
          }
        }
      }
    }
  }

  return collisions;
}
