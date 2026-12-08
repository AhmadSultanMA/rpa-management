export interface ParsedInterconnection {
  connectionName: string;
  ipAddress: string | null;
}

const IPV4_REGEX =
  /\b(\d{1,3}(?:\.\d{1,3}){3})(?::(\d{1,5})|\s+(?:port\s*)?(\d{1,5}))?\b/i;
const URL_REGEX = /\bhttps?:\/\/[^\s)>"']+/i;
const DOMAIN_REGEX =
  /\b([a-z0-9-]+(?:\.[a-z0-9-]+)+\.(?:co\.id|go\.id|com|id|net|org|local)(?::\d{1,5})?(?:\/[^\s)>"']*)?)\b/i;

function cleanConnectionLabel(raw: string): string {
  return raw
    .replace(/\(\s*\)/g, "")
    .replace(/\s*[:\-–—]\s*$/g, "")
    .replace(/^\s*[:\-–—]\s*/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function parseSingleSegment(segment: string): ParsedInterconnection | null {
  const cleaned = segment
    .replace(/^\s*(?:[-•*]|\d+[.)])\s*/, "")
    .replace(/^["']+|["']+$/g, "")
    .trim();

  if (!cleaned) return null;
  // Skip pure section header lines like "Segment Prod :" or "Segment Dev :"
  if (/^segment\s+[a-z0-9\s]+:$/i.test(cleaned)) return null;

  // 1) IPv4 (with optional :port or "port NNNN")
  const ipMatch = cleaned.match(IPV4_REGEX);
  if (ipMatch) {
    const ipBase = ipMatch[1];
    const port = ipMatch[2] ?? ipMatch[3];
    const ipAddress = port ? `${ipBase}:${port}` : ipBase;

    const urlMatch = cleaned.match(URL_REGEX);
    let labelSource = cleaned;
    if (urlMatch) {
      // Remove URL or keep descriptive label around it
      const withoutUrl = cleanConnectionLabel(
        cleaned.replace(urlMatch[0], "").replace(/\(\s*\)/g, ""),
      );
      labelSource = withoutUrl || urlMatch[0];
    } else {
      labelSource = cleanConnectionLabel(
        cleaned
          .replace(
            new RegExp(
              `\\(\\s*[^()]*${ipBase.replace(/\./g, "\\.")}[^()]*\\)`,
              "i",
            ),
            (paren) => {
              // Keep non-IP descriptive note inside parentheses if meaningful (e.g. "Segment Dev")
              const note = paren
                .slice(1, -1)
                .replace(IPV4_REGEX, "")
                .replace(/\bport\b/i, "")
                .replace(/[a-z0-9._-]+@/i, "")
                .replace(/\s+/g, " ")
                .trim();
              return note && !/^[/:.\d\s-]+$/.test(note) ? `(${note})` : "";
            },
          )
          .replace(IPV4_REGEX, "")
          .replace(/\bport\b/gi, ""),
      );
    }

    const connectionName = labelSource || ipAddress;
    return { connectionName, ipAddress };
  }

  // 2) Parenthesized URL or hostname: e.g. "BPN (https://htel.atrbpn.go.id)" or "Magic SFTP (magic-sftp.bankbsi.co.id)"
  const parenMatch = cleaned.match(/^(.+?)\s*\(([^()]+)\)\s*$/);
  if (parenMatch) {
    const left = cleanConnectionLabel(parenMatch[1]);
    const inside = parenMatch[2].trim();
    if (URL_REGEX.test(inside) || DOMAIN_REGEX.test(inside)) {
      return {
        connectionName: left || inside,
        ipAddress: inside,
      };
    }
  }

  // 3) Standalone URL or domain
  const urlMatch = cleaned.match(URL_REGEX);
  if (urlMatch) {
    const withoutUrl = cleanConnectionLabel(cleaned.replace(urlMatch[0], ""));
    return {
      connectionName: withoutUrl || urlMatch[0],
      ipAddress: urlMatch[0],
    };
  }

  const domainMatch = cleaned.match(DOMAIN_REGEX);
  if (domainMatch) {
    const withoutDomain = cleanConnectionLabel(
      cleaned.replace(domainMatch[0], ""),
    );
    return {
      connectionName: withoutDomain || domainMatch[0],
      ipAddress: domainMatch[0],
    };
  }

  // 4) Legacy plain text without IP/URL (never drop data)
  return {
    connectionName: cleaned,
    ipAddress: null,
  };
}

/**
 * Safely parses legacy `Project.interconnection` strings into structured
 * `{ connectionName, ipAddress }` items, handling:
 * - Merged protocol tokens without newline (e.g. "SMTP EmailFTP (10.0.17.45)")
 * - Newline-separated, numbered, or bulleted entries
 * - Comma-separated simple lists (e.g. "Teams Web, Web OCR, SFTP")
 * - Non-standard hosts/URLs or plain labels without IP
 */
export function parseLegacyInterconnections(
  raw: string | null | undefined,
): ParsedInterconnection[] {
  if (!raw || !raw.trim()) return [];

  // Insert newline before concatenated protocol keywords preceded by lowercase text
  // e.g. "SMTP EmailFTP (10.0.17.45)" -> "SMTP Email\nFTP (10.0.17.45)"
  const normalized = raw
    .replace(/\r\n?/g, "\n")
    .replace(
      /(?<=[a-z])(?=(?:S?FTP|SMTP|HTTPS?|OCR|API|SSH|DB)\b)/g,
      "\n",
    );

  const rawLines = normalized.split("\n");
  const segments: string[] = [];

  for (const line of rawLines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    // Split comma-separated lists when there are no parentheses or URLs/IPs that could break
    if (
      trimmed.includes(",") &&
      !trimmed.includes("(") &&
      !URL_REGEX.test(trimmed)
    ) {
      for (const part of trimmed.split(",")) {
        if (part.trim()) segments.push(part.trim());
      }
    } else {
      segments.push(trimmed);
    }
  }

  const out: ParsedInterconnection[] = [];
  const seen = new Set<string>();
  for (const seg of segments) {
    const parsed = parseSingleSegment(seg);
    if (!parsed) continue;
    const key = `${parsed.connectionName.toLowerCase()}|${(parsed.ipAddress ?? "").toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(parsed);
  }
  return out;
}

/** Formats structured interconnections back to a readable summary string for Excel round-trip. */
export function formatInterconnectionsSummary(
  items: Array<{ connectionName: string; ipAddress?: string | null }>,
): string | null {
  const lines = items
    .map((item) => {
      const name = item.connectionName.trim();
      const ip = item.ipAddress?.trim() || "";
      if (!name) return "";
      if (!ip || ip === name) return name;
      return `${name} (${ip})`;
    })
    .filter(Boolean);
  return lines.length > 0 ? lines.join("\n") : null;
}
