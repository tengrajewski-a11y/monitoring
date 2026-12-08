-- Rozszerzenie pgvector (wyszukiwanie semantyczne). Gdy serwer PostgreSQL nie ma
-- pgvectora (np. hosting bez tego pakietu), kolumna `embedding` powstaje jako
-- real[] i wyszukiwarka działa w trybie pełnotekstowym (EMBEDDINGS_PROVIDER=none).
DO $$ BEGIN
  CREATE EXTENSION IF NOT EXISTS vector;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'pgvector niedostępny — wyszukiwanie tylko pełnotekstowe';
END $$;

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('AGENCY', 'CLIENT', 'ADMIN');

-- CreateEnum
CREATE TYPE "SourceType" AS ENUM ('SEJM', 'RCL', 'EUR_LEX', 'MEDIA', 'SOCIAL');

-- CreateEnum
CREATE TYPE "ItemKind" AS ENUM ('USTAWA', 'ROZPORZADZENIE', 'PROJEKT', 'AKT_MP', 'DYREKTYWA_UE', 'ROZPORZADZENIE_UE', 'KOMUNIKAT_UE', 'WNIOSEK_UE', 'ARTYKUL_MEDIALNY', 'WPIS_SOCIAL', 'INNE');

-- CreateEnum
CREATE TYPE "ItemStatus" AS ENUM ('NOWY', 'W_TOKU', 'PRZYJETY', 'ODRZUCONY', 'OPUBLIKOWANY', 'WYCOFANY', 'NIEZNANY');

-- CreateEnum
CREATE TYPE "StatementSource" AS ENUM ('PLENARY', 'COMMITTEE');

-- CreateTable
CREATE TABLE "Domain" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "color" TEXT NOT NULL DEFAULT '#111111',
    "icon" TEXT,
    "order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Domain_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DomainKeyword" (
    "id" TEXT NOT NULL,
    "domainId" TEXT NOT NULL,
    "term" TEXT NOT NULL,

    CONSTRAINT "DomainKeyword_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Client" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Client_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClientDomain" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "domainId" TEXT NOT NULL,

    CONSTRAINT "ClientDomain_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT,
    "passwordHash" TEXT NOT NULL,
    "role" "UserRole" NOT NULL DEFAULT 'AGENCY',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "clientId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sessionVersion" INTEGER NOT NULL DEFAULT 0,
    "lastLoginAt" TIMESTAMP(3),

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MonitoringItem" (
    "id" TEXT NOT NULL,
    "source" "SourceType" NOT NULL,
    "externalId" TEXT NOT NULL,
    "kind" "ItemKind" NOT NULL DEFAULT 'INNE',
    "status" "ItemStatus" NOT NULL DEFAULT 'NIEZNANY',
    "title" TEXT NOT NULL,
    "summary" TEXT,
    "stage" TEXT,
    "institution" TEXT,
    "url" TEXT NOT NULL,
    "textUrl" TEXT,
    "documentDate" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "raw" TEXT,
    "isFallback" BOOLEAN NOT NULL DEFAULT false,
    "platform" TEXT,
    "author" TEXT,
    "metrics" JSONB,
    "matchedPhrases" TEXT[] DEFAULT ARRAY[]::TEXT[],

    CONSTRAINT "MonitoringItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ItemDomain" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "domainId" TEXT NOT NULL,

    CONSTRAINT "ItemDomain_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ItemEvent" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "date" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ItemEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IngestionLog" (
    "id" TEXT NOT NULL,
    "source" "SourceType" NOT NULL,
    "platform" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "status" TEXT NOT NULL,
    "itemsFound" INTEGER NOT NULL DEFAULT 0,
    "itemsNew" INTEGER NOT NULL DEFAULT 0,
    "itemsUpdated" INTEGER NOT NULL DEFAULT 0,
    "errorMessage" TEXT,
    "connector" TEXT,
    "mode" TEXT,

    CONSTRAINT "IngestionLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Committee" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameGenitive" TEXT,
    "type" TEXT,
    "scope" TEXT,
    "phone" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "isFallback" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Committee_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CommitteeSitting" (
    "id" TEXT NOT NULL,
    "committeeId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "date" TIMESTAMP(3),
    "agenda" TEXT,
    "remoteUrl" TEXT,
    "transcript" TEXT,
    "isFallback" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startTime" TIMESTAMP(3),
    "endTime" TIMESTAMP(3),
    "status" TEXT,
    "closed" BOOLEAN NOT NULL DEFAULT false,
    "room" TEXT,
    "videoUrl" TEXT,
    "recordText" TEXT,
    "recordUrl" TEXT,
    "recordPdfUrl" TEXT,
    "recordFetchedAt" TIMESTAMP(3),
    "recordCheckedAt" TIMESTAMP(3),

    CONSTRAINT "CommitteeSitting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CommitteeMember" (
    "id" TEXT NOT NULL,
    "committeeId" TEXT NOT NULL,
    "mpId" TEXT NOT NULL,
    "function" TEXT,
    "club" TEXT,
    "joinDate" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CommitteeMember_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Club" (
    "id" TEXT NOT NULL,
    "term" INTEGER NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "fax" TEXT,
    "membersCount" INTEGER,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Club_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Mp" (
    "id" TEXT NOT NULL,
    "term" INTEGER NOT NULL,
    "sejmId" INTEGER NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "firstLastName" TEXT NOT NULL,
    "lastFirstName" TEXT NOT NULL,
    "genitiveName" TEXT,
    "club" TEXT,
    "districtNum" INTEGER,
    "districtName" TEXT,
    "voivodeship" TEXT,
    "email" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "inactiveCause" TEXT,
    "profession" TEXT,
    "numberOfVotes" INTEGER,
    "photoUrl" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Mp_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlenarySitting" (
    "id" TEXT NOT NULL,
    "term" INTEGER NOT NULL,
    "number" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "dates" TIMESTAMP(3)[],
    "firstDate" TIMESTAMP(3),
    "agendaText" TEXT,
    "current" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlenarySitting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlenaryDay" (
    "id" TEXT NOT NULL,
    "sittingId" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "statementsCount" INTEGER NOT NULL DEFAULT 0,
    "transcriptPdfUrl" TEXT,
    "videoUrl" TEXT,
    "videoStreamUrl" TEXT,
    "checkedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlenaryDay_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Statement" (
    "id" TEXT NOT NULL,
    "seq" SERIAL NOT NULL,
    "source" "StatementSource" NOT NULL,
    "term" INTEGER NOT NULL,
    "plenaryDayId" TEXT,
    "committeeSittingId" TEXT,
    "num" INTEGER NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "speakerName" TEXT NOT NULL,
    "speakerFunction" TEXT,
    "club" TEXT,
    "mpId" TEXT,
    "rapporteur" BOOLEAN NOT NULL DEFAULT false,
    "secretary" BOOLEAN NOT NULL DEFAULT false,
    "unspoken" BOOLEAN NOT NULL DEFAULT false,
    "startTime" TIMESTAMP(3),
    "endTime" TIMESTAMP(3),
    "agendaItem" TEXT,
    "text" TEXT,
    "textLength" INTEGER NOT NULL DEFAULT 0,
    "url" TEXT NOT NULL,
    "videoUrl" TEXT,
    "searchVector" tsvector,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Statement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SearchChunk" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "refId" TEXT NOT NULL,
    "chunkIndex" INTEGER NOT NULL,
    "docType" TEXT NOT NULL,
    "source" TEXT,
    "title" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "date" TIMESTAMP(3),
    "domainIds" TEXT[],
    "visibility" TEXT NOT NULL DEFAULT 'domain',
    "meta" JSONB,
    "tsv" tsvector,
    "embeddingDims" INTEGER,
    "embeddingModel" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SearchChunk_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SearchDocument" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "refId" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "chunkCount" INTEGER NOT NULL,
    "embeddingModel" TEXT,
    "indexedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SearchDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WatchPhrase" (
    "id" TEXT NOT NULL,
    "phrase" TEXT NOT NULL,
    "clientId" TEXT,
    "domainId" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "region" TEXT NOT NULL DEFAULT 'pl',
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WatchPhrase_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Domain_slug_key" ON "Domain"("slug");

-- CreateIndex
CREATE INDEX "DomainKeyword_term_idx" ON "DomainKeyword"("term");

-- CreateIndex
CREATE UNIQUE INDEX "DomainKeyword_domainId_term_key" ON "DomainKeyword"("domainId", "term");

-- CreateIndex
CREATE UNIQUE INDEX "Client_slug_key" ON "Client"("slug");

-- CreateIndex
CREATE INDEX "ClientDomain_domainId_idx" ON "ClientDomain"("domainId");

-- CreateIndex
CREATE UNIQUE INDEX "ClientDomain_clientId_domainId_key" ON "ClientDomain"("clientId", "domainId");

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX "User_clientId_idx" ON "User"("clientId");

-- CreateIndex
CREATE INDEX "MonitoringItem_source_idx" ON "MonitoringItem"("source");

-- CreateIndex
CREATE INDEX "MonitoringItem_documentDate_idx" ON "MonitoringItem"("documentDate");

-- CreateIndex
CREATE INDEX "MonitoringItem_status_idx" ON "MonitoringItem"("status");

-- CreateIndex
CREATE INDEX "MonitoringItem_platform_idx" ON "MonitoringItem"("platform");

-- CreateIndex
CREATE INDEX "MonitoringItem_source_publishedAt_idx" ON "MonitoringItem"("source", "publishedAt");

-- CreateIndex
CREATE INDEX "MonitoringItem_publishedAt_idx" ON "MonitoringItem"("publishedAt");

-- CreateIndex
CREATE INDEX "MonitoringItem_createdAt_idx" ON "MonitoringItem"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "MonitoringItem_source_externalId_key" ON "MonitoringItem"("source", "externalId");

-- CreateIndex
CREATE INDEX "ItemDomain_domainId_idx" ON "ItemDomain"("domainId");

-- CreateIndex
CREATE UNIQUE INDEX "ItemDomain_itemId_domainId_key" ON "ItemDomain"("itemId", "domainId");

-- CreateIndex
CREATE INDEX "ItemEvent_itemId_idx" ON "ItemEvent"("itemId");

-- CreateIndex
CREATE INDEX "ItemEvent_date_idx" ON "ItemEvent"("date");

-- CreateIndex
CREATE INDEX "ItemEvent_createdAt_idx" ON "ItemEvent"("createdAt");

-- CreateIndex
CREATE INDEX "IngestionLog_startedAt_idx" ON "IngestionLog"("startedAt");

-- CreateIndex
CREATE INDEX "IngestionLog_source_startedAt_idx" ON "IngestionLog"("source", "startedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Committee_code_key" ON "Committee"("code");

-- CreateIndex
CREATE INDEX "CommitteeSitting_date_idx" ON "CommitteeSitting"("date");

-- CreateIndex
CREATE INDEX "CommitteeSitting_recordFetchedAt_idx" ON "CommitteeSitting"("recordFetchedAt");

-- CreateIndex
CREATE UNIQUE INDEX "CommitteeSitting_committeeId_number_key" ON "CommitteeSitting"("committeeId", "number");

-- CreateIndex
CREATE INDEX "CommitteeMember_mpId_idx" ON "CommitteeMember"("mpId");

-- CreateIndex
CREATE UNIQUE INDEX "CommitteeMember_committeeId_mpId_key" ON "CommitteeMember"("committeeId", "mpId");

-- CreateIndex
CREATE UNIQUE INDEX "Club_term_code_key" ON "Club"("term", "code");

-- CreateIndex
CREATE INDEX "Mp_club_idx" ON "Mp"("club");

-- CreateIndex
CREATE INDEX "Mp_lastName_idx" ON "Mp"("lastName");

-- CreateIndex
CREATE UNIQUE INDEX "Mp_term_sejmId_key" ON "Mp"("term", "sejmId");

-- CreateIndex
CREATE INDEX "PlenarySitting_firstDate_idx" ON "PlenarySitting"("firstDate");

-- CreateIndex
CREATE UNIQUE INDEX "PlenarySitting_term_number_key" ON "PlenarySitting"("term", "number");

-- CreateIndex
CREATE INDEX "PlenaryDay_date_idx" ON "PlenaryDay"("date");

-- CreateIndex
CREATE UNIQUE INDEX "PlenaryDay_sittingId_date_key" ON "PlenaryDay"("sittingId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "Statement_seq_key" ON "Statement"("seq");

-- CreateIndex
CREATE INDEX "Statement_date_idx" ON "Statement"("date");

-- CreateIndex
CREATE INDEX "Statement_mpId_date_idx" ON "Statement"("mpId", "date");

-- CreateIndex
CREATE INDEX "Statement_club_date_idx" ON "Statement"("club", "date");

-- CreateIndex
CREATE INDEX "Statement_source_date_idx" ON "Statement"("source", "date");

-- CreateIndex
CREATE INDEX "Statement_updatedAt_idx" ON "Statement"("updatedAt");

-- CreateIndex
CREATE INDEX "Statement_searchVector_idx" ON "Statement" USING GIN ("searchVector");

-- CreateIndex
CREATE UNIQUE INDEX "Statement_plenaryDayId_num_key" ON "Statement"("plenaryDayId", "num");

-- CreateIndex
CREATE UNIQUE INDEX "Statement_committeeSittingId_num_key" ON "Statement"("committeeSittingId", "num");

-- CreateIndex
CREATE INDEX "SearchChunk_kind_refId_idx" ON "SearchChunk"("kind", "refId");

-- CreateIndex
CREATE INDEX "SearchChunk_docType_idx" ON "SearchChunk"("docType");

-- CreateIndex
CREATE INDEX "SearchChunk_date_idx" ON "SearchChunk"("date");

-- CreateIndex
CREATE INDEX "SearchChunk_domainIds_idx" ON "SearchChunk" USING GIN ("domainIds");

-- CreateIndex
CREATE INDEX "SearchChunk_tsv_idx" ON "SearchChunk" USING GIN ("tsv");

-- CreateIndex
CREATE UNIQUE INDEX "SearchChunk_kind_refId_chunkIndex_key" ON "SearchChunk"("kind", "refId", "chunkIndex");

-- CreateIndex
CREATE UNIQUE INDEX "SearchDocument_kind_refId_key" ON "SearchDocument"("kind", "refId");

-- CreateIndex
CREATE INDEX "WatchPhrase_active_idx" ON "WatchPhrase"("active");

-- CreateIndex
CREATE INDEX "WatchPhrase_clientId_idx" ON "WatchPhrase"("clientId");

-- CreateIndex
CREATE INDEX "WatchPhrase_domainId_idx" ON "WatchPhrase"("domainId");

-- AddForeignKey
ALTER TABLE "DomainKeyword" ADD CONSTRAINT "DomainKeyword_domainId_fkey" FOREIGN KEY ("domainId") REFERENCES "Domain"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientDomain" ADD CONSTRAINT "ClientDomain_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientDomain" ADD CONSTRAINT "ClientDomain_domainId_fkey" FOREIGN KEY ("domainId") REFERENCES "Domain"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ItemDomain" ADD CONSTRAINT "ItemDomain_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "MonitoringItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ItemDomain" ADD CONSTRAINT "ItemDomain_domainId_fkey" FOREIGN KEY ("domainId") REFERENCES "Domain"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ItemEvent" ADD CONSTRAINT "ItemEvent_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "MonitoringItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommitteeSitting" ADD CONSTRAINT "CommitteeSitting_committeeId_fkey" FOREIGN KEY ("committeeId") REFERENCES "Committee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommitteeMember" ADD CONSTRAINT "CommitteeMember_committeeId_fkey" FOREIGN KEY ("committeeId") REFERENCES "Committee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommitteeMember" ADD CONSTRAINT "CommitteeMember_mpId_fkey" FOREIGN KEY ("mpId") REFERENCES "Mp"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlenaryDay" ADD CONSTRAINT "PlenaryDay_sittingId_fkey" FOREIGN KEY ("sittingId") REFERENCES "PlenarySitting"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Statement" ADD CONSTRAINT "Statement_plenaryDayId_fkey" FOREIGN KEY ("plenaryDayId") REFERENCES "PlenaryDay"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Statement" ADD CONSTRAINT "Statement_committeeSittingId_fkey" FOREIGN KEY ("committeeSittingId") REFERENCES "CommitteeSitting"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Statement" ADD CONSTRAINT "Statement_mpId_fkey" FOREIGN KEY ("mpId") REFERENCES "Mp"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WatchPhrase" ADD CONSTRAINT "WatchPhrase_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WatchPhrase" ADD CONSTRAINT "WatchPhrase_domainId_fkey" FOREIGN KEY ("domainId") REFERENCES "Domain"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Kolumna wektorowa indeksu wyszukiwania (zależna od dostępności pgvectora).
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'vector') THEN
    ALTER TABLE "SearchChunk" ADD COLUMN "embedding" vector;
  ELSE
    ALTER TABLE "SearchChunk" ADD COLUMN "embedding" real[];
  END IF;
END $$;
