-- Dziennik agencji (wpisy + zdjęcia), interesariusze spoza Sejmu, procesy śledzone ręcznie
-- z kamieniami milowymi; SearchChunk.clientIds (dokumenty udostępnione konkretnym klientom).

-- CreateEnum
CREATE TYPE "RecordVisibility" AS ENUM ('AGENCY', 'SHARED');

-- CreateEnum
CREATE TYPE "JournalEntryType" AS ENUM ('NOTATKA', 'SPOTKANIE', 'WYDARZENIE', 'PROTEST', 'INFORMACJA', 'ZDJECIE');

-- CreateEnum
CREATE TYPE "StakeholderType" AS ENUM ('POLITYK', 'PARTIA', 'ORGANIZACJA', 'FIRMA', 'URZAD', 'RUCH', 'EKSPERT', 'MEDIA');

-- CreateEnum
CREATE TYPE "TrackedProcessStatus" AS ENUM ('PLANOWANY', 'W_TOKU', 'ZAKONCZONY', 'WSTRZYMANY');

-- CreateEnum
CREATE TYPE "MilestoneStatus" AS ENUM ('PLANOWANY', 'ZREALIZOWANY', 'OPOZNIONY', 'ODWOLANY');

-- AlterTable
ALTER TABLE "SearchChunk" ADD COLUMN     "clientIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "JournalEntry" (
    "id" TEXT NOT NULL,
    "type" "JournalEntryType" NOT NULL DEFAULT 'NOTATKA',
    "title" TEXT NOT NULL,
    "body" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "place" TEXT,
    "links" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "visibility" "RecordVisibility" NOT NULL DEFAULT 'AGENCY',
    "authorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JournalEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JournalAttachment" (
    "id" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "storagePath" TEXT NOT NULL,
    "originalName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JournalAttachment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Stakeholder" (
    "id" TEXT NOT NULL,
    "type" "StakeholderType" NOT NULL,
    "name" TEXT NOT NULL,
    "role" TEXT,
    "organization" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "website" TEXT,
    "notes" TEXT,
    "mpId" TEXT,
    "visibility" "RecordVisibility" NOT NULL DEFAULT 'AGENCY',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Stakeholder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TrackedProcess" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "region" TEXT NOT NULL DEFAULT 'PL',
    "status" "TrackedProcessStatus" NOT NULL DEFAULT 'W_TOKU',
    "startDate" TIMESTAMP(3),
    "endDate" TIMESTAMP(3),
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "visibility" "RecordVisibility" NOT NULL DEFAULT 'AGENCY',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TrackedProcess_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProcessMilestone" (
    "id" TEXT NOT NULL,
    "processId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "plannedDate" TIMESTAMP(3),
    "actualDate" TIMESTAMP(3),
    "status" "MilestoneStatus" NOT NULL DEFAULT 'PLANOWANY',
    "itemId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProcessMilestone_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "_DomainToJournalEntry" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,

    CONSTRAINT "_DomainToJournalEntry_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateTable
CREATE TABLE "_DomainToStakeholder" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,

    CONSTRAINT "_DomainToStakeholder_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateTable
CREATE TABLE "_DomainToTrackedProcess" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,

    CONSTRAINT "_DomainToTrackedProcess_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateTable
CREATE TABLE "_ClientToJournalEntry" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,

    CONSTRAINT "_ClientToJournalEntry_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateTable
CREATE TABLE "_ClientToStakeholder" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,

    CONSTRAINT "_ClientToStakeholder_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateTable
CREATE TABLE "_ClientToTrackedProcess" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,

    CONSTRAINT "_ClientToTrackedProcess_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateTable
CREATE TABLE "_MonitoringItemToTrackedProcess" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,

    CONSTRAINT "_MonitoringItemToTrackedProcess_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateTable
CREATE TABLE "_JournalEntryToMp" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,

    CONSTRAINT "_JournalEntryToMp_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateTable
CREATE TABLE "_JournalEntryToStakeholder" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,

    CONSTRAINT "_JournalEntryToStakeholder_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateTable
CREATE TABLE "_JournalEntryToMonitoringItem" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,

    CONSTRAINT "_JournalEntryToMonitoringItem_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateTable
CREATE TABLE "_JournalEntryToTrackedProcess" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,

    CONSTRAINT "_JournalEntryToTrackedProcess_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateTable
CREATE TABLE "_StakeholderToTrackedProcess" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,

    CONSTRAINT "_StakeholderToTrackedProcess_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateIndex
CREATE INDEX "JournalEntry_occurredAt_idx" ON "JournalEntry"("occurredAt");

-- CreateIndex
CREATE INDEX "JournalEntry_type_occurredAt_idx" ON "JournalEntry"("type", "occurredAt");

-- CreateIndex
CREATE INDEX "JournalEntry_tags_idx" ON "JournalEntry" USING GIN ("tags");

-- CreateIndex
CREATE UNIQUE INDEX "JournalAttachment_storagePath_key" ON "JournalAttachment"("storagePath");

-- CreateIndex
CREATE INDEX "JournalAttachment_entryId_idx" ON "JournalAttachment"("entryId");

-- CreateIndex
CREATE INDEX "Stakeholder_type_idx" ON "Stakeholder"("type");

-- CreateIndex
CREATE INDEX "Stakeholder_name_idx" ON "Stakeholder"("name");

-- CreateIndex
CREATE INDEX "Stakeholder_mpId_idx" ON "Stakeholder"("mpId");

-- CreateIndex
CREATE INDEX "TrackedProcess_status_idx" ON "TrackedProcess"("status");

-- CreateIndex
CREATE INDEX "ProcessMilestone_processId_idx" ON "ProcessMilestone"("processId");

-- CreateIndex
CREATE INDEX "ProcessMilestone_plannedDate_idx" ON "ProcessMilestone"("plannedDate");

-- CreateIndex
CREATE INDEX "ProcessMilestone_actualDate_idx" ON "ProcessMilestone"("actualDate");

-- CreateIndex
CREATE INDEX "_DomainToJournalEntry_B_index" ON "_DomainToJournalEntry"("B");

-- CreateIndex
CREATE INDEX "_DomainToStakeholder_B_index" ON "_DomainToStakeholder"("B");

-- CreateIndex
CREATE INDEX "_DomainToTrackedProcess_B_index" ON "_DomainToTrackedProcess"("B");

-- CreateIndex
CREATE INDEX "_ClientToJournalEntry_B_index" ON "_ClientToJournalEntry"("B");

-- CreateIndex
CREATE INDEX "_ClientToStakeholder_B_index" ON "_ClientToStakeholder"("B");

-- CreateIndex
CREATE INDEX "_ClientToTrackedProcess_B_index" ON "_ClientToTrackedProcess"("B");

-- CreateIndex
CREATE INDEX "_MonitoringItemToTrackedProcess_B_index" ON "_MonitoringItemToTrackedProcess"("B");

-- CreateIndex
CREATE INDEX "_JournalEntryToMp_B_index" ON "_JournalEntryToMp"("B");

-- CreateIndex
CREATE INDEX "_JournalEntryToStakeholder_B_index" ON "_JournalEntryToStakeholder"("B");

-- CreateIndex
CREATE INDEX "_JournalEntryToMonitoringItem_B_index" ON "_JournalEntryToMonitoringItem"("B");

-- CreateIndex
CREATE INDEX "_JournalEntryToTrackedProcess_B_index" ON "_JournalEntryToTrackedProcess"("B");

-- CreateIndex
CREATE INDEX "_StakeholderToTrackedProcess_B_index" ON "_StakeholderToTrackedProcess"("B");

-- AddForeignKey
ALTER TABLE "JournalEntry" ADD CONSTRAINT "JournalEntry_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalAttachment" ADD CONSTRAINT "JournalAttachment_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "JournalEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Stakeholder" ADD CONSTRAINT "Stakeholder_mpId_fkey" FOREIGN KEY ("mpId") REFERENCES "Mp"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProcessMilestone" ADD CONSTRAINT "ProcessMilestone_processId_fkey" FOREIGN KEY ("processId") REFERENCES "TrackedProcess"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProcessMilestone" ADD CONSTRAINT "ProcessMilestone_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "MonitoringItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_DomainToJournalEntry" ADD CONSTRAINT "_DomainToJournalEntry_A_fkey" FOREIGN KEY ("A") REFERENCES "Domain"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_DomainToJournalEntry" ADD CONSTRAINT "_DomainToJournalEntry_B_fkey" FOREIGN KEY ("B") REFERENCES "JournalEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_DomainToStakeholder" ADD CONSTRAINT "_DomainToStakeholder_A_fkey" FOREIGN KEY ("A") REFERENCES "Domain"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_DomainToStakeholder" ADD CONSTRAINT "_DomainToStakeholder_B_fkey" FOREIGN KEY ("B") REFERENCES "Stakeholder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_DomainToTrackedProcess" ADD CONSTRAINT "_DomainToTrackedProcess_A_fkey" FOREIGN KEY ("A") REFERENCES "Domain"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_DomainToTrackedProcess" ADD CONSTRAINT "_DomainToTrackedProcess_B_fkey" FOREIGN KEY ("B") REFERENCES "TrackedProcess"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_ClientToJournalEntry" ADD CONSTRAINT "_ClientToJournalEntry_A_fkey" FOREIGN KEY ("A") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_ClientToJournalEntry" ADD CONSTRAINT "_ClientToJournalEntry_B_fkey" FOREIGN KEY ("B") REFERENCES "JournalEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_ClientToStakeholder" ADD CONSTRAINT "_ClientToStakeholder_A_fkey" FOREIGN KEY ("A") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_ClientToStakeholder" ADD CONSTRAINT "_ClientToStakeholder_B_fkey" FOREIGN KEY ("B") REFERENCES "Stakeholder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_ClientToTrackedProcess" ADD CONSTRAINT "_ClientToTrackedProcess_A_fkey" FOREIGN KEY ("A") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_ClientToTrackedProcess" ADD CONSTRAINT "_ClientToTrackedProcess_B_fkey" FOREIGN KEY ("B") REFERENCES "TrackedProcess"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_MonitoringItemToTrackedProcess" ADD CONSTRAINT "_MonitoringItemToTrackedProcess_A_fkey" FOREIGN KEY ("A") REFERENCES "MonitoringItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_MonitoringItemToTrackedProcess" ADD CONSTRAINT "_MonitoringItemToTrackedProcess_B_fkey" FOREIGN KEY ("B") REFERENCES "TrackedProcess"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_JournalEntryToMp" ADD CONSTRAINT "_JournalEntryToMp_A_fkey" FOREIGN KEY ("A") REFERENCES "JournalEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_JournalEntryToMp" ADD CONSTRAINT "_JournalEntryToMp_B_fkey" FOREIGN KEY ("B") REFERENCES "Mp"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_JournalEntryToStakeholder" ADD CONSTRAINT "_JournalEntryToStakeholder_A_fkey" FOREIGN KEY ("A") REFERENCES "JournalEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_JournalEntryToStakeholder" ADD CONSTRAINT "_JournalEntryToStakeholder_B_fkey" FOREIGN KEY ("B") REFERENCES "Stakeholder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_JournalEntryToMonitoringItem" ADD CONSTRAINT "_JournalEntryToMonitoringItem_A_fkey" FOREIGN KEY ("A") REFERENCES "JournalEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_JournalEntryToMonitoringItem" ADD CONSTRAINT "_JournalEntryToMonitoringItem_B_fkey" FOREIGN KEY ("B") REFERENCES "MonitoringItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_JournalEntryToTrackedProcess" ADD CONSTRAINT "_JournalEntryToTrackedProcess_A_fkey" FOREIGN KEY ("A") REFERENCES "JournalEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_JournalEntryToTrackedProcess" ADD CONSTRAINT "_JournalEntryToTrackedProcess_B_fkey" FOREIGN KEY ("B") REFERENCES "TrackedProcess"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_StakeholderToTrackedProcess" ADD CONSTRAINT "_StakeholderToTrackedProcess_A_fkey" FOREIGN KEY ("A") REFERENCES "Stakeholder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_StakeholderToTrackedProcess" ADD CONSTRAINT "_StakeholderToTrackedProcess_B_fkey" FOREIGN KEY ("B") REFERENCES "TrackedProcess"("id") ON DELETE CASCADE ON UPDATE CASCADE;
