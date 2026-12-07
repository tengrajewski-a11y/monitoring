import { prisma } from "../../src/lib/db";

export const hasTestDb = Boolean(process.env.TEST_DATABASE_URL);

/** Czyści wszystkie tabele aplikacji (także te dodane w przyszłości przez innych). */
export async function resetDb(): Promise<void> {
  const tables = await prisma.$queryRaw<Array<{ tablename: string }>>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (tables.length === 0) return;
  const list = tables.map((t) => `"public"."${t.tablename.replace(/"/g, '""')}"`).join(", ");
  await prisma.$executeRawUnsafe(`TRUNCATE ${list} RESTART IDENTITY CASCADE`);
}

export async function createDomain(slug: string, extra: { active?: boolean; order?: number } = {}) {
  return prisma.domain.create({
    data: { slug, name: `Dziedzina ${slug}`, color: "#123456", active: extra.active ?? true, order: extra.order ?? 0 },
  });
}

export async function createItem(externalId: string, domainIds: string[], extra: { title?: string } = {}) {
  return prisma.monitoringItem.create({
    data: {
      source: "SEJM",
      externalId,
      title: extra.title ?? `Pozycja ${externalId}`,
      url: `https://example.test/${externalId}`,
      documentDate: new Date("2026-11-01"),
      domains: { create: domainIds.map((domainId) => ({ domainId })) },
      events: { create: [{ label: `Zdarzenie ${externalId}`, date: new Date("2026-11-02") }] },
    },
  });
}

export { prisma };
