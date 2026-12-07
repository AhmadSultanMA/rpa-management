import { BotStatus, Priority, ScheduleFreq } from "@prisma/client";
import { formatMinutes } from "../../excel/normalize/duration";
import { DayCode } from "../../excel/normalize/schedule";
import {
  buildFleetBotTimelines,
  expandJobRequestedStarts,
  TimelineJobInput,
} from "./robot-timeline";

export interface SchedulableRobot {
  id: string;
  robotName: string;
  projectId?: string;
  projectCode?: string;
  projectName?: string;
  projectPriority?: Priority;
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

export function effectiveRunSlots(robot: SchedulableRobot): number[] {
  return expandJobRequestedStarts({
    id: robot.id,
    robotName: robot.robotName,
    projectId: robot.projectId ?? robot.id,
    projectCode: robot.projectCode ?? "PRJ",
    projectName: robot.projectName ?? robot.robotName,
    projectPriority: robot.projectPriority ?? Priority.MEDIUM,
    serverId: robot.serverId,
    serverIp: robot.serverIp,
    serverHostname: robot.serverHostname ?? null,
    operationalStatus: robot.operationalStatus,
    scheduleFrequency: robot.scheduleFrequency,
    activeDays: robot.activeDays,
    monthDays: robot.monthDays,
    intervalMinutes: robot.intervalMinutes,
    windowStartMin: robot.windowStartMin,
    windowEndMin: robot.windowEndMin,
    durationMinutes: robot.durationMinutes,
    runSlots: robot.runSlots,
  }).starts;
}

/**
 * Evaluates forced collisions using the single unified FIFO timeline engine.
 * Initial start-time overlaps are resolved sequentially by FIFO (sorted by start -> project priority);
 * ONLY blocks that exceed 24:00 WIB (1,440 min) or overrun the next run of the same job are flagged as collisions.
 */
export function detectScheduleCollisions(
  robots: SchedulableRobot[],
  mode: "LIVE" | "WHAT_IF" = "LIVE",
): ScheduleCollision[] {
  const inputs: TimelineJobInput[] = robots.map((r) => ({
    id: r.id,
    robotName: r.robotName,
    projectId: r.projectId ?? r.id,
    projectCode: r.projectCode ?? "PRJ",
    projectName: r.projectName ?? r.robotName,
    projectPriority: r.projectPriority ?? Priority.MEDIUM,
    serverId: r.serverId,
    serverIp: r.serverIp,
    serverHostname: r.serverHostname ?? null,
    operationalStatus: r.operationalStatus,
    scheduleFrequency: r.scheduleFrequency,
    activeDays: r.activeDays,
    monthDays: r.monthDays,
    intervalMinutes: r.intervalMinutes,
    windowStartMin: r.windowStartMin,
    windowEndMin: r.windowEndMin,
    durationMinutes: r.durationMinutes,
    runSlots: r.runSlots,
  }));

  const timelines = buildFleetBotTimelines(inputs, {
    includePlanned: mode === "WHAT_IF",
  });

  const collisions: ScheduleCollision[] = [];
  for (const tl of timelines) {
    for (const fc of tl.forcedCollisions) {
      collisions.push({
        serverIp: tl.serverIp,
        serverId: tl.serverId,
        serverHostname: tl.serverHostname,
        robotAId: fc.jobId,
        robotAName: fc.robotName,
        slotAStart: fc.effectiveStart,
        slotAEnd: fc.effectiveEnd,
        robotBId: fc.jobId,
        robotBName: fc.robotName,
        slotBStart: fc.effectiveStart,
        slotBEnd: fc.effectiveEnd,
        sharedDays: fc.activeDays,
        summary: `${tl.serverIp}: "${fc.robotName}" (${formatMinutes(fc.effectiveStart)}–${formatMinutes(fc.effectiveEnd)}) — ${fc.forcedReason ?? "Forced collision"}`,
      });
    }
  }

  return collisions;
}
