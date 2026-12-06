/**
 * Duration & time-of-day normalization.
 * Source variants (Manage RPA!AR, Manage Robot!K): day fractions (0.0215…),
 * "00.20.00", "00.27.43\n", "24.00.00", "1 Menit / 1 Pengaduan nasabah", 0 (=empty).
 */

export interface DurationResult {
  minutes: number | null;
  raw?: unknown;
  note?: string;
}

export function parseDurationMinutes(value: unknown): DurationResult {
  if (value === null || value === undefined || value === "") return { minutes: null };
  if (typeof value === "number") {
    if (value <= 0) return { minutes: null };
    if (value <= 1) return { minutes: Math.max(1, Math.round(value * 1440)) };
    return { minutes: null, raw: value, note: "numeric duration > 1 day" };
  }
  const s = String(value).trim();
  const m = s.match(/^(\d{1,2})[.:](\d{2})(?:[.:](\d{2}))?/);
  if (m) {
    const h = +m[1];
    const mi = +m[2];
    const sec = m[3] ? +m[3] : 0;
    const total = h * 60 + mi + (sec > 0 ? 1 : 0); // round seconds up
    return total > 0 ? { minutes: total, raw: s } : { minutes: null, raw: s };
  }
  const per = s.match(/(\d+)\s*menit/i);
  if (per) return { minutes: null, raw: s, note: `per-item duration (${per[1]} min/item)` };
  return { minutes: null, raw: s, note: "unparseable duration" };
}

/** Day fraction (0..1) → minutes since 00:00. */
export function fractionToMinutes(v: number): number {
  return Math.round(v * 1440) % 1440;
}

export function formatMinutes(min: number): string {
  const h = Math.floor(min / 60) % 24;
  const m = min % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}
