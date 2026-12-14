import { copyFileSync, existsSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
  prismaSchemaStamp?: string;
};

interface PrismaRuntimeModelShape {
  _runtimeDataModel?: {
    models?: {
      Project?: {
        fields?: Array<{ name: string }>;
      };
    };
  };
}

function syncGeneratedSchemaAndGetStamp(): string {
  try {
    const srcSchema = join(process.cwd(), "prisma", "schema.prisma");
    const srcStat = statSync(srcSchema);
    if (process.env.NODE_ENV !== "production") {
      const genSchema = join(
        process.cwd(),
        "node_modules",
        ".prisma",
        "client",
        "schema.prisma",
      );
      const genSize = existsSync(genSchema) ? statSync(genSchema).size : -1;
      if (genSize !== srcStat.size) {
        copyFileSync(srcSchema, genSchema);
      }
    }
    return `${srcStat.size}:${Math.trunc(srcStat.mtimeMs)}`;
  } catch {
    return "default";
  }
}

function hasCurrentSchema(client: PrismaClient): boolean {
  if (
    !("user" in (client as object)) ||
    !("projectReference" in (client as object)) ||
    !("projectInterconnection" in (client as object))
  ) {
    return false;
  }
  const projectFields = (client as unknown as PrismaRuntimeModelShape)
    ._runtimeDataModel?.models?.Project?.fields;
  return Array.isArray(projectFields)
    ? projectFields.some((f) => f.name === "references") &&
        projectFields.some((f) => f.name === "interconnections") &&
        projectFields.some((f) => f.name === "costEfficiencyBefore")
    : true;
}

export function resolvePrismaClient(
  cached?: PrismaClient,
  cachedStamp?: string,
  expectedStamp?: string,
): PrismaClient {
  if (cached && hasCurrentSchema(cached) && cachedStamp === expectedStamp) {
    return cached;
  }
  if (cached) {
    void cached.$disconnect().catch(() => {});
  }

  const log: Array<"warn" | "error"> =
    process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"];

  // Use named imports (join/createRequire) and direct .prisma/client/default.js path
  // so Turbopack SSR CJS externals never hit undefined `.default` or stale symlinked @prisma/client-*
  try {
    const req = createRequire(join(process.cwd(), "package.json"));
    for (const key of Object.keys(req.cache)) {
      if (key.includes(".prisma") || key.includes("@prisma")) {
        delete req.cache[key];
      }
    }
    const dotPrismaEntry = join(
      process.cwd(),
      "node_modules",
      ".prisma",
      "client",
      "default.js",
    );
    const loaded = (
      existsSync(dotPrismaEntry) ? req(dotPrismaEntry) : req("@prisma/client")
    ) as { PrismaClient: typeof PrismaClient };
    const fresh = new loaded.PrismaClient({ log });
    if (hasCurrentSchema(fresh)) return fresh;
    void fresh.$disconnect().catch(() => {});
  } catch {
    // Fallback to static import below
  }

  return new PrismaClient({ log });
}

const currentStamp = syncGeneratedSchemaAndGetStamp();

export let prisma: PrismaClient = resolvePrismaClient(
  globalForPrisma.prisma,
  globalForPrisma.prismaSchemaStamp,
  currentStamp,
);

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
  globalForPrisma.prismaSchemaStamp = currentStamp;
}

/** Used only by automated Vitest suites to bind actions to an isolated temp SQLite DB. */
export function __setPrismaClientForTests(client: PrismaClient): void {
  prisma = client;
}
