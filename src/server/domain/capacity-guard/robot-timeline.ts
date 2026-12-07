import { BotStatus, Priority, ScheduleFreq } from "@prisma/client";
import { DayCode } from "../../excel/normalize/schedule";

export const MINUTES_PER_DAY = 1440;

export const PRIORITY_RANK: Record<Priority, number> = {
  CRITICAL: 0,
  HIGH: 1,
  MEDIUM: 2,
  LOW: 3,
  NON_ACTIVE: 4,
};

export interface TimelineJobInput {
  id: string;
  robotName: string;
  projectId: string;
  projectCode: string;
  projectName: string;
  projectPriority: Priority;
  serverId: string | null;
  serverIp: string | null;
  serverHostname: string | null;
  serverDisplayName?: string | null;
  operationalStatus: BotStatus;
  scheduleFrequency: ScheduleFreq;
  activeDays: DayCode[];
  monthDays?: number[] | null;
  intervalMinutes?: number | null;
  windowStartMin?: number | null;
  windowEndMin?: number | null;
  durationMinutes: number;
  runSlots: number[];
  scheduleText?: string | null;
}

export type TimelineVisualState = "ACTIVE" | "PLANNED" | "FORCED_COLLISION";

export interface PlacedTimelineBlock {
  blockId: string;
  jobId: string;
  robotName: string;
  projectId: string;
  projectCode: string;
  projectName: string;
  projectPriority: Priority;
  operationalStatus: BotStatus;
  scheduleFrequency: ScheduleFreq;
  activeDays: DayCode[];
  requestedStart: number;
  requestedEnd: number;
  effectiveStart: number;
  effectiveEnd: number;
  durationMinutes: number;
  shiftMinutes: number;
  isFifoShifted: boolean;
  isForcedCollision: boolean;
  forcedReason: string | null;
  visualState: TimelineVisualState;
  isIntervalRun: boolean;
}

export interface FreeTimeSlot {
  startMin: number;
  endMin: number;
  durationMinutes: number;
}

export interface HourlyTimelineBucket {
  hour: number; // 0..23
  hourStartMin: number;
  hourEndMin: number;
  activeMinutes: number;
  plannedMinutes: number;
  forcedCollisionMinutes: number;
  usedMinutes: number;
  freeMinutes: number;
  blocks: PlacedTimelineBlock[];
}

export interface ServerBotTimeline {
  serverKey: string;
  serverId: string | null;
  serverIp: string;
  serverHostname: string;
  serverDisplayName: string;
  botRunnerName: string;
  jobs: TimelineJobInput[];
  blocks: PlacedTimelineBlock[];
  forcedCollisions: PlacedTimelineBlock[];
  shiftedCount: number;
  usedMinutes: number;
  activeMinutes: number;
  plannedMinutes: number;
  freeMinutes: number;
  utilizationPct24h: number;
  freePct24h: number;
  freeSlots: FreeTimeSlot[];
  hourlyBuckets: HourlyTimelineBucket[];
}

export function expandJobRequestedStarts(job: TimelineJobInput): {
  starts: number[];
  isIntervalRun: boolean;
} {
  if (job.runSlots && job.runSlots.length > 0) {
    return {
      starts: [...job.runSlots].sort((a, b) => a - b),
      isIntervalRun: false,
    };
  }
  if (
    job.scheduleFrequency === ScheduleFreq.INTERVAL &&
    job.intervalMinutes &&
    job.intervalMinutes >= 5
  ) {
    const start = job.windowStartMin ?? 0;
    const end = job.windowEndMin ?? MINUTES_PER_DAY - 1;
    const out: number[] = [];
    for (let t = start; t <= end && out.length < 288; t += job.intervalMinutes) {
      out.push(t);
    }
    return { starts: out, isIntervalRun: true };
  }
  return { starts: [], isIntervalRun: false };
}

function isStatusIncluded(status: BotStatus, includePlanned: boolean): boolean {
  if (status === BotStatus.ACTIVE) return true;
  if (includePlanned && status === BotStatus.PLANNED) return true;
  return false;
}

/**
 * Single unified FIFO timeline engine (1 Server -> 1 Bot Runner -> Many Project Jobs).
 *
 * Rules:
 * 1. Primary anchor: `requestedStart` ascending (00:00 -> 23:59).
 * 2. Tie-breaker when `requestedStart` is identical: `projectPriority`
 *    (CRITICAL -> HIGH -> MEDIUM -> LOW -> NON_ACTIVE), then ACTIVE before PLANNED, then projectCode.
 * 3. FIFO sequential placement: `effectiveStart = max(requestedStart, cursorEnd)`,
 *    `effectiveEnd = effectiveStart + durationMinutes` (exact duration, no artificial +5m error).
 * 4. Visual state:
 *    - `PLANNED` -> grey (follows identical priority + FIFO shift rules)
 *    - `ACTIVE` -> BSI Tosca
 *    - `FORCED_COLLISION` -> red ONLY when a block cannot fit sequentially within available bounds
 *      (`effectiveEnd > 1440`, exceeds `windowEndMin`, or overruns next run of the same job).
 */
export function buildServerBotTimeline(
  serverMeta: {
    serverKey: string;
    serverId: string | null;
    serverIp: string;
    serverHostname: string;
    serverDisplayName: string;
  },
  jobs: TimelineJobInput[],
  options: { includePlanned?: boolean } = {},
): ServerBotTimeline {
  const includePlanned = options.includePlanned ?? true;
  const eligibleJobs = jobs.filter((j) =>
    isStatusIncluded(j.operationalStatus, includePlanned),
  );

  interface RawRun {
    job: TimelineJobInput;
    requestedStart: number;
    isIntervalRun: boolean;
    nextSameJobRequestedStart: number | null;
  }

  const rawRuns: RawRun[] = [];
  for (const job of eligibleJobs) {
    const { starts, isIntervalRun } = expandJobRequestedStarts(job);
    for (let i = 0; i < starts.length; i++) {
      rawRuns.push({
        job,
        requestedStart: starts[i],
        isIntervalRun,
        nextSameJobRequestedStart: i + 1 < starts.length ? starts[i + 1] : null,
      });
    }
  }

  // Sort by requestedStart ASC -> projectPriority -> ACTIVE before PLANNED -> projectCode -> jobId
  rawRuns.sort((a, b) => {
    if (a.requestedStart !== b.requestedStart) {
      return a.requestedStart - b.requestedStart;
    }
    const pDiff =
      (PRIORITY_RANK[a.job.projectPriority] ?? 9) -
      (PRIORITY_RANK[b.job.projectPriority] ?? 9);
    if (pDiff !== 0) return pDiff;

    const aActive = a.job.operationalStatus === BotStatus.ACTIVE ? 0 : 1;
    const bActive = b.job.operationalStatus === BotStatus.ACTIVE ? 0 : 1;
    if (aActive !== bActive) return aActive - bActive;

    const codeDiff = a.job.projectCode.localeCompare(b.job.projectCode);
    if (codeDiff !== 0) return codeDiff;

    return a.job.id.localeCompare(b.job.id);
  });

  const blocks: PlacedTimelineBlock[] = [];
  let cursorEnd = 0;

  for (let idx = 0; idx < rawRuns.length; idx++) {
    const run = rawRuns[idx];
    const dur = Math.max(1, run.job.durationMinutes);
    const effectiveStart = Math.max(run.requestedStart, cursorEnd);
    const effectiveEnd = effectiveStart + dur;
    const shiftMinutes = effectiveStart - run.requestedStart;

    const reasons: string[] = [];
    if (effectiveEnd > MINUTES_PER_DAY) {
      reasons.push("Melebihi batas 24:00 WIB (1.440 menit/hari)");
    }
    if (
      run.job.windowEndMin !== null &&
      run.job.windowEndMin !== undefined &&
      effectiveEnd > run.job.windowEndMin
    ) {
      reasons.push(`Melebihi batas window job (${run.job.windowEndMin}m)`);
    }
    if (
      !run.isIntervalRun &&
      run.nextSameJobRequestedStart !== null &&
      effectiveEnd > run.nextSameJobRequestedStart
    ) {
      reasons.push("Durasi menabrak jadwal berikutnya pada job yang sama");
    }

    const isForcedCollision = reasons.length > 0;
    const visualState: TimelineVisualState = isForcedCollision
      ? "FORCED_COLLISION"
      : run.job.operationalStatus === BotStatus.PLANNED
        ? "PLANNED"
        : "ACTIVE";

    blocks.push({
      blockId: `${run.job.id}@${run.requestedStart}#${idx}`,
      jobId: run.job.id,
      robotName: run.job.robotName,
      projectId: run.job.projectId,
      projectCode: run.job.projectCode,
      projectName: run.job.projectName,
      projectPriority: run.job.projectPriority,
      operationalStatus: run.job.operationalStatus,
      scheduleFrequency: run.job.scheduleFrequency,
      activeDays: run.job.activeDays,
      requestedStart: run.requestedStart,
      requestedEnd: run.requestedStart + dur,
      effectiveStart,
      effectiveEnd,
      durationMinutes: dur,
      shiftMinutes,
      isFifoShifted: shiftMinutes > 0,
      isForcedCollision,
      forcedReason: reasons.length > 0 ? reasons.join("; ") : null,
      visualState,
      isIntervalRun: run.isIntervalRun,
    });

    cursorEnd = Math.min(MINUTES_PER_DAY, Math.max(cursorEnd, effectiveEnd));
  }

  // Merge occupied intervals clipped to [0, 1440] to compute exact 24h free/used minutes & freeSlots
  const occupied: Array<{ start: number; end: number; visual: TimelineVisualState }> =
    blocks
      .map((b) => ({
        start: Math.max(0, Math.min(MINUTES_PER_DAY, b.effectiveStart)),
        end: Math.max(0, Math.min(MINUTES_PER_DAY, b.effectiveEnd)),
        visual: b.visualState,
      }))
      .filter((iv) => iv.end > iv.start)
      .sort((a, b) => a.start - b.start);

  const mergedOccupied: Array<{ start: number; end: number }> = [];
  for (const iv of occupied) {
    const last = mergedOccupied[mergedOccupied.length - 1];
    if (!last || iv.start > last.end) {
      mergedOccupied.push({ start: iv.start, end: iv.end });
    } else {
      last.end = Math.max(last.end, iv.end);
    }
  }

  const freeSlots: FreeTimeSlot[] = [];
  let scan = 0;
  for (const iv of mergedOccupied) {
    if (iv.start > scan) {
      freeSlots.push({
        startMin: scan,
        endMin: iv.start,
        durationMinutes: iv.start - scan,
      });
    }
    scan = Math.max(scan, iv.end);
  }
  if (scan < MINUTES_PER_DAY) {
    freeSlots.push({
      startMin: scan,
      endMin: MINUTES_PER_DAY,
      durationMinutes: MINUTES_PER_DAY - scan,
    });
  }

  const usedMinutes = mergedOccupied.reduce(
    (sum, iv) => sum + (iv.end - iv.start),
    0,
  );
  const freeMinutes = Math.max(0, MINUTES_PER_DAY - usedMinutes);
  const utilizationPct24h = Math.round((usedMinutes / MINUTES_PER_DAY) * 1000) / 10;
  const freePct24h = Math.round((freeMinutes / MINUTES_PER_DAY) * 1000) / 10;

  let activeMinutes = 0;
  let plannedMinutes = 0;
  for (const b of blocks) {
    const clipped =
      Math.min(MINUTES_PER_DAY, b.effectiveEnd) -
      Math.max(0, b.effectiveStart);
    if (clipped <= 0) continue;
    if (b.operationalStatus === BotStatus.PLANNED) plannedMinutes += clipped;
    else activeMinutes += clipped;
  }

  const hourlyBuckets: HourlyTimelineBucket[] = Array.from(
    { length: 24 },
    (_, hour) => {
      const hourStartMin = hour * 60;
      const hourEndMin = (hour + 1) * 60;
      const hourBlocks = blocks.filter(
        (b) => b.effectiveStart < hourEndMin && b.effectiveEnd > hourStartMin,
      );

      let hActive = 0;
      let hPlanned = 0;
      let hForced = 0;
      for (const b of hourBlocks) {
        const overlap =
          Math.min(hourEndMin, b.effectiveEnd) -
          Math.max(hourStartMin, b.effectiveStart);
        if (overlap <= 0) continue;
        if (b.visualState === "FORCED_COLLISION") hForced += overlap;
        else if (b.visualState === "PLANNED") hPlanned += overlap;
        else hActive += overlap;
      }

      // Compute exact union minutes occupied in this hour so freeMinutes is exact (0..60)
      const hUsed = mergedOccupied.reduce((sum, iv) => {
        const ov = Math.min(hourEndMin, iv.end) - Math.max(hourStartMin, iv.start);
        return sum + Math.max(0, ov);
      }, 0);

      return {
        hour,
        hourStartMin,
        hourEndMin,
        activeMinutes: hActive,
        plannedMinutes: hPlanned,
        forcedCollisionMinutes: hForced,
        usedMinutes: hUsed,
        freeMinutes: Math.max(0, 60 - hUsed),
        blocks: hourBlocks,
      };
    },
  );

  return {
    serverKey: serverMeta.serverKey,
    serverId: serverMeta.serverId,
    serverIp: serverMeta.serverIp,
    serverHostname: serverMeta.serverHostname,
    serverDisplayName: serverMeta.serverDisplayName,
    botRunnerName: `${serverMeta.serverHostname} Bot`,
    jobs: [...jobs].sort((a, b) => {
      const aMin = expandJobRequestedStarts(a).starts[0] ?? 9999;
      const bMin = expandJobRequestedStarts(b).starts[0] ?? 9999;
      if (aMin !== bMin) return aMin - bMin;
      return (PRIORITY_RANK[a.projectPriority] ?? 9) - (PRIORITY_RANK[b.projectPriority] ?? 9);
    }),
    blocks,
    forcedCollisions: blocks.filter((b) => b.isForcedCollision),
    shiftedCount: blocks.filter((b) => b.isFifoShifted).length,
    usedMinutes,
    activeMinutes,
    plannedMinutes,
    freeMinutes,
    utilizationPct24h,
    freePct24h,
    freeSlots,
    hourlyBuckets,
  };
}

export function buildFleetBotTimelines(
  jobs: TimelineJobInput[],
  options: { includePlanned?: boolean } = {},
): ServerBotTimeline[] {
  const byServer = new Map<
    string,
    {
      serverKey: string;
      serverId: string | null;
      serverIp: string;
      serverHostname: string;
      serverDisplayName: string;
      jobs: TimelineJobInput[];
    }
  >();

  for (const job of jobs) {
    if (!job.serverIp && !job.serverHostname && !job.serverId) continue;
    const key = job.serverIp ?? job.serverHostname ?? job.serverId!;
    const bucket = byServer.get(key) ?? {
      serverKey: key,
      serverId: job.serverId,
      serverIp: job.serverIp ?? "—",
      serverHostname: job.serverHostname ?? key,
      serverDisplayName: job.serverDisplayName ?? job.serverHostname ?? key,
      jobs: [],
    };
    bucket.jobs.push(job);
    byServer.set(key, bucket);
  }

  return Array.from(byServer.values())
    .sort((a, b) => a.serverIp.localeCompare(b.serverIp))
    .map((meta) => buildServerBotTimeline(meta, meta.jobs, options));
}
