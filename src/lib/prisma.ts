import { createRequire } from "node:module";
import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
};

function hasCurrentSchema(client: PrismaClient): boolean {
  return "projectReference" in (client as object);
}

export function resolvePrismaClient(cached?: PrismaClient): PrismaClient {
  if (cached && hasCurrentSchema(cached)) return cached;
  if (cached) {
    void cached.$disconnect().catch(() => {});
  }

  const log: Array<"warn" | "error"> =
    process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"];
  const direct = new PrismaClient({ log });
  if (hasCurrentSchema(direct)) return direct;

  void direct.$disconnect().catch(() => {});
  // Evict pre-migration @prisma/client & .prisma/client from Node's CJS cache during dev HMR
  try {
    const req = createRequire(import.meta.url);
    for (const key of Object.keys(req.cache)) {
      if (key.includes(".prisma") || key.includes("@prisma")) {
        delete req.cache[key];
      }
    }
    const { PrismaClient: ReloadedPrismaClient } = req("@prisma/client") as {
      PrismaClient: typeof PrismaClient;
    };
    return new ReloadedPrismaClient({ log });
  } catch {
    return new PrismaClient({ log });
  }
}

export let prisma: PrismaClient = resolvePrismaClient(globalForPrisma.prisma);

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}

/** Used only by automated Vitest suites to bind actions to an isolated temp SQLite DB. */
export function __setPrismaClientForTests(client: PrismaClient): void {
  prisma = client;
}
