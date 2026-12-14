import { execSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { PrismaClient, UserRole } from "@prisma/client";
import { __setSessionUserForTests, SessionUser } from "@/lib/auth";
import { __setPrismaClientForTests } from "@/lib/prisma";

export const TEST_ADMIN_USER: SessionUser = {
  id: "usr-test-admin",
  username: "faiq",
  fullName: "Muhammad Faiq Ardyanto Putro",
  role: UserRole.ADMIN,
  picId: null,
};

function resolveBaseDatabaseUrl(): string {
  if (process.env.DATABASE_URL && process.env.DATABASE_URL.startsWith("postgres")) {
    return process.env.DATABASE_URL;
  }
  const envPath = path.resolve(process.cwd(), ".env");
  if (fs.existsSync(envPath)) {
    const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      if (key === "DATABASE_URL") {
        let val = trimmed.slice(eq + 1).trim();
        if (
          (val.startsWith('"') && val.endsWith('"')) ||
          (val.startsWith("'") && val.endsWith("'"))
        ) {
          val = val.slice(1, -1);
        }
        return val;
      }
    }
  }
  throw new Error("PostgreSQL DATABASE_URL is not configured in environment or .env");
}

function buildIsolatedSchemaUrl(baseUrl: string, schemaName: string): string {
  const parsed = new URL(baseUrl);
  parsed.searchParams.set("schema", schemaName);
  return parsed.toString();
}

export interface PostgresTestDbHandle {
  prisma: PrismaClient;
  schemaName: string;
  dbUrl: string;
  cleanup: () => Promise<void>;
}

export async function setupPostgresTestDb(
  suitePrefix: string,
  options?: { bindGlobalClient?: boolean; bindAdminSession?: boolean },
): Promise<PostgresTestDbHandle> {
  const suffix = crypto.randomBytes(4).toString("hex");
  const safePrefix = suitePrefix.replace(/[^a-z0-9_]/gi, "_").toLowerCase();
  const schemaName = `vitest_${safePrefix}_${suffix}`;
  const baseUrl = resolveBaseDatabaseUrl();
  const dbUrl = buildIsolatedSchemaUrl(baseUrl, schemaName);

  execSync("npx prisma db push --skip-generate", {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: dbUrl },
    stdio: "pipe",
  });

  const prisma = new PrismaClient({
    datasources: { db: { url: dbUrl } },
  });

  if (options?.bindGlobalClient) {
    __setPrismaClientForTests(prisma);
  }
  if (options?.bindAdminSession) {
    __setSessionUserForTests(TEST_ADMIN_USER);
  }

  return {
    prisma,
    schemaName,
    dbUrl,
    cleanup: async () => {
      if (options?.bindAdminSession) {
        __setSessionUserForTests(undefined);
      }
      try {
        await prisma.$executeRawUnsafe(
          `DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`,
        );
      } finally {
        await prisma.$disconnect();
      }
    },
  };
}
