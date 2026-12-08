-- Rodzaj zdarzenia (nowa pozycja / etap / status / historia źródła) i krótsze etykiety.
ALTER TABLE "ItemEvent" ADD COLUMN "type" TEXT;

UPDATE "ItemEvent"
SET "type" = 'new',
    "label" = COALESCE(NULLIF(regexp_replace("label", '^Nowa pozycja w monitoringu:?\s*', ''), ''), 'Dodano do monitoringu')
WHERE "label" LIKE 'Nowa pozycja w monitoringu%';

UPDATE "ItemEvent"
SET "type" = 'status', "label" = regexp_replace("label", '^Zmiana statusu:\s*', '')
WHERE "label" LIKE 'Zmiana statusu:%';
