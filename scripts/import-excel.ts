import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { importWorkbookFromFile } from "../src/server/excel/importer";

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const positional = args.filter((a) => !a.startsWith("--"));
  const filePath = path.resolve(
    process.cwd(),
    positional[0] ?? "excel/rpa-management.xlsx",
  );

  const prisma = new PrismaClient();
  try {
    console.log(
      `[import:excel] ${dryRun ? "(DRY-RUN) " : ""}Reading ${filePath} ...`,
    );
    const res = await importWorkbookFromFile(prisma, filePath, { dryRun });

    console.log("\n=== Import Summary ===");
    console.log(`Mode             : ${res.mode} (dryRun=${res.dryRun})`);
    console.log(`Batch ID         : ${res.batchId ?? "(none — dry-run)"}`);
    console.log(`SHA-256          : ${res.report.fileSha256}`);
    console.log(`Same Hash Prev   : ${res.report.sameHashAsPrevious}`);
    console.log("\n--- Parsed Counts ---");
    console.table(res.report.parsedCounts);
    console.log("\n--- Database Stats ---");
    console.table(res.stats);
    console.log(
      `\n--- Collision Check: LIVE=${res.report.collisions.liveCount}, WHAT_IF=${res.report.collisions.whatIfCount} ---`,
    );
    for (const s of res.report.collisions.liveSummaries) {
      console.log(`  [LIVE COLLISION] ${s}`);
    }
    if (res.report.timelineDrifts.length > 0) {
      console.log(`\n--- Timeline Drifts (${res.report.timelineDrifts.length}) ---`);
      for (const d of res.report.timelineDrifts.slice(0, 10)) {
        console.log(`  • ${d}`);
      }
    }
    if (res.report.unresolvedFuzzyMatches.length > 0) {
      console.log(
        `\n--- Unresolved / Needs Review (${res.report.unresolvedFuzzyMatches.length}) ---`,
      );
      for (const u of res.report.unresolvedFuzzyMatches) {
        console.log(
          `  • [${u.source}] "${u.rawName}" (closest: "${u.candidateName ?? "-"}", score=${u.confidence})`,
        );
      }
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("[import:excel] FAILED:", err);
  process.exit(1);
});
