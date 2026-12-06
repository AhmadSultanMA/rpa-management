/**
 * Schedule normalization (skill: rpa-bot-capacity-guard §2.A).
 * Converts free-form English/Indonesian schedule text + optional 24-hour matrix slots
 * into structured frequency, activeDays, monthDays, interval/window, and WIB start minutes.
 */

import { ScheduleFreq } from "@prisma/client";
import { cleanText } from "./text";

export type DayCode = "MON" | "TUE" | "WED" | "THU" | "FRI" | "SAT" | "SUN" | "ALL";

export interface NormalizedSchedule {
  frequency: ScheduleFreq;
  scheduleText: string | null;
  activeDays: DayCode[];
  monthDays: number[] | null;
  intervalMinutes: number | null;
  windowStartMin: number | null;
  windowEndMin: number | null;
  runSlots: number[]; // sorted unique minutes since 00:00 WIB (0..1439)
  needsReview: boolean;
  reviewReasons: string[];
}

const WEEKDAYS: DayCode[] = ["MON", "TUE", "WED", "THU", "FRI"];
const DAY_PATTERNS: Array<[RegExp, DayCode]> = [
  [/\bmon(day)?\b|\bsenin\b/i, "MON"],
  [/\btue(s(day)?)?\b|\bselasa\b/i, "TUE"],
  [/\bwed(nesday)?\b|\brabu\b/i, "WED"],
  [/\bthu(rs(day)?)?\b|\bkamis\b/i, "THU"],
  [/\bfri(day)?\b|\bjum'?at\b/i, "FRI"],
  [/\bsat(urday)?\b|\bsabtu\b/i, "SAT"],
  [/\bsun(day)?\b|\bminggu\b/i, "SUN"],
];

function toMinute(hourRaw: number, minRaw: number, meridiem?: string): number | null {
  let h = hourRaw;
  const m = minRaw;
  if (m < 0 || m > 59 || h < 0 || h > 24) return null;
  if (meridiem) {
    const mer = meridiem.toUpperCase();
    // Handle malformed "15:00 PM" -> keep 15 as 24h
    if (mer === "PM" && h < 12) h += 12;
    else if (mer === "AM" && h === 12) h = 0;
  }
  if (h === 24 && m === 0) h = 0;
  if (h > 23) return null;
  return h * 60 + m;
}

/** Extract explicit HH:mm / H AM/PM times from schedule text (excluding range bounds if interval). */
export function extractTextTimes(text: string): number[] {
  const times: number[] = [];
  const re = /\b(\d{1,2})(?:[:.](\d{2}))?\s*(AM|PM|WIB)?\b/gi;
  for (const m of text.matchAll(re)) {
    const full = m[0];
    const idx = m.index ?? 0;
    const before = text.slice(Math.max(0, idx - 15), idx).toLowerCase();
    // Skip numbers after "date", "day", "every"
    if (/\b(date|day|every|setiap)\s*(&\s*\d+\s*)?$/i.test(before)) continue;
    const hasSep = m[2] !== undefined;
    const hasMer = !!m[3];
    if (!hasSep && !hasMer) {
      // Only treat bare integer as hour if preceded by "at" or "from"
      if (!/\b(at|from)\s*$/i.test(before)) continue;
    }
    const min = toMinute(+m[1], m[2] ? +m[2] : 0, m[3] && m[3].toUpperCase() !== "WIB" ? m[3] : undefined);
    if (min !== null && !/\bminutes?\b/i.test(text.slice(idx + full.length, idx + full.length + 10))) {
      times.push(min);
    }
  }
  return Array.from(new Set(times)).sort((a, b) => a - b);
}

/** Parse active days from text; defaults to ["ALL"] unless weekday clues exist. */
export function extractActiveDays(text: string): DayCode[] {
  if (/monday\s*[-–]\s*friday|senin\s*[-–]\s*jum'?at|weekdays?/i.test(text)) {
    return [...WEEKDAYS];
  }
  const found: DayCode[] = [];
  for (const [re, code] of DAY_PATTERNS) {
    if (re.test(text)) found.push(code);
  }
  if (found.length > 0) return found;
  return ["ALL"];
}

/** Parse month day numbers: "on day 1 of the month", "At Date 10 & 15 at month". */
function extractMonthDays(text: string): number[] | null {
  const days: number[] = [];
  for (const m of text.matchAll(/\b(?:day|date|tanggal)\s+(\d{1,2})(?:\s*(?:&|and|,)\s*(\d{1,2}))?/gi)) {
    days.push(+m[1]);
    if (m[2]) days.push(+m[2]);
  }
  const valid = days.filter((d) => d >= 1 && d <= 31);
  return valid.length > 0 ? Array.from(new Set(valid)).sort((a, b) => a - b) : null;
}

/**
 * Combine schedule text + matrix start minutes (from Manage Robot L..AI).
 * Matrix slots are authoritative when present; discrepancies are recorded in reviewReasons.
 */
export function normalizeSchedule(
  rawText: unknown,
  matrixSlots: number[] = [],
): NormalizedSchedule {
  const scheduleText = cleanText(rawText);
  const cleanMatrix = Array.from(
    new Set(matrixSlots.filter((m) => Number.isFinite(m) && m >= 0 && m < 1440)),
  ).sort((a, b) => a - b);
  const reviewReasons: string[] = [];

  if (!scheduleText && cleanMatrix.length === 0) {
    return {
      frequency: ScheduleFreq.ON_DEMAND,
      scheduleText: null,
      activeDays: ["ALL"],
      monthDays: null,
      intervalMinutes: null,
      windowStartMin: null,
      windowEndMin: null,
      runSlots: [],
      needsReview: true,
      reviewReasons: ["Empty schedule text and no 24h matrix slots"],
    };
  }

  const text = scheduleText ?? "";

  // 1) Event-triggered / queue / by-request
  if (/\b(queue\s*api|trigg?er|by\s+request|non[- ]?scheduler)\b/i.test(text)) {
    const isOnDemand = /\b(by\s+request|non[- ]?scheduler|trigg?er\s+user)\b/i.test(text);
    return {
      frequency: isOnDemand ? ScheduleFreq.ON_DEMAND : ScheduleFreq.EVENT_TRIGGERED,
      scheduleText,
      activeDays: ["ALL"],
      monthDays: null,
      intervalMinutes: null,
      windowStartMin: null,
      windowEndMin: null,
      runSlots: cleanMatrix,
      needsReview: false,
      reviewReasons,
    };
  }

  const monthDays = extractMonthDays(text);
  const activeDays = extractActiveDays(text);

  // 2) Interval patterns: "Every 10 minutes", "Full Day every 1 hours", "At 0 and 30 minutes past the hour, between 08:00 AM and 10:59 PM"
  let intervalMinutes: number | null = null;
  let windowStartMin: number | null = null;
  let windowEndMin: number | null = null;

  const everyMin = text.match(/every\s*(\d+)\s*minutes?/i);
  const everyHr = text.match(/every\s*(\d+)\s*hours?/i);
  const pastHour = text.match(/at\s+0\s+and\s+30\s+minutes\s+past\s+the\s+hour/i);
  const nonstop = /24\s*jam\s*nonstop/i.test(text);

  if (everyMin) intervalMinutes = +everyMin[1];
  else if (everyHr) intervalMinutes = +everyHr[1] * 60;
  else if (pastHour) intervalMinutes = 30;
  else if (nonstop) intervalMinutes = 60;

  // Window extraction ("07.00 s.d 16.30", "between 08:00 AM and 10:59 PM", "from 9 - 11 AM", "until")
  const winMatch =
    text.match(
      /(\d{1,2})(?:[:.](\d{2}))?\s*(AM|PM)?\s*(?:s\.?d\.?|until|to|-|and)\s*(?:at\s*)?(\d{1,2})(?:[:.](\d{2}))?\s*(AM|PM)?/i,
    ) ?? null;
  if (winMatch && (intervalMinutes !== null || /\b(between|s\.?d\.?|until|from)\b/i.test(text))) {
    const endMer = winMatch[6];
    // In "from 9 - 11 AM", inherit AM for start if omitted
    const startMer = winMatch[3] ?? (endMer && +winMatch[1] <= 12 && !winMatch[2] ? endMer : undefined);
    const ws = toMinute(+winMatch[1], winMatch[2] ? +winMatch[2] : 0, startMer);
    const we = toMinute(+winMatch[4], winMatch[5] ? +winMatch[5] : 0, endMer);
    if (ws !== null && we !== null) {
      if (ws > we) {
        reviewReasons.push(`Inverted time window in text (${text.slice(0, 60)})`);
      } else {
        windowStartMin = ws;
        windowEndMin = we;
      }
    }
  }

  if (intervalMinutes !== null && windowStartMin === null) {
    windowStartMin = 0;
    windowEndMin = 1439;
  }

  const textTimes = extractTextTimes(text);
  let runSlots = cleanMatrix.length > 0 ? cleanMatrix : intervalMinutes ? [] : textTimes;

  // Check discrepancy between text times and matrix slots when both exist and not an interval
  if (cleanMatrix.length > 0 && textTimes.length > 0 && intervalMinutes === null) {
    const setM = new Set(cleanMatrix);
    const missingInMatrix = textTimes.filter((t) => !setM.has(t));
    if (missingInMatrix.length > 0) {
      reviewReasons.push(
        `Matrix slots [${cleanMatrix.join(",")}] differ from text times [${textTimes.join(",")}] — using matrix`,
      );
    }
  }

  let frequency: ScheduleFreq;
  if (monthDays && monthDays.length > 0) {
    frequency = ScheduleFreq.MONTHLY;
    if (runSlots.length === 0 && intervalMinutes && windowStartMin !== null && windowEndMin !== null) {
      // Expand monthly interval window only if no explicit matrix slots were provided
      const expanded: number[] = [];
      for (let t = windowStartMin; t <= windowEndMin; t += intervalMinutes) expanded.push(t);
      runSlots = expanded;
    }
  } else if (intervalMinutes !== null) {
    frequency = ScheduleFreq.INTERVAL;
  } else if (activeDays.length > 0 && activeDays[0] !== "ALL" && activeDays.length < 5) {
    frequency = ScheduleFreq.WEEKLY;
  } else {
    frequency = ScheduleFreq.DAILY;
  }

  if (frequency !== ScheduleFreq.INTERVAL && runSlots.length === 0) {
    reviewReasons.push(`No concrete run times parsed from "${text.slice(0, 60)}"`);
  }

  return {
    frequency,
    scheduleText,
    activeDays,
    monthDays,
    intervalMinutes,
    windowStartMin,
    windowEndMin,
    runSlots,
    needsReview: reviewReasons.length > 0,
    reviewReasons,
  };
}
