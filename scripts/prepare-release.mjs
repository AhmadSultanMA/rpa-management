import { cpSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const standaloneDir = path.join(root, ".next", "standalone");
const serverEntry = path.join(standaloneDir, "server.js");

if (!existsSync(serverEntry)) {
  console.error(
    "[build:release] .next/standalone/server.js not found. Make sure `output: \"standalone\"` is enabled in next.config.ts and `next build` succeeded.",
  );
  process.exit(1);
}

// 1. Copy .next/static -> .next/standalone/.next/static (required by Next.js standalone)
const staticSrc = path.join(root, ".next", "static");
const staticDest = path.join(standaloneDir, ".next", "static");
if (existsSync(staticSrc)) {
  mkdirSync(path.dirname(staticDest), { recursive: true });
  cpSync(staticSrc, staticDest, { recursive: true, force: true });
  console.log("[build:release] Copied .next/static -> .next/standalone/.next/static");
}

// 2. Copy public/ -> .next/standalone/public
const publicSrc = path.join(root, "public");
const publicDest = path.join(standaloneDir, "public");
if (existsSync(publicSrc)) {
  cpSync(publicSrc, publicDest, { recursive: true, force: true });
  console.log("[build:release] Copied public/ -> .next/standalone/public");
}

// 3. Copy prisma/schema.prisma -> .next/standalone/prisma/schema.prisma
const schemaSrc = path.join(root, "prisma", "schema.prisma");
const schemaDest = path.join(standaloneDir, "prisma", "schema.prisma");
if (existsSync(schemaSrc)) {
  mkdirSync(path.dirname(schemaDest), { recursive: true });
  cpSync(schemaSrc, schemaDest, { force: true });
  console.log("[build:release] Copied prisma/schema.prisma -> .next/standalone/prisma/schema.prisma");
}

// 4. Ensure all generated Prisma Query Engines (including Linux debian/rhel binaries)
//    are copied into .next/standalone/node_modules/.prisma/client
const prismaSrc = path.join(root, "node_modules", ".prisma", "client");
const prismaDest = path.join(standaloneDir, "node_modules", ".prisma", "client");
if (existsSync(prismaSrc)) {
  mkdirSync(prismaDest, { recursive: true });
  cpSync(prismaSrc, prismaDest, {
    recursive: true,
    force: true,
    filter: (src) => !/\.tmp\d+$/i.test(src),
  });
  const engines = readdirSync(prismaDest).filter((f) => f.includes("query_engine"));
  console.log(
    `[build:release] Synced Prisma client + engines (${engines.join(", ") || "none"})`,
  );
  if (!engines.some((f) => f.endsWith(".so.node"))) {
    console.warn(
      "[build:release] WARNING: Linux Prisma Query Engine (*.so.node) not found. If running on Windows, stop `npm run dev` and re-run `npm run build:release` so `prisma generate` can download Linux binaries.",
    );
  }
}

console.log(
  "[build:release] Standalone release bundle ready at .next/standalone/",
);
