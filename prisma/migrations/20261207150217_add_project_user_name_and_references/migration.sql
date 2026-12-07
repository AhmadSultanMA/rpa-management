-- AlterTable
ALTER TABLE "Project" ADD COLUMN "picUserName" TEXT;

-- CreateTable
CREATE TABLE "ProjectReference" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "folderName" TEXT NOT NULL,
    "folderUrl" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ProjectReference_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "ProjectReference_projectId_sortOrder_idx" ON "ProjectReference"("projectId", "sortOrder");
