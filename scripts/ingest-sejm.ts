/**
 * Ręczny import danych Sejmu (posłowie, kluby, składy komisji, stenogramy,
 * oficjalne zapisy komisji):
 *
 *   npx tsx scripts/ingest-sejm.ts                 # ostatnie 60 dni
 *   npx tsx scripts/ingest-sejm.ts --days 14       # krótsze okno
 *   npx tsx scripts/ingest-sejm.ts --records-days 180 --only committees
 *
 * Opcje: --days N, --records-days N, --only people|plenary|committees|upcoming (można powtarzać).
 */
import "dotenv/config";
import { prisma } from "../src/lib/db";
import { ingestSejmRecords } from "../src/lib/sejm/ingest";

function argValue(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function argValues(name: string): string[] {
  const out: string[] = [];
  process.argv.forEach((a, i) => {
    if (a === name && process.argv[i + 1]) out.push(process.argv[i + 1]);
  });
  return out;
}

async function main() {
  const days = Number(argValue("--days") ?? 60);
  const recordsDays = argValue("--records-days");
  const only = argValues("--only");
  const stage = (name: string) => (only.length ? only.includes(name) : true);

  console.log(`Import Sejmu: okno ${days} dni${recordsDays ? `, zapisy komisji ${recordsDays} dni` : ""}…`);
  const summary = await ingestSejmRecords({
    sinceDays: days,
    recordWindowDays: recordsDays ? Number(recordsDays) : undefined,
    people: stage("people"),
    plenary: stage("plenary"),
    committees: stage("committees"),
    upcoming: stage("upcoming"),
    log: (m) => console.log(`  ${m}`),
  });

  if (summary.status === "busy") {
    console.log("Inny import Sejmu właśnie trwa — pomijam.");
    return;
  }
  const { errors, ...counts } = summary;
  console.table(counts);
  if (errors.length) {
    console.warn(`Błędy (${errors.length}):`);
    for (const e of errors.slice(0, 30)) console.warn(`  - ${e}`);
  }

  const totals = {
    posiedzeniaPlenarne: await prisma.plenarySitting.count(),
    dniObrad: await prisma.plenaryDay.count({ where: { statementsCount: { gt: 0 } } }),
    wypowiedziPlenarne: await prisma.statement.count({ where: { source: "PLENARY" } }),
    wypowiedziKomisji: await prisma.statement.count({ where: { source: "COMMITTEE" } }),
    poslowie: await prisma.mp.count(),
    kluby: await prisma.club.count(),
    czlonkowieKomisji: await prisma.committeeMember.count(),
    zapisyKomisji: await prisma.committeeSitting.count({ where: { recordFetchedAt: { not: null } } }),
  };
  console.log("Stan bazy:");
  console.table(totals);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
