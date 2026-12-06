import { parseInt0 } from "../normalize/specs";
import { cleanLine } from "../normalize/text";
import { SheetAccessor } from "../workbook-reader";

export interface ParsedSftpEndpoint {
  sourceKey: string;
  host: string;
  port: number | null;
  type: string | null;
  description: string | null;
  sourceRowRef: string;
}

/**
 * Parses sheet "SFTP List" as endpoint reference metadata ONLY.
 * Security rule (Decision #2): columns D (Username) and E (Password) are NEVER read or stored.
 */
export function parseSftpListSheet(sheet: SheetAccessor | null): ParsedSftpEndpoint[] {
  if (!sheet) return [];
  const endpoints: ParsedSftpEndpoint[] = [];

  for (let r = 4; r <= sheet.maxRow; r++) {
    const host = cleanLine(sheet.val(r, 2));
    if (!host || /^hostname$/i.test(host)) continue;

    const port = parseInt0(sheet.val(r, 3));
    // Intentionally skip col 4 (Username) and col 5 (Password)
    const type = cleanLine(sheet.val(r, 6)) ?? (port === 443 ? "HTTPS" : "SFTP");
    const description = cleanLine(sheet.val(r, 7));

    endpoints.push({
      sourceKey: `${host.toLowerCase()}:${port ?? "default"}`,
      host,
      port,
      type,
      description,
      sourceRowRef: sheet.ref(r, 2),
    });
  }

  return endpoints;
}
