import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { PHRASE_REGION_LABEL } from "@/lib/labels";
import { CreatePhraseForm } from "./CreatePhraseForm";
import { deletePhrase, togglePhraseActive, updatePhrase } from "./actions";
import Link from "next/link";
import { Trash2 } from "lucide-react";
import { StatusToggle } from "@/components/admin/StatusToggle";
import { Card, EmptyState, Select, buttonClasses, controlClasses } from "@/components/ui";

export const dynamic = "force-dynamic";

const field = `${controlClasses} h-9 px-2.5`;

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
      <p className="max-w-3xl text-sm leading-relaxed text-muted">
        Frazy obserwowane (nazwy klientów, marek, produktów, osób, tematów) są wyszukiwane w Google News,
        social media i agregatorach oraz oznaczane we wszystkich wzmiankach. Fraza z dziedziną przypisuje
        trafienia do tej dziedziny; fraza z klientem poszerza widoczność wzmianek dla użytkowników tego klienta.
        Zasięg „Media UE” dodaje wyszukiwanie w anglojęzycznym wydaniu Google News.
      </p>

      <CreatePhraseForm domains={domains} clients={clients} />

      {phrases.length === 0 ? (
        <EmptyState title="Brak fraz" description="Dodaj pierwszą frazę obserwowaną powyżej." />
      ) : (
        <ul className="flex flex-col gap-3">
          {phrases.map((p) => (
            <li key={p.id}>
              <Card className={p.active ? undefined : "opacity-80"}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="min-w-0 truncate text-[0.9375rem] font-semibold text-foreground">„{p.phrase}”</p>
                  <div className="flex items-center gap-2">
                    <Link
                      href={`/media?fraza=${encodeURIComponent(p.phrase)}`}
                      className="tnum inline-flex h-7 items-center rounded-full border border-border bg-surface px-2.5 text-xs font-medium text-secondary hover:text-foreground"
                    >
                      {countByPhrase.get(p.phrase) ?? 0} wzmianek
                    </Link>
                    <form action={togglePhraseActive}>
                      <input type="hidden" name="id" value={p.id} />
                      <StatusToggle active={p.active} onLabel="Aktywna" offLabel="Wstrzymana" />
                    </form>
                    <form action={deletePhrase}>
                      <input type="hidden" name="id" value={p.id} />
                      <button
                        type="submit"
                        aria-label={`Usuń frazę „${p.phrase}”`}
                        className={buttonClasses({ variant: "ghost", size: "icon-sm", className: "text-danger hover:bg-danger-soft hover:text-danger" })}
                      >
                        <Trash2 size={15} aria-hidden="true" />
                      </button>
                    </form>
                  </div>
                </div>
                <form action={updatePhrase} className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,1fr))_minmax(0,1.2fr)_auto]">
                  <input type="hidden" name="id" value={p.id} />
                  <input name="phrase" defaultValue={p.phrase} required minLength={2} maxLength={120} aria-label="Fraza" className={field} />
                  <Select name="region" defaultValue={p.region} aria-label="Zasięg" wrapperClassName="w-full min-w-0" className="h-9">
                    {Object.entries(PHRASE_REGION_LABEL).map(([value, text]) => (
                      <option key={value} value={value}>{text}</option>
                    ))}
                  </Select>
                  <Select name="domainId" defaultValue={p.domainId ?? ""} aria-label="Dziedzina" wrapperClassName="w-full min-w-0" className="h-9">
                    <option value="">— brak dziedziny —</option>
                    {domains.map((d) => (
                      <option key={d.id} value={d.id}>{d.name}</option>
                    ))}
                  </Select>
                  <Select name="clientId" defaultValue={p.clientId ?? ""} aria-label="Klient" wrapperClassName="w-full min-w-0" className="h-9">
                    <option value="">— agencja —</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                    {p.clientId && !clients.some((c) => c.id === p.clientId) && (
                      <option value={p.clientId}>{p.client?.name ?? "klient nieaktywny"}</option>
                    )}
                  </Select>
                  <input name="note" defaultValue={p.note ?? ""} maxLength={500} placeholder="Notatka" aria-label="Notatka" className={field} />
                  <button type="submit" className={buttonClasses({ variant: "secondary", size: "sm", className: "h-9" })}>
                    Zapisz
                  </button>
                </form>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
