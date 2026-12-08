-- Stan danych Sejmu (ekspert S): błąd ostatniej próby pobrania zapisu komisji
-- i błąd ostatniego sprawdzenia dnia obrad — widoczne na /panel-admina/stan-danych.
ALTER TABLE "CommitteeSitting" ADD COLUMN "recordError" TEXT;

ALTER TABLE "PlenaryDay" ADD COLUMN "lastError" TEXT;
