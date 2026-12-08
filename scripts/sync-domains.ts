/**
 * Synchronizuje dziedziny z src/lib/domains.ts do bazy i dopisuje istniejące
 * pozycje do dziedzin na podstawie słów kluczowych (tylko DODAJE powiązania —
 * nie usuwa tagów nadanych przez źródło, frazy obserwowane czy ręcznie).
 *
 *   npx tsx scripts/sync-domains.ts              # wszystkie dziedziny
 *   npx tsx scripts/sync-domains.ts --domain tyton
 *
 * Potem indeks wyszukiwania dociągnie zmiany: npx tsx scripts/reindex.ts
 */
import "dotenv/config";
import { prisma } from "../src/lib/db";
import { DOMAINS, classifyTextToDomainSlugs } from "../src/lib/domains";

async function main() {
  const only = process.argv.includes("--domain") ? process.argv[process.argv.indexOf("--domain") + 1] : null;

  for (const d of DOMAINS) {
    const domain = await prisma.domain.upsert({
      where: { slug: d.slug },
      create: { slug: d.slug, name: d.name, description: d.description, color: d.color, icon: d.icon, order: d.order },
      update: { name: d.name, description: d.description, color: d.color, icon: d.icon, order: d.order },
    });
    await prisma.domainKeyword.deleteMany({ where: { domainId: domain.id } });
    await prisma.domainKeyword.createMany({ data: d.keywords.map((term) => ({ domainId: domain.id, term })) });
  }
  console.log(`Dziedziny w bazie: ${DOMAINS.length}.`);

  const domainIdBySlug = new Map((await prisma.domain.findMany({ select: { id: true, slug: true } })).map((d) => [d.slug, d.id]));
  let cursor: string | undefined;
  let scanned = 0;
  let added = 0;
  for (;;) {
    const items = await prisma.monitoringItem.findMany({
      take: 1000,
      ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
      orderBy: { id: "asc" },
      select: { id: true, title: true, summary: true, stage: true, institution: true, domains: { select: { domainId: true } } },
    });
    if (items.length === 0) break;
    cursor = items[items.length - 1].id;
    const rows: { itemId: string; domainId: string }[] = [];
    for (const it of items) {
      scanned++;
      const have = new Set(it.domains.map((x) => x.domainId));
      const text = [it.title, it.summary, it.stage, it.institution].filter(Boolean).join(" ");
      for (const slug of classifyTextToDomainSlugs(text)) {
        if (only && slug !== only) continue;
        const domainId = domainIdBySlug.get(slug);
        if (domainId && !have.has(domainId)) rows.push({ itemId: it.id, domainId });
      }
    }
    if (rows.length) {
      const res = await prisma.itemDomain.createMany({ data: rows, skipDuplicates: true });
      added += res.count;
      // Zmiana dziedzin ma trafić do indeksu wyszukiwania (hash treści) przy następnym indeksowaniu.
      await prisma.monitoringItem.updateMany({ where: { id: { in: [...new Set(rows.map((r) => r.itemId))] } }, data: { updatedAt: new Date() } });
    }
  }
  console.log(`Przejrzano ${scanned} pozycji, dodano ${added} powiązań z dziedzinami${only ? ` (${only})` : ""}.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
