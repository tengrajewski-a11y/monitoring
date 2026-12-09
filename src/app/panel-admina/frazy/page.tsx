import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { PHRASE_REGION_LABEL } from "@/lib/labels";
import { CreatePhraseForm } from "./CreatePhraseForm";
import { deletePhrase, togglePhraseActive, updatePhrase } from "./actions";
import Link from "next/link";
import { Trash2 } from "lucide-react";
import { StatusToggle } from "@/components/admin/StatusToggle";
import { Badge, Card, EmptyState, Section, Select, buttonClasses, controlClasses } from "@/components/ui";
import { SocialWatchForm } from "./SocialWatchForm";
import { deleteSocialWatch, toggleSocialWatchActive } from "./socialActions";
import {
  PAID_SOCIAL_PLATFORMS,
  SOCIAL_PLATFORM_LABEL,
  SOCIAL_WATCH_TYPE_LABEL,
  formatHandles,
  isSocialPlatform,
  isSocialWatchType,
  parseHandles,
  watchLabel,
  type MediaSocialWatch,
} from "@/lib/connectors/media/social";
import { estimateSocialCost } from "@/lib/media/socialCost";

const usd = (v: number) => `${v.toLocaleString("pl-PL", { minimumFractionDigits: 2, maximumFractionDigits: 3 })} USD`;

export const dynamic = "force-dynamic";

const field = `${controlClasses} h-9 px-2.5`;

export default async function FrazyAdminPage() {
  // Layout nie jest barierą bezpieczeństwa — sprawdzamy uprawnienia w stronie (i w każdej akcji).
  await requireAdmin();

  const [phrases, domains, clients, socialWatches] = await Promise.all([
    prisma.watchPhrase.findMany({
      orderBy: [{ active: "desc" }, { phrase: "asc" }],
      include: { domain: { select: { name: true } }, client: { select: { name: true } } },
    }),
    prisma.domain.findMany({ orderBy: { order: "asc" }, select: { id: true, name: true } }),
    prisma.client.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.socialWatch.findMany({
      orderBy: [{ active: "desc" }, { type: "asc" }, { value: "asc" }],
      include: { domain: { select: { name: true, slug: true, active: true } }, client: { select: { name: true, active: true } } },
    }),
  ]);

  // Szacunek kosztu: tylko aktywne pozycje (jak w imporcie).
  const activeWatches: MediaSocialWatch[] = socialWatches
    .filter((w) => w.active && (!w.client || w.client.active) && isSocialWatchType(w.type))
    .map((w) => ({
      id: w.id,
      type: w.type as MediaSocialWatch["type"],
      value: w.value,
      handles: parseHandles(w.handles),
      platforms: w.platforms.filter(isSocialPlatform),
      domainSlug: w.domain?.active ? w.domain.slug : null,
      clientName: w.client?.name ?? null,
      maxResults: w.maxResults,
    }));
  const cost = estimateSocialCost(activeWatches);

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

      <h2 className="text-base font-semibold text-foreground">Frazy w mediach</h2>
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

      <Section
        title="Nasłuch social media"
        description="Konektory social media (X, LinkedIn, Facebook, Instagram, TikTok przez Apify; Bluesky, Mastodon, Telegram, YouTube) pytają WYŁĄCZNIE o poniższe pozycje — tylko na zaznaczonych platformach i z limitem wyników. Hashtag / fraza / osoba / instytucja = wyszukiwanie wzmianek; konto = wpisy konta (podaj konta platform). Wpisy pozycji klienta tworzą alerty i są widoczne dla klienta."
      >
        <div className="flex flex-col gap-4">
          <Card>
            <h3 className="text-[0.9375rem] font-semibold text-foreground">Szacowany koszt płatnych platform (Apify)</h3>
            <p className="mt-1 text-xs text-muted">
              Górna granica na jeden przebieg importu wg cennika aktorów (8.12.2026) i limitów APIFY_*; płaci się za faktycznie
              pobrane wyniki. {cost.apifyConfigured ? "APIFY_TOKEN ustawiony — płatne platformy są aktywne." : "Brak APIFY_TOKEN — płatne platformy są wyłączone (koszt 0)."}
            </p>
            {cost.paid.length === 0 ? (
              <p className="mt-3 text-sm text-secondary">Brak aktywnych pozycji na płatnych platformach.</p>
            ) : (
              <ul className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
                {cost.paid.map((r) => (
                  <li key={r.platform} className="rounded-md border border-border px-3 py-2">
                    <p className="text-[0.8125rem] font-medium text-foreground">{r.label}</p>
                    <p className="tnum text-xs text-muted">
                      {r.watches} poz. · {r.runs} uruch. · ≤ {r.maxItems} wyników
                    </p>
                    <p className="tnum text-sm font-semibold text-foreground">≤ {usd(r.usd)}</p>
                  </li>
                ))}
              </ul>
            )}
            <p className="tnum mt-3 text-sm text-secondary">
              Razem na przebieg: <span className="font-semibold text-foreground">≤ {usd(cost.totalUsd)}</span>
              {" · "}na dobę ({cost.runsPerDay} {cost.runsPerDay === 1 ? "przebieg" : "przebiegi/ów"}): ≤ {usd(cost.perDayUsd)}
              {cost.free.length > 0 && <> · bezpłatne: {cost.free.map((f) => `${f.label} (${f.watches})`).join(", ")}</>}
            </p>
            {cost.skipped.length > 0 && (
              <ul className="mt-2 list-disc pl-5 text-xs text-warning">
                {cost.skipped.map((n) => (
                  <li key={n}>Pominięte: {n}</li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <h3 className="mb-3 text-[0.9375rem] font-semibold text-foreground">Nowa pozycja nasłuchu</h3>
            <SocialWatchForm domains={domains} clients={clients} />
          </Card>

          {socialWatches.length === 0 ? (
            <EmptyState title="Brak pozycji nasłuchu" description="Bez pozycji konektory social media nic nie pobierają." />
          ) : (
            <ul className="flex flex-col gap-3">
              {socialWatches.map((w) => {
                const handles = parseHandles(w.handles);
                const label = watchLabel(w);
                return (
                  <li key={w.id}>
                    <Card className={w.active ? undefined : "opacity-80"}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                          <Badge tone="neutral">{isSocialWatchType(w.type) ? SOCIAL_WATCH_TYPE_LABEL[w.type] : w.type}</Badge>
                          <p className="min-w-0 truncate text-[0.9375rem] font-semibold text-foreground">{label}</p>
                          {w.client && <Badge tone="accent">{w.client.name}</Badge>}
                          {w.domain && <span className="text-xs text-muted">{w.domain.name}</span>}
                        </div>
                        <div className="flex items-center gap-2">
                          <Link
                            href={`/media?typ=SOCIAL&fraza=${encodeURIComponent(label)}`}
                            className="tnum inline-flex h-7 items-center rounded-full border border-border bg-surface px-2.5 text-xs font-medium text-secondary hover:text-foreground"
                          >
                            {countByPhrase.get(label) ?? 0} wzmianek
                          </Link>
                          <form action={toggleSocialWatchActive}>
                            <input type="hidden" name="id" value={w.id} />
                            <StatusToggle active={w.active} onLabel="Aktywna" offLabel="Wstrzymana" />
                          </form>
                          <form action={deleteSocialWatch}>
                            <input type="hidden" name="id" value={w.id} />
                            <button
                              type="submit"
                              aria-label={`Usuń pozycję „${label}”`}
                              className={buttonClasses({ variant: "ghost", size: "icon-sm", className: "text-danger hover:bg-danger-soft hover:text-danger" })}
                            >
                              <Trash2 size={15} aria-hidden="true" />
                            </button>
                          </form>
                        </div>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-muted">
                        {w.platforms.filter(isSocialPlatform).map((p) => (
                          <Badge key={p} tone={PAID_SOCIAL_PLATFORMS.includes(p) ? "warning" : "neutral"} className="h-5 px-2 text-[0.6875rem]">
                            {SOCIAL_PLATFORM_LABEL[p]}
                          </Badge>
                        ))}
                        <span className="tnum">· limit {w.maxResults}</span>
                        {Object.keys(handles).length > 0 && <span className="min-w-0 truncate">· {formatHandles(handles)}</span>}
                        {w.note && <span className="min-w-0 truncate">· {w.note}</span>}
                      </div>
                      <details className="mt-3">
                        <summary className="cursor-pointer text-[0.8125rem] font-medium text-secondary hover:text-foreground">Edytuj</summary>
                        <div className="mt-3">
                          <SocialWatchForm
                            domains={domains}
                            clients={clients}
                            values={{
                              id: w.id,
                              type: w.type,
                              value: w.value,
                              handles: formatHandles(handles),
                              platforms: w.platforms,
                              maxResults: w.maxResults,
                              domainId: w.domainId,
                              clientId: w.clientId,
                              note: w.note,
                            }}
                          />
                        </div>
                      </details>
                    </Card>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </Section>
    </div>
  );
}
