import {
  Environment,
  LicenseType,
  NodeStatus,
  ServerRole,
} from "@prisma/client";
import { normalizeDate } from "../normalize/dates";
import { parseDiskTotal, parseGb, parseInt0 } from "../normalize/specs";
import { parseEnvironment, parseNodeStatus } from "../normalize/status";
import { cleanLine, cleanText, toBool } from "../normalize/text";
import { SheetAccessor } from "../workbook-reader";

export interface ParsedServerNode {
  sourceKey: string; // lowercase hostname
  robotCode: string | null; // e.g. "RPABOT1 UNATTENDED"
  ipAddress: string;
  hostname: string;
  displayName: string;
  role: ServerRole;
  environment: Environment;
  site: string | null;
  location: string | null;
  osVersion: string | null;
  uipathVersion: string | null;
  cpuCores: number | null;
  ramGb: number | null;
  storageGb: number | null;
  diskRaw: string | null;
  supportApps: Record<string, unknown> | null;
  levelUser: string | null;
  macAddress: string | null;
  status: NodeStatus;
  notes: string | null;
  assignedPersonRaw: string | null;
  teamGroup: string | null;
  sourceRowRef: string;
}

export interface ParsedLicense {
  licenseCode: string;
  vendor: string;
  licenseType: LicenseType;
  account: string | null;
  startDate: Date | null;
  expiryDate: Date | null;
  targetHostname: string | null;
  targetIp: string | null;
  notes: string | null;
  sourceRowRef: string;
}

export interface IpRpaParseResult {
  servers: ParsedServerNode[];
  licenses: ParsedLicense[];
  warnings: string[];
}

type Section = "ROBOT_PROD" | "ORCH_DB" | "STUDIO_DEV" | "M365";

export function parseIpRpaSheet(sheet: SheetAccessor): IpRpaParseResult {
  const servers: ParsedServerNode[] = [];
  const licenses: ParsedLicense[] = [];
  const warnings: string[] = [];

  let section: Section = "ROBOT_PROD";
  let orchEnv: Environment = Environment.PRODUCTION;
  let currentM365Account: string | null = null;
  const seenRobotNames = new Map<string, number>();

  for (let r = 1; r <= sheet.maxRow; r++) {
    const colA = cleanLine(sheet.val(r, 1));
    const colB = cleanLine(sheet.val(r, 2));

    // Detect section transitions
    if (colA) {
      const upper = colA.toUpperCase();
      if (upper.includes("IP ROBOT PRODUCTION")) {
        section = "ROBOT_PROD";
        continue;
      }
      if (upper.includes("IP ORCHESTRATOR")) {
        section = "ORCH_DB";
        continue;
      }
      if (upper.includes("IP STUDIO DEVELOPMENT")) {
        section = "STUDIO_DEV";
        continue;
      }
      if (upper.includes("LICENSI MICROSOFT") || upper.includes("LISENSI MICROSOFT")) {
        section = "M365";
        continue;
      }
    }

    if (section === "ORCH_DB" && colA && !colB) {
      const upper = colA.toUpperCase();
      if (upper === "DEVELOPMENT") {
        orchEnv = Environment.DEVELOPMENT;
        continue;
      }
      if (upper === "PRODUCTION") {
        orchEnv = Environment.PRODUCTION;
        continue;
      }
    }

    if (section === "M365" && colA && /ac+ount\s*:/i.test(colA)) {
      currentM365Account = colA.split(":")[1]?.trim() ?? colA;
      continue;
    }

    // Skip header rows
    if (!colA || /^no\.?$/i.test(colA)) continue;
    const rowNum = Number(colA);
    if (!Number.isFinite(rowNum)) continue;

    if (section === "ROBOT_PROD") {
      const rawName = cleanLine(sheet.val(r, 2));
      const hostname = cleanLine(sheet.val(r, 3));
      const ip = cleanLine(sheet.val(r, 4));
      if (!rawName || !hostname || !ip) continue;

      const isAttended = /\bATTENDED\b/i.test(rawName) && !/\bUNATTENDED\b/i.test(rawName);
      const role = isAttended ? ServerRole.ROBOT_ATTENDED : ServerRole.ROBOT_UNATTENDED;
      const count = (seenRobotNames.get(rawName.toUpperCase()) ?? 0) + 1;
      seenRobotNames.set(rawName.toUpperCase(), count);
      if (count > 1) {
        warnings.push(
          `${sheet.ref(r, 2)}: Duplicate robot machine name "${rawName}" on ${hostname} (${ip})`,
        );
      }

      const site = cleanLine(sheet.val(r, 13));
      const location = cleanLine(sheet.val(r, 7));
      const env = parseEnvironment(site ?? location);
      const memGb = parseGb(sheet.val(r, 11));
      const diskRaw = cleanLine(sheet.val(r, 12));
      const diskTotal = parseDiskTotal(diskRaw);
      const officeAccount = cleanLine(sheet.val(r, 15));

      const supportApps = {
        excel: toBool(sheet.val(r, 14)) ?? false,
        chrome: toBool(sheet.val(r, 16)) ?? false,
        email: toBool(sheet.val(r, 17)) ?? false,
        teams: toBool(sheet.val(r, 18)) ?? false,
        ...(officeAccount ? { officeAccount } : {}),
      };

      const displayName = count > 1 ? `${rawName} (${hostname})` : rawName;

      servers.push({
        sourceKey: hostname.toLowerCase(),
        robotCode: rawName,
        ipAddress: ip,
        hostname,
        displayName,
        role,
        environment: env,
        site,
        location,
        osVersion: cleanLine(sheet.val(r, 8)),
        uipathVersion: cleanLine(sheet.val(r, 5)),
        cpuCores: parseInt0(sheet.val(r, 10)),
        ramGb: parseInt0(parseGb(sheet.val(r, 9))),
        storageGb: memGb ?? diskTotal,
        diskRaw,
        supportApps,
        levelUser: cleanLine(sheet.val(r, 6)),
        macAddress: null,
        status: NodeStatus.ACTIVE,
        notes: cleanText(sheet.val(r, 19)),
        assignedPersonRaw: null,
        teamGroup: null,
        sourceRowRef: sheet.ref(r, 1),
      });

      // UiPath license record with expiryDate = null (Unknown — editable in UI per Decision #1)
      const licType = isAttended ? LicenseType.ATTENDED : LicenseType.UNATTENDED;
      licenses.push({
        licenseCode: `UIPATH-${licType}:${hostname.toUpperCase()}`,
        vendor: "UiPath",
        licenseType: licType,
        account: officeAccount,
        startDate: null,
        expiryDate: null,
        targetHostname: hostname,
        targetIp: ip,
        notes: `Auto-registered from IP RPA (${rawName})`,
        sourceRowRef: sheet.ref(r, 2),
      });
    } else if (section === "ORCH_DB") {
      const name = cleanLine(sheet.val(r, 2));
      const hostname = cleanLine(sheet.val(r, 3));
      const ip = cleanLine(sheet.val(r, 4));
      if (!name || !hostname || !ip) continue;

      const isOrch = /orchestrator/i.test(name);
      const noteParts = [cleanLine(sheet.val(r, 9)), cleanLine(sheet.val(r, 10))].filter(Boolean);

      servers.push({
        sourceKey: hostname.toLowerCase(),
        robotCode: null,
        ipAddress: ip,
        hostname,
        displayName: `${name} (${orchEnv === Environment.PRODUCTION ? "Prod" : "Dev"})`,
        role: isOrch ? ServerRole.ORCHESTRATOR : ServerRole.DATABASE,
        environment: orchEnv,
        site: orchEnv === Environment.PRODUCTION ? "Production" : "Development",
        location: "SERVER",
        osVersion: cleanLine(sheet.val(r, 5)),
        uipathVersion: null,
        cpuCores: parseInt0(sheet.val(r, 8)),
        ramGb: parseInt0(parseGb(sheet.val(r, 6))),
        storageGb: parseGb(sheet.val(r, 7)),
        diskRaw: null,
        supportApps: null,
        levelUser: null,
        macAddress: null,
        status: NodeStatus.ACTIVE,
        notes: noteParts.length ? noteParts.join(" — ") : null,
        assignedPersonRaw: null,
        teamGroup: null,
        sourceRowRef: sheet.ref(r, 1),
      });

      if (isOrch) {
        licenses.push({
          licenseCode: `UIPATH-ORCHESTRATOR:${hostname.toUpperCase()}`,
          vendor: "UiPath",
          licenseType: LicenseType.ORCHESTRATOR,
          account: null,
          startDate: null,
          expiryDate: null,
          targetHostname: hostname,
          targetIp: ip,
          notes: noteParts.join(" — ") || null,
          sourceRowRef: sheet.ref(r, 2),
        });
      }
    } else if (section === "STUDIO_DEV") {
      const label = cleanLine(sheet.val(r, 2));
      const hostname = cleanLine(sheet.val(r, 3));
      const ip = cleanLine(sheet.val(r, 4));
      if (!label || !hostname || !ip) continue;

      const status = parseNodeStatus(sheet.val(r, 6));
      const teamGroup = cleanLine(sheet.val(r, 7));
      const envRaw = cleanLine(sheet.val(r, 8));
      const location = cleanLine(sheet.val(r, 10));
      const env =
        location && /pc local/i.test(location)
          ? Environment.PC_LOCAL
          : parseEnvironment(envRaw ?? "Development");
      const isServerEntry = /^(environt?ment|rpadev)/i.test(label);
      const software = cleanLine(sheet.val(r, 9));

      servers.push({
        sourceKey: hostname.toLowerCase(),
        robotCode: null,
        ipAddress: ip,
        hostname,
        displayName: isServerEntry ? label : `Studio - ${label} (${hostname})`,
        role: ServerRole.STUDIO,
        environment: env,
        site: envRaw,
        location,
        osVersion: cleanLine(sheet.val(r, 13)),
        uipathVersion: cleanLine(sheet.val(r, 5)),
        cpuCores: parseInt0(sheet.val(r, 15)),
        ramGb: parseInt0(parseGb(sheet.val(r, 14))),
        storageGb: parseGb(sheet.val(r, 16)),
        diskRaw: null,
        supportApps: software ? { office: software } : null,
        levelUser: null,
        macAddress: cleanLine(sheet.val(r, 11)),
        status,
        notes: cleanText(sheet.val(r, 12)),
        assignedPersonRaw: isServerEntry ? null : label,
        teamGroup,
        sourceRowRef: sheet.ref(r, 1),
      });

      licenses.push({
        licenseCode: `UIPATH-STUDIO:${hostname.toUpperCase()}`,
        vendor: "UiPath",
        licenseType: LicenseType.STUDIO,
        account: null,
        startDate: null,
        expiryDate: null,
        targetHostname: hostname,
        targetIp: ip,
        notes: `Studio ${cleanLine(sheet.val(r, 5)) ?? ""} (${status})`.trim(),
        sourceRowRef: sheet.ref(r, 2),
      });
    } else if (section === "M365") {
      const targetHost = cleanLine(sheet.val(r, 2));
      const targetIp = cleanLine(sheet.val(r, 3));
      if (!targetHost && !targetIp) continue;

      // Start Inject (col 4) and Expired (col 5) are vertically merged across each account block
      const startRes = normalizeDate(sheet.mergedVal(r, 4), true);
      const expRes = normalizeDate(sheet.mergedVal(r, 5), true);

      const acctSlug = (currentM365Account ?? "unknown").split("@")[0].toUpperCase();
      const hostSlug = (targetHost ?? targetIp ?? `ROW${r}`).toUpperCase();

      licenses.push({
        licenseCode: `M365:${acctSlug}:${hostSlug}`,
        vendor: "Microsoft 365",
        licenseType: LicenseType.M365,
        account: currentM365Account,
        startDate: startRes.date,
        expiryDate: expRes.date,
        targetHostname: targetHost,
        targetIp,
        notes: currentM365Account ? `Account: ${currentM365Account}` : null,
        sourceRowRef: sheet.ref(r, 2),
      });
    }
  }

  return { servers, licenses, warnings };
}
