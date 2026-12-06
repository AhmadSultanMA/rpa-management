-- CreateTable
CREATE TABLE "Pic" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sourceKey" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "email" TEXT,
    "role" TEXT NOT NULL DEFAULT 'DEVELOPER',
    "team" TEXT NOT NULL DEFAULT 'OTHER',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "PicAlias" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "alias" TEXT NOT NULL,
    "picId" TEXT NOT NULL,
    CONSTRAINT "PicAlias_picId_fkey" FOREIGN KEY ("picId") REFERENCES "Pic" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Project" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectCode" TEXT NOT NULL,
    "sourceKey" TEXT NOT NULL,
    "projectName" TEXT NOT NULL,
    "businessUnit" TEXT,
    "lifecycleStatus" TEXT NOT NULL DEFAULT 'NOT_STARTED',
    "priority" TEXT NOT NULL DEFAULT 'MEDIUM',
    "description" TEXT,
    "interconnection" TEXT,
    "requiredSoftware" TEXT,
    "productOwnerUnit" TEXT,
    "picUserContact" TEXT,
    "picPmoName" TEXT,
    "picPmName" TEXT,
    "leadPicId" TEXT,
    "picIdgName" TEXT,
    "crName" TEXT,
    "crDate" DATETIME,
    "projectRefCode" TEXT,
    "projectRefRaw" TEXT,
    "startDate" DATETIME,
    "endDate" DATETIME,
    "targetGoLiveDate" DATETIME,
    "goLiveDate" DATETIME,
    "packageVersion" TEXT,
    "progressNote" TEXT,
    "overallProgress" INTEGER NOT NULL DEFAULT 0,
    "recommendedStatus" TEXT,
    "isUnregistered" BOOLEAN NOT NULL DEFAULT false,
    "dataQualityFlags" JSONB,
    "manualWebOverride" BOOLEAN NOT NULL DEFAULT false,
    "sourceRowRef" TEXT,
    "excelUpdatedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Project_leadPicId_fkey" FOREIGN KEY ("leadPicId") REFERENCES "Pic" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ProjectAlias" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "alias" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    CONSTRAINT "ProjectAlias_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ProjectTimeline" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "phase" TEXT NOT NULL,
    "picId" TEXT,
    "startDate" DATETIME,
    "endDate" DATETIME,
    "progressPct" INTEGER NOT NULL DEFAULT 0,
    "phaseStatus" TEXT NOT NULL DEFAULT 'NONE',
    "timelineStatus" TEXT NOT NULL DEFAULT 'On Track',
    "note" TEXT,
    "isApplicable" BOOLEAN NOT NULL DEFAULT true,
    "datesLocked" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "ProjectTimeline_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ProjectTimeline_picId_fkey" FOREIGN KEY ("picId") REFERENCES "Pic" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ToDoTask" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sourceKey" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "timelineId" TEXT,
    "picId" TEXT,
    "taskTitle" TEXT NOT NULL,
    "priority" TEXT NOT NULL DEFAULT 'MEDIUM',
    "complexity" TEXT,
    "stage" TEXT,
    "status" TEXT NOT NULL DEFAULT 'TODO',
    "startDate" DATETIME,
    "dueDate" DATETIME,
    "manDays" INTEGER,
    "baselineStart" DATETIME,
    "baselineEnd" DATETIME,
    "baselinePicId" TEXT,
    "isRebaselined" BOOLEAN NOT NULL DEFAULT false,
    "progressPct" INTEGER NOT NULL DEFAULT 0,
    "lastActivity" TEXT,
    "lastActivityDate" DATETIME,
    "businessGroup" TEXT,
    "productOwner" TEXT,
    "crNumber" TEXT,
    "projectRefCode" TEXT,
    "checklist" JSONB,
    "blockerNotes" TEXT,
    "scheduleWarning" BOOLEAN NOT NULL DEFAULT false,
    "origin" TEXT NOT NULL DEFAULT 'TODO_SHEET',
    "manualWebOverride" BOOLEAN NOT NULL DEFAULT false,
    "sourceRowRef" TEXT,
    "excelUpdatedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ToDoTask_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ToDoTask_timelineId_fkey" FOREIGN KEY ("timelineId") REFERENCES "ProjectTimeline" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "ToDoTask_picId_fkey" FOREIGN KEY ("picId") REFERENCES "Pic" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "ToDoTask_baselinePicId_fkey" FOREIGN KEY ("baselinePicId") REFERENCES "Pic" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ServerNode" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sourceKey" TEXT NOT NULL,
    "ipAddress" TEXT NOT NULL,
    "hostname" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "environment" TEXT NOT NULL,
    "site" TEXT,
    "location" TEXT,
    "osVersion" TEXT,
    "uipathVersion" TEXT,
    "cpuCores" INTEGER,
    "ramGb" INTEGER,
    "storageGb" REAL,
    "diskRaw" TEXT,
    "supportApps" JSONB,
    "levelUser" TEXT,
    "macAddress" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "notes" TEXT,
    "infraPicId" TEXT,
    "sourceRowRef" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ServerNode_infraPicId_fkey" FOREIGN KEY ("infraPicId") REFERENCES "Pic" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "License" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "licenseCode" TEXT NOT NULL,
    "vendor" TEXT NOT NULL,
    "licenseType" TEXT NOT NULL,
    "account" TEXT,
    "startDate" DATETIME,
    "expiryDate" DATETIME,
    "serverId" TEXT,
    "targetHost" TEXT,
    "targetIp" TEXT,
    "notes" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "License_serverId_fkey" FOREIGN KEY ("serverId") REFERENCES "ServerNode" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "SftpEndpoint" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sourceKey" TEXT NOT NULL,
    "host" TEXT NOT NULL,
    "port" INTEGER,
    "type" TEXT,
    "description" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "Robot" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sourceKey" TEXT NOT NULL,
    "robotName" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "serverId" TEXT,
    "licenseId" TEXT,
    "scheduleFrequency" TEXT NOT NULL DEFAULT 'DAILY',
    "scheduleText" TEXT,
    "activeDays" JSONB NOT NULL,
    "monthDays" JSONB,
    "intervalMinutes" INTEGER,
    "windowStartMin" INTEGER,
    "windowEndMin" INTEGER,
    "durationMinutes" INTEGER NOT NULL DEFAULT 30,
    "durationIsDefault" BOOLEAN NOT NULL DEFAULT true,
    "operationalStatus" TEXT NOT NULL DEFAULT 'PLANNED',
    "publishedDate" DATETIME,
    "notes" TEXT,
    "needsReview" BOOLEAN NOT NULL DEFAULT false,
    "reviewReasons" JSONB,
    "sourceRowRef" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Robot_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Robot_serverId_fkey" FOREIGN KEY ("serverId") REFERENCES "ServerNode" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Robot_licenseId_fkey" FOREIGN KEY ("licenseId") REFERENCES "License" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "RobotRunSlot" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "robotId" TEXT NOT NULL,
    "startMinute" INTEGER NOT NULL,
    CONSTRAINT "RobotRunSlot_robotId_fkey" FOREIGN KEY ("robotId") REFERENCES "Robot" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ImportBatch" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "fileName" TEXT NOT NULL,
    "fileSha256" TEXT NOT NULL,
    "excelModifiedAt" DATETIME,
    "mode" TEXT NOT NULL,
    "dryRun" BOOLEAN NOT NULL DEFAULT false,
    "stats" JSONB NOT NULL,
    "report" JSONB NOT NULL,
    "actorPicId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "SyncAuditLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "changedById" TEXT,
    "batchId" TEXT,
    "diffPayload" JSONB,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SyncAuditLog_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "ImportBatch" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ConflictReview" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "batchId" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "excelValue" JSONB NOT NULL,
    "webValue" JSONB NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'PENDING',
    "resolvedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ConflictReview_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "ImportBatch" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "AppSetting" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "value" JSONB NOT NULL,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "Pic_sourceKey_key" ON "Pic"("sourceKey");

-- CreateIndex
CREATE UNIQUE INDEX "Pic_email_key" ON "Pic"("email");

-- CreateIndex
CREATE UNIQUE INDEX "PicAlias_alias_key" ON "PicAlias"("alias");

-- CreateIndex
CREATE UNIQUE INDEX "Project_projectCode_key" ON "Project"("projectCode");

-- CreateIndex
CREATE UNIQUE INDEX "Project_sourceKey_key" ON "Project"("sourceKey");

-- CreateIndex
CREATE INDEX "Project_lifecycleStatus_idx" ON "Project"("lifecycleStatus");

-- CreateIndex
CREATE INDEX "Project_businessUnit_idx" ON "Project"("businessUnit");

-- CreateIndex
CREATE INDEX "Project_projectRefCode_idx" ON "Project"("projectRefCode");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectAlias_alias_key" ON "ProjectAlias"("alias");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectTimeline_projectId_phase_key" ON "ProjectTimeline"("projectId", "phase");

-- CreateIndex
CREATE UNIQUE INDEX "ToDoTask_sourceKey_key" ON "ToDoTask"("sourceKey");

-- CreateIndex
CREATE INDEX "ToDoTask_picId_startDate_dueDate_idx" ON "ToDoTask"("picId", "startDate", "dueDate");

-- CreateIndex
CREATE INDEX "ToDoTask_projectId_idx" ON "ToDoTask"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "ServerNode_sourceKey_key" ON "ServerNode"("sourceKey");

-- CreateIndex
CREATE INDEX "ServerNode_ipAddress_idx" ON "ServerNode"("ipAddress");

-- CreateIndex
CREATE UNIQUE INDEX "ServerNode_ipAddress_hostname_key" ON "ServerNode"("ipAddress", "hostname");

-- CreateIndex
CREATE UNIQUE INDEX "License_licenseCode_key" ON "License"("licenseCode");

-- CreateIndex
CREATE UNIQUE INDEX "SftpEndpoint_sourceKey_key" ON "SftpEndpoint"("sourceKey");

-- CreateIndex
CREATE UNIQUE INDEX "Robot_sourceKey_key" ON "Robot"("sourceKey");

-- CreateIndex
CREATE UNIQUE INDEX "RobotRunSlot_robotId_startMinute_key" ON "RobotRunSlot"("robotId", "startMinute");

-- CreateIndex
CREATE INDEX "ImportBatch_fileSha256_idx" ON "ImportBatch"("fileSha256");

-- CreateIndex
CREATE INDEX "SyncAuditLog_entityType_entityId_idx" ON "SyncAuditLog"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "SyncAuditLog_createdAt_idx" ON "SyncAuditLog"("createdAt");

-- CreateIndex
CREATE INDEX "ConflictReview_state_idx" ON "ConflictReview"("state");
