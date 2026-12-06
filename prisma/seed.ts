import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { importWorkbookFromFile } from "../src/server/excel/importer";

const prisma = new PrismaClient();

async function main() {
  const excelPath = path.resolve(process.cwd(), "excel/rpa-management.xlsx");
  const res = await importWorkbookFromFile(prisma, excelPath, { dryRun: false });
  console.log(
    `[prisma:seed] Imported ${res.report.fileName} (batch=${res.batchId}) — projects=${res.report.parsedCounts.manageRpaProjects}+${res.report.parsedCounts.unregisteredProjects}, tasks=${res.stats.tasks.created + res.stats.tasks.unchanged}, robots=${res.report.parsedCounts.manageRobotJobs}`,
  );
}

main()
  .catch((err) => {
    console.error("[prisma:seed] Failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
