// Dane startowe trybu lokalnego: dziedziny (z src/lib/domains.ts), klient demonstracyjny
// i konto administratora. Odpowiada prisma/seed.ts, ale działa bez Prismy (czysty `pg`).
// esbuild dołącza src/lib/domains.ts i src/lib/password.ts do paczki procesu głównego.
import crypto from "node:crypto";
import { DOMAINS } from "../../src/lib/domains";
import { checkPasswordPolicy, hashPassword } from "../../src/lib/password";

export { checkPasswordPolicy };
export const DOMAIN_COUNT = DOMAINS.length;

/** Identyfikator w stylu cuid (Prisma generuje @default(cuid()) po stronie klienta, nie w bazie). */
function newId() {
  return `c${Date.now().toString(36)}${crypto.randomBytes(9).toString("hex")}`.slice(0, 25);
}

/**
 * @param {import("pg").Client} client
 * @param {{ updateExisting: boolean }} opts updateExisting=true jak `npm run db:seed` (nadpisuje
 *   nazwy/kolory i słowa kluczowe); false — tylko dodaje brakujące dziedziny (nie rusza zmian z panelu admina).
 */
export async function seedDomains(client, { updateExisting }) {
  let inserted = 0;
  await client.query("BEGIN");
  try {
    for (const d of DOMAINS) {
      const existing = await client.query('SELECT id FROM "Domain" WHERE slug = $1', [d.slug]);
      let domainId;
      if (existing.rowCount) {
        domainId = existing.rows[0].id;
        if (!updateExisting) continue;
        await client.query(
          'UPDATE "Domain" SET name = $2, description = $3, color = $4, icon = $5, "order" = $6, "updatedAt" = now() WHERE id = $1',
          [domainId, d.name, d.description, d.color, d.icon, d.order],
        );
        await client.query('DELETE FROM "DomainKeyword" WHERE "domainId" = $1', [domainId]);
      } else {
        domainId = newId();
        await client.query(
          'INSERT INTO "Domain" (id, slug, name, description, color, icon, "order", active, "createdAt", "updatedAt") VALUES ($1, $2, $3, $4, $5, $6, $7, true, now(), now())',
          [domainId, d.slug, d.name, d.description, d.color, d.icon, d.order],
        );
        inserted++;
      }
      for (const term of new Set(d.keywords)) {
        await client.query(
          'INSERT INTO "DomainKeyword" (id, "domainId", term) VALUES ($1, $2, $3) ON CONFLICT ("domainId", term) DO NOTHING',
          [newId(), domainId, term],
        );
      }
    }
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  }
  return { inserted, total: DOMAINS.length };
}

/** Klient demonstracyjny ze wszystkimi dziedzinami (jak `npm run db:seed`). */
export async function seedDemoClient(client) {
  const slug = "trinity-trust-demo";
  await client.query(
    'INSERT INTO "Client" (id, name, slug, active, "createdAt") VALUES ($1, $2, $3, true, now()) ON CONFLICT (slug) DO NOTHING',
    [newId(), "Klient demonstracyjny", slug],
  );
  await client.query(
    `INSERT INTO "ClientDomain" (id, "clientId", "domainId")
     SELECT md5(random()::text || d.id), c.id, d.id FROM "Client" c CROSS JOIN "Domain" d WHERE c.slug = $1
     ON CONFLICT ("clientId", "domainId") DO NOTHING`,
    [slug],
  );
}

/** Tworzy konto administratora (albo — przy ponownej próbie — ustawia mu nowe hasło i rolę ADMIN). */
export async function upsertAdmin(client, { email, password, name }) {
  const normalized = String(email).trim().toLowerCase();
  const passwordHash = await hashPassword(password);
  await client.query(
    `INSERT INTO "User" (id, email, name, "passwordHash", role, active, "createdAt")
     VALUES ($1, $2, $3, $4, 'ADMIN', true, now())
     ON CONFLICT (email) DO UPDATE SET "passwordHash" = EXCLUDED."passwordHash", role = 'ADMIN', active = true,
       name = COALESCE(EXCLUDED.name, "User".name), "sessionVersion" = "User"."sessionVersion" + 1`,
    [newId(), normalized, name?.trim() || "Administrator", passwordHash],
  );
  return normalized;
}

export async function countActiveAdmins(client) {
  const r = await client.query(`SELECT count(*)::int AS n FROM "User" WHERE role = 'ADMIN' AND active = true`);
  return r.rows[0].n;
}
