import path from "node:path";
import { PrismaClient, UserRole } from "@prisma/client";
import bcrypt from "bcryptjs";
import { importWorkbookFromFile } from "../src/server/excel/importer";
import { normKey } from "../src/server/excel/normalize/text";

const prisma = new PrismaClient();

const DEFAULT_SEED_PASSWORD =
  process.env.SEED_DEFAULT_PASSWORD?.trim() || "BsiRpa@2026!";

const DEFAULT_USERS: Array<{
  username: string;
  fullName: string;
  role: UserRole;
  picFullName: string | null;
}> = [
  {
    username: "faiq",
    fullName: "Muhammad Faiq Ardyanto Putro",
    role: UserRole.ADMIN,
    picFullName: "Muhammad Faiq Ardyanto Putro",
  },
  {
    username: "andhini",
    fullName: "Andhini Widyasari Putri",
    role: UserRole.OFFICER,
    picFullName: "Andhini Widyasari Putri",
  },
  {
    username: "faisal",
    fullName: "Faisal Abraham",
    role: UserRole.OFFICER,
    picFullName: "Faisal Abraham",
  },
  {
    username: "silvia",
    fullName: "Silvia Ayu Anggraeini",
    role: UserRole.OFFICER,
    picFullName: "Silvia Ayu Anggraeini",
  },
  {
    username: "hendra",
    fullName: "Hendra",
    role: UserRole.REVIEWER,
    picFullName: null,
  },
];

async function seedUsers() {
  const passwordHash = await bcrypt.hash(DEFAULT_SEED_PASSWORD, 10);

  for (const spec of DEFAULT_USERS) {
    let picId: string | null = null;
    if (spec.picFullName) {
      const pic = await prisma.pic.findUnique({
        where: { sourceKey: normKey(spec.picFullName) },
        select: { id: true },
      });
      picId = pic?.id ?? null;
    }

    await prisma.user.upsert({
      where: { username: spec.username },
      create: {
        username: spec.username,
        fullName: spec.fullName,
        passwordHash,
        role: spec.role,
        picId,
        isActive: true,
      },
      update: {
        fullName: spec.fullName,
        role: spec.role,
        picId,
        isActive: true,
      },
    });
  }

  console.log(
    `[prisma:seed] Upserted ${DEFAULT_USERS.length} default user accounts (faiq, andhini, faisal, silvia, hendra)`,
  );
}

async function main() {
  const excelPath = path.resolve(process.cwd(), "excel/rpa-management.xlsx");
  const res = await importWorkbookFromFile(prisma, excelPath, { dryRun: false });
  console.log(
    `[prisma:seed] Imported ${res.report.fileName} (batch=${res.batchId}) — projects=${res.report.parsedCounts.manageRpaProjects}+${res.report.parsedCounts.unregisteredProjects}, tasks=${res.stats.tasks.created + res.stats.tasks.unchanged}, robots=${res.report.parsedCounts.manageRobotJobs}`,
  );

  await seedUsers();
}

main()
  .catch((err) => {
    console.error("[prisma:seed] Failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
