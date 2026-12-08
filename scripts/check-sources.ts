/**
 * Diagnostyka źródeł legislacyjnych na żywo (bez zapisu do bazy):
 *
 *   npx tsx scripts/check-sources.ts            # wszystkie źródła, pełny import
 *   npx tsx scripts/check-sources.ts sejm eurlex
 *   SINCE_HOURS=24 npx tsx scripts/check-sources.ts sejm   # tryb przyrostowy
 *
 * Dla każdego źródła wypisuje liczbę pozycji, czy to dane przykładowe (isFallback),
 * ostrzeżenia, czas, rozkład rodzajów/statusów/dziedzin i przykładową pozycję.
 * Kod wyjścia 1, gdy któreś źródło zwróciło dane przykładowe.
 */
import "dotenv/config";
import { fetchSejmItems } from "../src/lib/connectors/sejm";
import { fetchRclItems } from "../src/lib/connectors/rcl";
import { fetchEurLexItems } from "../src/lib/connectors/eurlex";
import { fetchKomisje } from "../src/lib/connectors/komisje";
import type { ConnectorOptions, ConnectorResult, NormalizedItem } from "../src/lib/types";

type Check = { name: string; run: (opts: ConnectorOptions) => Promise<ConnectorResult> };

const CHECKS: Record<string, Check> = {
  sejm: { name: "SEJM (procesy + ELI Dz.U./M.P.)", run: fetchSejmItems },
  rcl: { name: "RCL (wykaz prac RM + legislacja.rcl.gov.pl)", run: fetchRclItems },
  eurlex: { name: "EUR-Lex (SPARQL CELLAR)", run: fetchEurLexItems },
};

function countBy(items: NormalizedItem[], key: (i: NormalizedItem) => string | string[]): string {
  const counts = new Map<string, number>();
  for (const item of items) {
    const keys = key(item);
    for (const k of Array.isArray(keys) ? keys : [keys]) counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([k, n]) => `${k}:${n}`)
    .join(" ");
}

async function main() {
  const wanted = process.argv.slice(2).map((a) => a.toLowerCase());
  const sinceHours = Number(process.env.SINCE_HOURS ?? 0);
  const opts: ConnectorOptions = sinceHours > 0 ? { since: new Date(Date.now() - sinceHours * 3_600_000) } : {};
  let failed = false;

  for (const [key, check] of Object.entries(CHECKS)) {
    if (wanted.length > 0 && !wanted.includes(key)) continue;
    const started = Date.now();
    const r = await check.run(opts);
    failed ||= r.isFallback;
    console.log(`\n=== ${check.name}`);
    console.log(`  pozycje: ${r.items.length}  isFallback: ${r.isFallback}  czas: ${Date.now() - started} ms`);
    if (r.errorMessage) console.log(`  ostrzeżenia: ${r.errorMessage}`);
    console.log(`  rodzaje:  ${countBy(r.items, (i) => i.kind)}`);
    console.log(`  statusy:  ${countBy(r.items, (i) => i.status)}`);
    console.log(`  dziedziny: ${countBy(r.items, (i) => (i.domainSlugs.length ? i.domainSlugs : ["(brak)"]))}`);
    console.log(`  ze szczegółami/etapami: ${r.items.filter((i) => i.events?.length).length}`);
    const sample = r.items.find((i) => i.events?.length) ?? r.items[0];
    if (sample) {
      console.log(`  przykład: [${sample.status}] ${sample.title.slice(0, 110)}`);
      console.log(`            ${sample.stage ?? "—"} | ${sample.institution ?? "—"} | ${sample.url}`);
    }
  }

  if (wanted.length === 0 || wanted.includes("komisje")) {
    const started = Date.now();
    const k = await fetchKomisje();
    failed ||= k.isFallback;
    const upcoming = k.sittings.filter((s) => s.date && s.date.getTime() > Date.now()).length;
    console.log(`\n=== KOMISJE (API Sejmu)`);
    console.log(
      `  komisje: ${k.committees.length} (aktywne: ${k.committees.filter((c) => c.active).length})  posiedzenia: ${k.sittings.length} (zaplanowane: ${upcoming}, z transmisją: ${k.sittings.filter((s) => s.remoteUrl).length})  isFallback: ${k.isFallback}  czas: ${Date.now() - started} ms`,
    );
    if (k.errorMessage) console.log(`  ostrzeżenia: ${k.errorMessage}`);
  }

  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(2);
});
