-- AlterTable
ALTER TABLE "MonitoringItem" ADD COLUMN     "lang" TEXT,
ADD COLUMN     "priority" INTEGER,
ADD COLUMN     "region" TEXT,
ADD COLUMN     "sentiment" TEXT;

-- CreateTable
CREATE TABLE "SocialWatch" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "handles" JSONB,
    "platforms" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "clientId" TEXT,
    "domainId" TEXT,
    "maxResults" INTEGER NOT NULL DEFAULT 20,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SocialWatch_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SocialWatch_active_idx" ON "SocialWatch"("active");

-- CreateIndex
CREATE INDEX "SocialWatch_clientId_idx" ON "SocialWatch"("clientId");

-- CreateIndex
CREATE INDEX "SocialWatch_domainId_idx" ON "SocialWatch"("domainId");

-- CreateIndex
CREATE INDEX "MonitoringItem_region_idx" ON "MonitoringItem"("region");

-- AddForeignKey
ALTER TABLE "SocialWatch" ADD CONSTRAINT "SocialWatch_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SocialWatch" ADD CONSTRAINT "SocialWatch_domainId_fkey" FOREIGN KEY ("domainId") REFERENCES "Domain"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Region i język istniejących wzmianek (media UE = kanały rss-eu i zapytania Google News w wariancie EN).
UPDATE "MonitoringItem"
SET "region" = 'eu'
WHERE "source" = 'MEDIA'
  AND ("platform" IN ('rss:euobserver', 'rss:euronews', 'rss:euronews-pl', 'rss:eunews', 'rss:ec-presscorner',
                      'rss:europarl-press', 'rss:consilium-press')
       OR "raw" LIKE '%"region":"eu"%');
UPDATE "MonitoringItem" SET "region" = 'pl' WHERE "source" IN ('MEDIA', 'SOCIAL') AND "region" IS NULL;
UPDATE "MonitoringItem" SET "lang" = 'en'
WHERE "region" = 'eu' AND "platform" <> 'rss:euronews-pl';

-- Startowa konfiguracja nasłuchu social media (agencja, bez klienta). Zespół edytuje ją w
-- /panel-admina/frazy. Uchwyty kont do weryfikacji przez zespół przed włączeniem płatnych platform.
INSERT INTO "SocialWatch" ("id", "type", "value", "handles", "platforms", "domainId", "maxResults", "note")
VALUES
  ('sw_start_mz', 'institution', 'Ministerstwo Zdrowia', '{"x": "MZ_GOV_PL"}', ARRAY['x', 'linkedin', 'bluesky'],
   (SELECT "id" FROM "Domain" WHERE "slug" = 'zdrowie-i-farmacja'), 20, 'Wzmianki i wpisy konta resortu'),
  ('sw_start_mc', 'institution', 'Ministerstwo Cyfryzacji', '{"x": "CYFRA_GOV_PL"}', ARRAY['x', 'linkedin', 'bluesky'],
   (SELECT "id" FROM "Domain" WHERE "slug" = 'cyfryzacja-i-telekomunikacja'), 20, 'Wzmianki i wpisy konta resortu'),
  ('sw_start_uokik', 'institution', 'UOKiK', '{"x": "UOKiKgovPL"}', ARRAY['x', 'linkedin', 'bluesky'],
   (SELECT "id" FROM "Domain" WHERE "slug" = 'handel-i-e-commerce'), 20, 'Wzmianki i wpisy konta urzędu'),
  ('sw_start_me', 'institution', 'Ministerstwo Energii', NULL, ARRAY['x', 'linkedin', 'bluesky'],
   (SELECT "id" FROM "Domain" WHERE "slug" = 'energetyka-i-klimat'), 20, 'Uzupełnij uchwyt konta X resortu'),
  ('sw_start_aiact', 'hashtag', 'AIAct', NULL, ARRAY['x', 'linkedin', 'bluesky', 'mastodon'],
   (SELECT "id" FROM "Domain" WHERE "slug" = 'technologie'), 20, NULL),
  ('sw_start_oze', 'hashtag', 'OZE', NULL, ARRAY['x', 'bluesky', 'mastodon'],
   (SELECT "id" FROM "Domain" WHERE "slug" = 'energetyka-i-klimat'), 20, NULL),
  ('sw_start_epapierosy', 'phrase', 'e-papierosy', NULL, ARRAY['x', 'bluesky'],
   (SELECT "id" FROM "Domain" WHERE "slug" = 'tyton'), 20, NULL),
  ('sw_start_datacenter', 'phrase', 'centra danych', NULL, ARRAY['x', 'linkedin', 'bluesky'],
   (SELECT "id" FROM "Domain" WHERE "slug" = 'technologie'), 20, NULL),
  -- Kanały Telegram dotąd wpisane w kod (TELEGRAM_DEFAULT_CHANNELS) — teraz edytowalne.
  ('sw_start_tg_bosak', 'account', 'Krzysztof Bosak', '{"telegram": "KrzysztofBosak"}', ARRAY['telegram'], NULL, 20, 'Kanał Telegram; wpisy filtrowane słowami kluczowymi dziedzin'),
  ('sw_start_tg_mentzen', 'account', 'Sławomir Mentzen', '{"telegram": "SlawomirMentzen"}', ARRAY['telegram'], NULL, 20, 'Kanał Telegram; wpisy filtrowane słowami kluczowymi dziedzin'),
  ('sw_start_tg_z3s', 'account', 'Zaufana Trzecia Strona', '{"telegram": "zaufanatrzeciastrona"}', ARRAY['telegram'],
   (SELECT "id" FROM "Domain" WHERE "slug" = 'cyfryzacja-i-telekomunikacja'), 20, 'Kanał Telegram (cyberbezpieczeństwo)'),
  ('sw_start_tg_nexta', 'account', 'NEXTA Live', '{"telegram": "nexta_live"}', ARRAY['telegram'], NULL, 20, 'Kanał Telegram; wpisy filtrowane słowami kluczowymi dziedzin'),
  ('sw_start_tg_bp', 'account', 'Bezpieczna Polska', '{"telegram": "bezpiecznapolska"}', ARRAY['telegram'], NULL, 20, 'Kanał Telegram; wpisy filtrowane słowami kluczowymi dziedzin'),
  ('sw_start_tg_rmf24', 'account', 'RMF24', '{"telegram": "rmf24"}', ARRAY['telegram'], NULL, 20, 'Kanał Telegram; wpisy filtrowane słowami kluczowymi dziedzin')
ON CONFLICT ("id") DO NOTHING;
