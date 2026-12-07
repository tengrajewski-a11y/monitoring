/**
 * Ręczny import monitoringu mediów i social media.
 *
 *   npx tsx scripts/ingest-media.ts                 # wszystkie włączone konektory
 *   npx tsx scripts/ingest-media.ts rss google-news # tylko wybrane (id lub prefiks, np. "composio")
 *
 * Używa tej samej blokady co harmonogram — nie uruchomi się równolegle z innym importem.
 */
import "dotenv/config";
import { prisma } from "../src/lib/db";
import { INGEST_LOCK_KEY, withAdvisoryLock } from "../src/lib/ingest-lock";
import { ingestMedia } from "../src/lib/media/ingest";

async function main() {
  const only = process.argv.slice(2).filter((a) => !a.startsWith("-"));
  const run = await withAdvisoryLock(INGEST_LOCK_KEY, () => ingestMedia({ only }));
  if (run.status !== "ran") {
    console.error("Inny import właśnie trwa — spróbuj ponownie za chwilę.");
    process.exitCode = 2;
    return;
  }
  const s = run.result;
  console.table(
    s.connectors.map((c) => ({
      konektor: c.connector,
      status: c.status,
      pobrane: c.fetched,
      istotne: c.relevant,
      nowe: c.itemsNew,
      zaktualizowane: c.itemsUpdated,
      uwagi: [c.errorMessage, c.note].filter(Boolean).join(" · ").slice(0, 120),
    })),
  );
  console.log(
    `Unikalne wzmianki: ${s.unique}, nowe: ${s.itemsNew}, zaktualizowane: ${s.itemsUpdated}, czas: ${Math.round(s.durationMs / 1000)} s`,
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
