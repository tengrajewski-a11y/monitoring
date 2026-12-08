import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { PHRASE_REGION_LABEL } from "@/lib/labels";
import { CreatePhraseForm } from "./CreatePhraseForm";
import { deletePhrase, togglePhraseActive, updatePhrase } from "./actions";

export const dynamic = "force-dynamic";

const field = "rounded-md border border-border bg-background px-2 py-1 text-sm outline-none focus:border-foreground";

export default async function FrazyAdminPage() {
  // Layout nie jest barierą bezpieczeństwa — sprawdzamy uprawnienia w stronie (i w każdej akcji).
  await requireAdmin();

  const [phrases, domains, clients] = await Promise.all([
    prisma.watchPhrase.findMany({
      orderBy: [{ active: "desc" }, { phrase: "asc" }],
      include: { domain: { select: { name: true } }, client: { select: { name: true } } },
    }),
    prisma.domain.findMany({ orderBy: { order: "asc" }, select: { id: true, name: true } }),
    prisma.client.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);

  // Liczba wzmianek na frazę (pole matchedPhrases) — jedno zapytanie zbiorcze.
  const counts = await prisma.$queryRaw<{ phrase: string; n: bigint }[]>`
    SELECT p AS phrase, COUNT(*)::bigint AS n
    FROM "MonitoringItem", unnest("matchedPhrases") AS p
    GROUP BY p`;
  const countByPhrase = new Map(counts.map((c) => [c.phrase, Number(c.n)]));

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted">
        Frazy obserwowane (nazwy klientów, marek, produktów, osób, tematów) są wyszukiwane w Google News,
        social media i agregatorach oraz oznaczane we wszystkich wzmiankach. Fraza z dziedziną przypisuje
        trafienia do tej dziedziny; fraza z klientem poszerza widoczność wzmianek dla użytkowników tego klienta.
        Zasięg „Media UE” dodaje wyszukiwanie w anglojęzycznym wydaniu Google News.
      </p>

      <CreatePhraseForm domains={domains} clients={clients} />

      <div className="overflow-x-auto rounded-lg border border-border bg-surface">
        <table className="w-full text-left text-sm">
          <thead className="text-xs uppercase tracking-wide text-muted">
            <tr>
              <th className="px-3 py-2">Fraza / zasięg / dziedzina / klient</th>
              <th className="px-3 py-2">Wzmianki</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {phrases.map((p) => (
              <tr key={p.id} className="border-t border-border align-top">
                <td className="px-3 py-2">
                  <form action={updatePhrase} className="flex flex-wrap items-center gap-2">
                    <input type="hidden" name="id" value={p.id} />
                    <input name="phrase" defaultValue={p.phrase} required minLength={2} maxLength={120} className={`${field} min-w-[12rem]`} />
                    <select name="region" defaultValue={p.region} className={field} aria-label="Zasięg">
                      {Object.entries(PHRASE_REGION_LABEL).map(([value, text]) => (
                        <option key={value} value={value}>{text}</option>
                      ))}
                    </select>
                    <select name="domainId" defaultValue={p.domainId ?? ""} className={field} aria-label="Dziedzina">
                      <option value="">— brak dziedziny —</option>
                      {domains.map((d) => (
                        <option key={d.id} value={d.id}>{d.name}</option>
                      ))}
                    </select>
                    <select name="clientId" defaultValue={p.clientId ?? ""} className={field} aria-label="Klient">
                      <option value="">— agencja —</option>
                      {clients.map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                      {p.clientId && !clients.some((c) => c.id === p.clientId) && (
                        <option value={p.clientId}>{p.client?.name ?? "klient nieaktywny"}</option>
                      )}
                    </select>
                    <input name="note" defaultValue={p.note ?? ""} maxLength={500} placeholder="notatka" className={`${field} min-w-[10rem]`} />
                    <button type="submit" className="rounded-md border border-border px-2 py-1 text-xs text-muted hover:text-foreground">
                      Zapisz
                    </button>
                  </form>
                </td>
                <td className="px-3 py-2">
                  <a href={`/media?fraza=${encodeURIComponent(p.phrase)}`} className="text-muted hover:text-foreground">
                    {countByPhrase.get(p.phrase) ?? 0}
                  </a>
                </td>
                <td className="px-3 py-2">
                  <form action={togglePhraseActive}>
                    <input type="hidden" name="id" value={p.id} />
                    <button
                      type="submit"
                      className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                        p.active ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-zinc-200 bg-zinc-100 text-zinc-600"
                      }`}
                    >
                      {p.active ? "Aktywna" : "Wstrzymana"}
                    </button>
                  </form>
                </td>
                <td className="px-3 py-2">
                  <form action={deletePhrase}>
                    <input type="hidden" name="id" value={p.id} />
                    <button type="submit" className="text-xs text-red-700 hover:underline">
                      Usuń
                    </button>
                  </form>
                </td>
              </tr>
            ))}
            {phrases.length === 0 && (
              <tr>
                <td colSpan={4} className="px-3 py-6 text-center text-muted">
                  Brak fraz — dodaj pierwszą powyżej.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
