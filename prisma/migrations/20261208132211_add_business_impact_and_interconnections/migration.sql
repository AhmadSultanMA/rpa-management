-- AlterTable
ALTER TABLE "Project" ADD COLUMN "costEfficiencyAfter" TEXT;
ALTER TABLE "Project" ADD COLUMN "costEfficiencyBefore" TEXT;
ALTER TABLE "Project" ADD COLUMN "processAfter" TEXT;
ALTER TABLE "Project" ADD COLUMN "processBefore" TEXT;
ALTER TABLE "Project" ADD COLUMN "productivityAfter" TEXT;
ALTER TABLE "Project" ADD COLUMN "productivityBefore" TEXT;
ALTER TABLE "Project" ADD COLUMN "qualityRiskAfter" TEXT;
ALTER TABLE "Project" ADD COLUMN "qualityRiskBefore" TEXT;

-- CreateTable
CREATE TABLE "ProjectInterconnection" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "connectionName" TEXT NOT NULL,
    "ipAddress" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ProjectInterconnection_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "ProjectInterconnection_projectId_sortOrder_idx" ON "ProjectInterconnection"("projectId", "sortOrder");
