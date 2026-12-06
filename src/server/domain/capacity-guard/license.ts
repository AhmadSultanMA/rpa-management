import { LicenseType } from "@prisma/client";
import { daysBetween, todayUtc } from "../../excel/normalize/dates";

export type LicenseHealthStatus =
  | "Healthy"
  | "Warning (H-30)"
  | "Critical (H-7)"
  | "Expired"
  | "Unknown";

export interface EvaluatedLicense {
  status: LicenseHealthStatus;
  daysRemaining: number | null;
}

/**
 * Skill rpa-bot-capacity-guard §3.2 + User Decision #1:
 *  - expiryDate === null  -> "Unknown" (UiPath licenses until edited in UI)
 *  - delta > 30           -> "Healthy"
 *  - 8 <= delta <= 30     -> "Warning (H-30)"
 *  - 1 <= delta <= 7      -> "Critical (H-7)"
 *  - delta <= 0           -> "Expired"
 */
export function evaluateLicenseExpiry(
  expiryDate: Date | null | undefined,
  referenceDate: Date = todayUtc(),
): EvaluatedLicense {
  if (!expiryDate) {
    return { status: "Unknown", daysRemaining: null };
  }
  const delta = daysBetween(referenceDate, expiryDate);
  if (delta > 30) return { status: "Healthy", daysRemaining: delta };
  if (delta >= 8) return { status: "Warning (H-30)", daysRemaining: delta };
  if (delta >= 1) return { status: "Critical (H-7)", daysRemaining: delta };
  return { status: "Expired", daysRemaining: delta };
}

/** Validate Unattended license single-machine binding (unless Concurrent). */
export function validateLicenseBinding(
  licenseType: LicenseType,
  boundServerIds: string[],
): { valid: boolean; reason?: string } {
  const unique = new Set(boundServerIds.filter(Boolean));
  if (licenseType === LicenseType.UNATTENDED && unique.size > 1) {
    return {
      valid: false,
      reason: "Unattended license cannot be bound to multiple servers simultaneously",
    };
  }
  return { valid: true };
}
