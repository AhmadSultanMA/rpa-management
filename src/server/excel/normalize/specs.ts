/** Hardware spec parsing for sheet IP RPA ("24 GB", "149,5 GB", "C:79,3 GB, D:50 GB"). */

function num(s: string): number {
  return parseFloat(s.replace(",", "."));
}

export function parseGb(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") return value > 0 ? value : null;
  const m = String(value).match(/(\d+(?:[.,]\d+)?)\s*(TB|GB|G)?/i);
  if (!m) return null;
  const v = num(m[1]);
  return m[2]?.toUpperCase() === "TB" ? v * 1024 : v;
}

export function parseInt0(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : parseFloat(String(value).replace(",", "."));
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

/** Sum of drive sizes in "C:79,3 GB, D:50 GB" (dash drives ignored). */
export function parseDiskTotal(value: unknown): number | null {
  if (!value) return null;
  const s = String(value);
  let total = 0;
  let found = false;
  for (const m of s.matchAll(/[A-Z]\s*:\s*(\d+(?:[.,]\d+)?)\s*GB/gi)) {
    total += num(m[1]);
    found = true;
  }
  return found ? Math.round(total * 10) / 10 : null;
}
