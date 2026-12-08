/**
 * Indeksowanie wyszukiwania z wiersza poleceń.
 *
 *   npx tsx scripts/reindex.ts                 # przyrostowo (tylko nowe/zmienione rekordy)
 *   npx tsx scripts/reindex.ts --full          # wyczyść indeks i zbuduj od nowa (np. po zmianie EMBEDDINGS_PROVIDER)
 *   npx tsx scripts/reindex.ts --kind item     # tylko wybrany rodzaj (można powtórzyć)
 *   npx tsx scripts/reindex.ts --provider none # nadpisz EMBEDDINGS_PROVIDER dla tego przebiegu
 *   npx tsx scripts/reindex.ts --stats         # tylko statystyki indeksu
 */
import "dotenv/config";

function argValues(name: string): string[] {
  const out: string[] = [];
  process.argv.forEach((a, i) => {
    if (a === name && process.argv[i + 1]) out.push(process.argv[i + 1]);
    else if (a.startsWith(`${name}=`)) out.push(a.slice(name.length + 1));
  });
  return out;
}

async function main() {
  const provider = argValues("--provider")[0];
  if (provider) process.env.EMBEDDINGS_PROVIDER = provider;

  // Import po ustawieniu env (dostawca osadzeń czyta konfigurację przy pierwszym użyciu).
  const { prisma } = await import("../src/lib/db");
  const { getIndexStats, indexPending, reindexAll } = await import("../src/lib/search/indexer");
  const { getEmbeddingProvider } = await import("../src/lib/search/embeddings");

  try {
    if (process.argv.includes("--stats")) {
      console.table(await getIndexStats());
      return;
    }
    const kinds = argValues("--kind");
    const full = process.argv.includes("--full");
    const embeddings = getEmbeddingProvider();
    console.log(
      `Indeksowanie ${full ? "pełne" : "przyrostowe"}; osadzenia: ${embeddings?.id ?? "wyłączone (tylko FTS)"}` +
        (kinds.length ? `; rodzaje: ${kinds.join(", ")}` : ""),
    );

    const options = {
      kinds: kinds.length ? kinds : undefined,
      onProgress: (s: { kind: string; scanned: number; indexed: number; chunks: number; ms: number }) =>
        process.stdout.write(
          `\r  ${s.kind}: przejrzano ${s.scanned}, zindeksowano ${s.indexed} (${s.chunks} fragm.), ${(s.ms / 1000).toFixed(1)} s   `,
        ),
    };
    const run = full ? await reindexAll(options) : await indexPending(options);
    process.stdout.write("\n");
    if (run.status === "busy") {
      console.error("Inny przebieg indeksowania właśnie trwa — spróbuj później.");
      process.exitCode = 2;
      return;
    }
    console.table(
      run.summary.kinds.map((k) => ({
        rodzaj: k.kind,
        przejrzano: k.scanned,
        zindeksowano: k.indexed,
        bez_zmian: k.unchanged,
        usunieto: k.removed,
        fragmenty: k.chunks,
        sekundy: +(k.ms / 1000).toFixed(1),
        blad_osadzen: k.embeddingError ?? "",
      })),
    );
    console.log(`Gotowe w ${(run.summary.durationMs / 1000).toFixed(1)} s.`);
    console.table(await getIndexStats());
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
