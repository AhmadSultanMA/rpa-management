import { PicRole, PicTeam } from "@prisma/client";
import defaultPicAliases from "../../../../config/mappings/pic-aliases.json";
import { cleanLine, normKey } from "../normalize/text";

export interface CanonicalPicSpec {
  sourceKey: string;
  fullName: string;
  email: string | null;
  role: PicRole;
  team: PicTeam;
  aliases: Set<string>;
}

export interface PicAliasSeedEntry {
  sourceKey?: string;
  fullName: string;
  email?: string | null;
  role: PicRole;
  team: PicTeam;
  aliases: string[];
}

const IGNORED_VALUES = new Set([
  "",
  "-",
  "0",
  "none",
  "idg",
  "asp",
  "cr ke idg",
  "tbd",
  "not set",
]);

export class PicResolver {
  private byKey = new Map<string, CanonicalPicSpec>();
  private aliasToKey = new Map<string, string>();
  public readonly newlyDiscovered: string[] = [];

  constructor(extraEntries: PicAliasSeedEntry[] = []) {
    const combined = [
      ...(defaultPicAliases.entries as PicAliasSeedEntry[]),
      ...extraEntries,
    ];
    for (const entry of combined) {
      const nameKey = normKey(entry.fullName);
      const key = entry.sourceKey ?? nameKey;
      const existing = this.byKey.get(key);
      const aliases = existing?.aliases ?? new Set<string>([key]);
      if (nameKey) aliases.add(nameKey);
      for (const a of entry.aliases) {
        const ak = normKey(a);
        if (ak) aliases.add(ak);
        aliases.add(a.trim().toLowerCase());
      }
      if (entry.email) aliases.add(entry.email.trim().toLowerCase());

      const spec: CanonicalPicSpec = {
        sourceKey: key,
        fullName: entry.fullName,
        email: entry.email !== undefined ? entry.email : (existing?.email ?? null),
        role: entry.role,
        team: entry.team,
        aliases,
      };
      this.byKey.set(key, spec);
      for (const a of aliases) {
        this.aliasToKey.set(a, key);
      }
    }
  }

  /** Resolve a raw name/email into a canonical PIC spec (creating one on the fly if unseen). */
  resolve(
    rawValue: unknown,
    hint: { role?: PicRole; team?: PicTeam } = {},
  ): CanonicalPicSpec | null {
    const cleaned = cleanLine(rawValue);
    if (!cleaned) return null;
    const lower = cleaned.toLowerCase();
    if (IGNORED_VALUES.has(lower)) return null;

    const nk = normKey(cleaned);
    const hitKey = this.aliasToKey.get(lower) ?? this.aliasToKey.get(nk);
    if (hitKey) {
      return this.byKey.get(hitKey) ?? null;
    }

    const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned);
    const derivedName = isEmail
      ? cleaned
          .split("@")[0]
          .split(/[._-]+/)
          .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ""))
          .join(" ")
      : cleaned;
    const sourceKey = normKey(derivedName);
    const existing = this.byKey.get(sourceKey);
    if (existing) {
      existing.aliases.add(nk);
      this.aliasToKey.set(nk, sourceKey);
      return existing;
    }

    const spec: CanonicalPicSpec = {
      sourceKey,
      fullName: derivedName,
      email: isEmail ? cleaned.toLowerCase() : null,
      role: hint.role ?? PicRole.DEVELOPER,
      team: hint.team ?? PicTeam.OTHER,
      aliases: new Set([sourceKey, nk, lower]),
    };
    this.byKey.set(sourceKey, spec);
    this.aliasToKey.set(sourceKey, sourceKey);
    this.aliasToKey.set(nk, sourceKey);
    this.aliasToKey.set(lower, sourceKey);
    this.newlyDiscovered.push(cleaned);
    return spec;
  }

  allSpecs(): CanonicalPicSpec[] {
    return Array.from(this.byKey.values());
  }
}
