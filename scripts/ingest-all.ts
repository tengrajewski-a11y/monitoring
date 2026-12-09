/**
 * Pełny import ze wszystkich źródeł — ten sam łańcuch co harmonogram i przycisk
 * „Odśwież dane” (posłowie, legislacja, komisje i nadchodzące posiedzenia,
 * stenogramy, media/social, indeks wyszukiwania). Chroniony blokadą — gdy
 * inny import trwa, kończy się komunikatem „busy”.
 *
 *   npx tsx scripts/ingest-all.ts
 */
import "dotenv/config";
import { runScheduledIngestion } from "../src/lib/scheduler";

const started = Date.now();
runScheduledIngestion({ trigger: "manual" })
  .then((run) => {
    if (run.status === "busy") {
      console.log("Inny import właśnie trwa — spróbuj później.");
    } else {
      const s = run.summary as Record<string, unknown>;
      for (const [key, value] of Object.entries(s)) {
        const text = JSON.stringify(value, (k, v) => (k === "items" && Array.isArray(v) ? v.length : v));
        console.log(`${key}: ${text && text.length > 600 ? `${text.slice(0, 600)}…` : text}`);
      }
    }
    console.log(`Czas: ${Math.round((Date.now() - started) / 1000)} s`);
    process.exit(0);
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
