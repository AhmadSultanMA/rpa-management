import defaultProjectAliases from "../../../../config/mappings/project-aliases.json";
import { cleanLine, matchKey, normKey, similarity } from "../normalize/text";

export interface RegisteredProjectTarget {
  sourceKey: string;
  projectName: string;
  projectRefCode: string | null;
}

export type ProjectMatchMethod =
  | "EXACT"
  | "ALIAS"
  | "REF_CODE"
  | "FUZZY_AUTO"
  | "FUZZY_REVIEW"
  | "UNMATCHED";

export interface ProjectResolution {
  target: RegisteredProjectTarget | null;
  method: ProjectMatchMethod;
  confidence: number;
  candidateName?: string;
}

export interface ProjectAliasSeedEntry {
  canonicalProjectName: string;
  aliases: string[];
}

export class ProjectResolver {
  private byNormKey = new Map<string, RegisteredProjectTarget>();
  private byMatchKey = new Map<string, RegisteredProjectTarget>();
  private byRefCode = new Map<string, RegisteredProjectTarget[]>();
  private aliasToCanonicalNorm = new Map<string, string>();
  private configuredCanonicalNames = new Map<string, string>();

  constructor(extraEntries: ProjectAliasSeedEntry[] = []) {
    const combined = [
      ...(defaultProjectAliases.entries as ProjectAliasSeedEntry[]),
      ...extraEntries,
    ];
    for (const entry of combined) {
      const canonNorm = normKey(entry.canonicalProjectName);
      this.configuredCanonicalNames.set(canonNorm, entry.canonicalProjectName);
      this.aliasToCanonicalNorm.set(canonNorm, canonNorm);
      for (const a of entry.aliases) {
        this.aliasToCanonicalNorm.set(normKey(a), canonNorm);
        this.aliasToCanonicalNorm.set(matchKey(a), canonNorm);
      }
    }
  }

  register(target: RegisteredProjectTarget): void {
    const nk = target.sourceKey || normKey(target.projectName);
    const mk = matchKey(target.projectName);
    this.byNormKey.set(nk, target);
    if (mk && !this.byMatchKey.has(mk)) {
      this.byMatchKey.set(mk, target);
    }
    if (target.projectRefCode) {
      const code = target.projectRefCode.toUpperCase();
      const list = this.byRefCode.get(code) ?? [];
      list.push(target);
      this.byRefCode.set(code, list);
    }
  }

  aliasesFor(sourceKey: string): string[] {
    const out: string[] = [];
    for (const [alias, canon] of this.aliasToCanonicalNorm.entries()) {
      if (canon === sourceKey && alias !== sourceKey) {
        out.push(alias);
      }
    }
    return out;
  }

  canonicalTitleFor(rawName: string): string {
    const nk = normKey(rawName);
    const mk = matchKey(rawName);
    const canonNorm = this.aliasToCanonicalNorm.get(nk) ?? this.aliasToCanonicalNorm.get(mk);
    if (canonNorm && this.configuredCanonicalNames.has(canonNorm)) {
      return this.configuredCanonicalNames.get(canonNorm)!;
    }
    return cleanLine(rawName) ?? rawName;
  }

  resolve(rawName: string, refCode?: string | null): ProjectResolution {
    const nk = normKey(rawName);
    const mk = matchKey(rawName);

    const exact = this.byNormKey.get(nk) ?? (mk ? this.byMatchKey.get(mk) : undefined);
    if (exact) {
      return { target: exact, method: "EXACT", confidence: 1 };
    }

    const canonNorm = this.aliasToCanonicalNorm.get(nk) ?? this.aliasToCanonicalNorm.get(mk);
    if (canonNorm) {
      const aliased = this.byNormKey.get(canonNorm);
      if (aliased) {
        return { target: aliased, method: "ALIAS", confidence: 1 };
      }
    }

    if (refCode) {
      const hits = this.byRefCode.get(refCode.toUpperCase());
      if (hits && hits.length === 1) {
        return { target: hits[0], method: "REF_CODE", confidence: 0.95 };
      }
    }

    let bestTarget: RegisteredProjectTarget | null = null;
    let bestScore = 0;
    for (const candidate of this.byNormKey.values()) {
      const score = similarity(mk || nk, matchKey(candidate.projectName) || candidate.sourceKey);
      if (score > bestScore) {
        bestScore = score;
        bestTarget = candidate;
      }
    }

    if (bestTarget && bestScore >= 0.9) {
      return {
        target: bestTarget,
        method: "FUZZY_AUTO",
        confidence: Math.round(bestScore * 100) / 100,
      };
    }
    if (bestTarget && bestScore >= 0.75) {
      return {
        target: null,
        method: "FUZZY_REVIEW",
        confidence: Math.round(bestScore * 100) / 100,
        candidateName: bestTarget.projectName,
      };
    }

    return {
      target: null,
      method: "UNMATCHED",
      confidence: Math.round(bestScore * 100) / 100,
      candidateName: bestTarget?.projectName,
    };
  }
}
