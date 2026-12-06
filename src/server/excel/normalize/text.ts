/**
 * Text & key normalization shared by every parser/resolver.
 * Handles artifacts found during the audit: zero-width spaces (U+200B),
 * non-breaking spaces, double spaces, trailing blanks and "-" placeholders.
 */

const ZERO_WIDTH = /[\u200B-\u200D\uFEFF\u2060]/g;
const PLACEHOLDERS = new Set(["", "-", "--", "—", "none", "null", "n/a", "#n/a", "#value!", "not set", "0"]);

/** Clean a raw cell into a trimmed string, or null when empty / placeholder. */
export function cleanText(value: unknown, opts: { keepZero?: boolean } = {}): string | null {
  if (value === null || value === undefined) return null;
  let s = typeof value === "string" ? value : String(value);
  s = s.normalize("NFKC").replace(ZERO_WIDTH, "").replace(/\u00A0/g, " ");
  s = s.replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").trim();
  const lower = s.toLowerCase();
  if (PLACEHOLDERS.has(lower) && !(opts.keepZero && lower === "0")) return null;
  return s;
}

/** Single-line version of cleanText (newlines collapsed). */
export function cleanLine(value: unknown): string | null {
  const s = cleanText(value);
  return s ? s.replace(/\s*\n\s*/g, " ").trim() : null;
}

/** Deterministic key: lowercase, alphanumerics only, single spaces. */
export function normKey(value: unknown): string {
  const s = cleanLine(value) ?? "";
  return s
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const FILLER = /\b(otomasi|automation|automated|proses|process|rpa|robotic|the|dan|and|di|ke|via|untuk)\b/g;

/** Looser key used for fuzzy project matching (drops filler words). */
export function matchKey(value: unknown): string {
  return normKey(value).replace(FILLER, " ").replace(/\s+/g, " ").trim();
}

/** Dice coefficient on character bigrams — 0..1 similarity. */
export function similarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const grams = (s: string) => {
    const m = new Map<string, number>();
    for (let i = 0; i < s.length - 1; i++) {
      const g = s.slice(i, i + 2);
      m.set(g, (m.get(g) ?? 0) + 1);
    }
    return m;
  };
  const ga = grams(a);
  const gb = grams(b);
  let inter = 0;
  for (const [g, n] of ga) inter += Math.min(n, gb.get(g) ?? 0);
  const total = Math.max(a.length - 1, 0) + Math.max(b.length - 1, 0);
  return total === 0 ? 0 : (2 * inter) / total;
}

/** Split co-assigned PIC strings: "Andhini / Faisal", "A & B". */
export function splitPeople(value: unknown): string[] {
  const s = cleanLine(value);
  if (!s) return [];
  return s
    .split(/\s*(?:\/|&|,|\band\b)\s*/i)
    .map((p) => cleanLine(p))
    .filter((p): p is string => !!p);
}

/** Extract INP-xxxx / INT-xxx reference code. */
export function extractRefCode(value: unknown): string | null {
  const s = cleanLine(value);
  if (!s) return null;
  const m = s.match(/\b(INP|INT)\s*-?\s*(\d{2,5})\b/i);
  return m ? `${m[1].toUpperCase()}-${m[2]}` : null;
}

/** Case-insensitive boolean-ish cell (1/0, TRUE/FALSE, v, Done). */
export function toBool(value: unknown): boolean | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  const s = String(value).trim().toLowerCase();
  if (["1", "true", "yes", "y", "v", "done", "ok"].includes(s)) return true;
  if (["0", "false", "no", "n"].includes(s)) return false;
  return null;
}
