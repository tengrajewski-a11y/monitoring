import Link from "next/link";
import type { Metadata } from "next";
import { Mail, Phone, Search, UserRound, Users, X } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { firstParam } from "@/lib/search-params";
import { COMMITTEE_TYPE_LABEL, pluralizePL } from "@/lib/labels";
import { parseCode, parsePositiveInt } from "@/lib/sejm/params";
import { getCommitteeMembers, getPeopleDirectory } from "@/lib/people";
import { isStaffRole } from "@/lib/roles";
import { getPeopleImportStatus } from "@/lib/sejm/import-status";
import { PeopleImportPanel, PeopleImportRunning } from "@/components/sejm/PeopleImportPanel";
import {
  Badge,
  Card,
  Checkbox,
  EmptyState,
  List,
  PageHeader,
  Pagination,
  ParamTabs,
  Select,
  buttonClasses,
  controlClasses,
  hrefWith,
} from "@/components/ui";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Ludzie" };

type View = "poslowie" | "komisje" | "kluby";

function initials(name: string) {
  const p = name.split(/\s+/).filter(Boolean);
  return ((p[0]?.[0] ?? "") + (p[p.length - 1]?.[0] ?? "")).toUpperCase();
}

export default async function PeoplePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireUser();
  const sp = await searchParams;
  const widok = firstParam(sp.widok);
  const view: View = widok === "komisje" || widok === "kluby" ? widok : "poslowie";
  const club = parseCode(firstParam(sp.klub));
  const committee = parseCode(firstParam(sp.komisja));
  const q = firstParam(sp.q)?.trim().slice(0, 100) || undefined;
  const showInactive = firstParam(sp.wygasle) === "1";
  const page = parsePositiveInt(firstParam(sp.strona), 100) ?? 1;

  const dir = await getPeopleDirectory(user, {
    q,
    club,
    committee: view === "poslowie" ? committee : undefined,
    showInactive,
    page,
  });
  const selectedCommittee = view === "komisje" && committee ? await getCommitteeMembers(user, committee) : null;
  const importStatus = await getPeopleImportStatus();
  const noPeople = dir.allMps === 0;
  const lastImportError =
    importStatus.lastRun?.status === "error" ? (importStatus.lastRun.errorMessage ?? "nieznany błąd").slice(0, 300) : null;

  const filterParams = { q, klub: club, komisja: committee, wygasle: showInactive || undefined };
  const hasFilters = Boolean(q || club || committee || showInactive);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Ludzie"
        title="Posłowie, kluby i komisje"
        description="Oficjalne dane kontaktowe z API Sejmu: e-maile posłów, adresy klubów, telefony sekretariatów komisji i ich składy."
        actions={
          <Link href="/ludzie/ekosystem" className={buttonClasses({ variant: "secondary" })}>
            Ekosystem spoza Sejmu
          </Link>
        }
      />

      {noPeople ? (
        <PeopleImportPanel canImport={isStaffRole(user.role)} running={importStatus.running} lastError={lastImportError} />
      ) : (
        importStatus.running && <PeopleImportRunning />
      )}

      {!noPeople && (
        <ParamTabs
          label="Widok katalogu"
          tabs={[
            { href: "/ludzie", label: "Posłowie", active: view === "poslowie", count: dir.activeMps },
            { href: "/ludzie?widok=komisje", label: "Komisje", active: view === "komisje", count: dir.committees.length },
            { href: "/ludzie?widok=kluby", label: "Kluby i koła", active: view === "kluby", count: dir.clubs.length },
          ]}
        />
      )}

      {!noPeople && view === "poslowie" && (
        <section id="poslowie" aria-label="Posłowie" className="flex flex-col gap-4">
          <form action="/ludzie" role="search" className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
            <label className="relative col-span-2 sm:min-w-[260px] sm:flex-1">
              <span className="sr-only">Imię, nazwisko lub okręg</span>
              <Search
                size={17}
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
              />
              <input
                type="search"
                name="q"
                defaultValue={q ?? ""}
                placeholder="Imię, nazwisko lub okręg…"
                className={`${controlClasses} h-10 pl-10 pr-3`}
              />
            </label>
            <Select name="klub" aria-label="Klub" defaultValue={club ?? ""} wrapperClassName="min-w-0" className="sm:w-40">
              <option value="">Wszystkie kluby</option>
              {dir.clubs.map((c) => (
                <option key={`${c.term}-${c.code}`} value={c.code}>
                  {c.code}
                </option>
              ))}
            </Select>
            <Select
              name="komisja"
              aria-label="Komisja"
              defaultValue={committee ?? ""}
              wrapperClassName="min-w-0"
              className="sm:w-56"
            >
              <option value="">Wszystkie komisje</option>
              {dir.committees.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name}
                </option>
              ))}
            </Select>
            <Checkbox name="wygasle" value="1" defaultChecked={showInactive} label="Także wygasłe mandaty" className="col-span-2 sm:col-auto" />
            <div className="col-span-2 flex gap-2 sm:col-auto">
              <button type="submit" className={buttonClasses({ variant: "primary", className: "flex-1 sm:flex-none" })}>
                Filtruj
              </button>
              {hasFilters && (
                <Link href="/ludzie" className={buttonClasses({ variant: "ghost" })}>
                  <X size={15} aria-hidden="true" />
                  Wyczyść
                </Link>
              )}
            </div>
          </form>

          <p className="text-[0.8125rem] text-muted" aria-live="polite">
            <span className="tnum font-medium text-secondary">{dir.total}</span>{" "}
            {pluralizePL(dir.total, "poseł", "posłów", "posłów")}
            {dir.pages > 1 && ` · strona ${dir.page} z ${dir.pages}`}
          </p>

          {dir.mps.length === 0 ? (
            <EmptyState
              icon={<UserRound size={18} aria-hidden="true" />}
              title="Brak posłów spełniających kryteria"
              description="Zmień frazę lub filtry. Jeśli lista jest pusta bez filtrów — uruchom import danych Sejmu."
            />
          ) : (
            <List>
              {dir.mps.map((m) => (
                <li key={m.sejmId} className="flex items-center gap-3 px-4 py-3 sm:px-5">
                  <span
                    aria-hidden="true"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sunken text-xs font-semibold text-secondary ring-1 ring-border"
                  >
                    {initials(m.firstLastName)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <Link
                        href={`/ludzie/${m.sejmId}`}
                        className="rounded-sm text-sm font-medium text-foreground hover:underline hover:decoration-border-strong hover:underline-offset-2"
                      >
                        {m.firstLastName}
                      </Link>
                      {m.club && <Badge>{m.club}</Badge>}
                      {!m.active && <Badge className="border-dashed">mandat wygasł</Badge>}
                    </div>
                    <p className="mt-0.5 truncate text-xs text-muted">
                      {m.districtNum ? `Okręg ${m.districtNum}. ${m.districtName ?? ""}` : "—"}
                      {` · ${m._count.committees} ${pluralizePL(m._count.committees, "komisja", "komisje", "komisji")}`}
                    </p>
                  </div>
                  {m.email && (
                    <a
                      href={`mailto:${m.email}`}
                      className={buttonClasses({ variant: "ghost", size: "icon-sm", className: "shrink-0 sm:hidden" })}
                      aria-label={`Napisz do: ${m.firstLastName}`}
                    >
                      <Mail size={16} aria-hidden="true" />
                    </a>
                  )}
                  {m.email && (
                    <a
                      href={`mailto:${m.email}`}
                      className="hidden max-w-[240px] shrink-0 truncate rounded-sm text-xs text-accent-text hover:underline sm:inline"
                    >
                      {m.email}
                    </a>
                  )}
                </li>
              ))}
            </List>
          )}

          <Pagination base="/ludzie" params={filterParams} page={dir.page} pages={dir.pages} />
        </section>
      )}

      {!noPeople && view === "komisje" && (
        <section id="komisje" aria-label="Komisje" className="flex flex-col gap-4">
          {selectedCommittee && (
            <Card id="sklad" as="section" aria-labelledby="sklad-title">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-muted">Skład komisji</p>
                  <h2 id="sklad-title" className="mt-0.5 text-base font-semibold text-foreground">
                    {selectedCommittee.name}
                  </h2>
                  {selectedCommittee.phone && (
                    <p className="mt-1 text-xs text-muted">Sekretariat: {selectedCommittee.phone}</p>
                  )}
                </div>
                <Link href="/ludzie?widok=komisje" scroll={false} className={buttonClasses({ variant: "ghost", size: "sm" })}>
                  <X size={14} aria-hidden="true" />
                  Zamknij
                </Link>
              </div>
              <ul className="mt-4 grid grid-cols-1 gap-x-6 sm:grid-cols-2">
                {selectedCommittee.members.map((m) => (
                  <li key={m.mp.sejmId} className="flex items-center justify-between gap-3 border-t border-border py-2.5">
                    <div className="min-w-0">
                      <Link href={`/ludzie/${m.mp.sejmId}`} className="rounded-sm text-sm font-medium text-foreground hover:underline">
                        {m.mp.firstLastName}
                      </Link>
                      <p className="truncate text-xs text-muted">
                        {m.function ?? "członek"}
                        {m.club ? ` · ${m.club}` : ""}
                      </p>
                    </div>
                    {m.mp.email && (
                      <a
                        href={`mailto:${m.mp.email}`}
                        aria-label={`Napisz do: ${m.mp.firstLastName}`}
                        className={buttonClasses({ variant: "ghost", size: "icon-sm" })}
                      >
                        <Mail size={15} aria-hidden="true" />
                      </a>
                    )}
                  </li>
                ))}
                {selectedCommittee.members.length === 0 && (
                  <li className="text-sm text-muted">Brak danych o składzie komisji.</li>
                )}
              </ul>
            </Card>
          )}

          {dir.committees.length === 0 ? (
            <EmptyState title="Brak danych o komisjach" description="Uruchom import danych Sejmu." />
          ) : (
            <List>
              {dir.committees.map((c) => (
                <li key={c.code} className="flex flex-col gap-2 px-4 py-3.5 sm:flex-row sm:items-center sm:gap-4 sm:px-5">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-foreground">{c.name}</p>
                    <p className="mt-0.5 text-xs text-muted">
                      {c.code}
                      {c.type ? ` · ${COMMITTEE_TYPE_LABEL[c.type] ?? c.type}` : ""} · {c._count.members}{" "}
                      {pluralizePL(c._count.members, "członek", "członków", "członków")}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {c.phone && (
                      <a
                        href={`tel:${c.phone.split(/[,;]/)[0].replace(/[^\d+]/g, "")}`}
                        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 text-xs font-medium text-secondary hover:text-foreground"
                      >
                        <Phone size={13} aria-hidden="true" />
                        <span className="tnum max-w-[180px] truncate">{c.phone}</span>
                      </a>
                    )}
                    <Link
                      href={hrefWith("/ludzie", { widok: "komisje", komisja: c.code }, "sklad")}
                      scroll={false}
                      aria-current={committee === c.code ? "true" : undefined}
                      className={buttonClasses({ variant: committee === c.code ? "primary" : "secondary", size: "sm" })}
                    >
                      <Users size={14} aria-hidden="true" />
                      Skład
                    </Link>
                    <Link href={`/komisje/${c.code}`} className={buttonClasses({ variant: "ghost", size: "sm" })}>
                      Posiedzenia
                    </Link>
                    <Link
                      href={`/sejm/szukaj?zrodlo=komisje&komisja=${encodeURIComponent(c.code)}&sort=data&q=`}
                      className={buttonClasses({ variant: "ghost", size: "sm" })}
                    >
                      Wypowiedzi
                    </Link>
                  </div>
                </li>
              ))}
            </List>
          )}
        </section>
      )}

      {!noPeople && view === "kluby" && (
        <section id="kluby" aria-label="Kluby i koła">
          {dir.clubs.length === 0 ? (
            <EmptyState title="Brak danych o klubach" description="Uruchom import danych Sejmu." />
          ) : (
            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {dir.clubs.map((c) => (
                <li key={c.id}>
                  <Card className="flex h-full flex-col">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <Badge>{c.code}</Badge>
                        <h2 className="mt-2 text-sm font-semibold leading-snug text-foreground">{c.name}</h2>
                      </div>
                      {c.membersCount != null && (
                        <p className="shrink-0 text-right">
                          <span className="tnum block text-xl font-semibold leading-none text-foreground">{c.membersCount}</span>
                          <span className="text-xs text-muted">{pluralizePL(c.membersCount, "poseł", "posłów", "posłów")}</span>
                        </p>
                      )}
                    </div>
                    <div className="mt-3 flex flex-col gap-1 text-xs text-muted">
                      {c.email && (
                        <a href={`mailto:${c.email}`} className="inline-flex min-w-0 items-center gap-1.5 text-accent-text hover:underline">
                          <Mail size={13} aria-hidden="true" className="shrink-0" />
                          <span className="truncate">{c.email}</span>
                        </a>
                      )}
                      {(c.phone ?? c.fax) && (
                        <span className="inline-flex items-center gap-1.5">
                          <Phone size={13} aria-hidden="true" />
                          {c.phone ?? `fax ${c.fax}`}
                        </span>
                      )}
                    </div>
                    <Link
                      href={hrefWith("/ludzie", { klub: c.code })}
                      className="mt-auto inline-flex w-fit items-center rounded-sm pt-3 text-[0.8125rem] font-medium text-accent-text hover:underline"
                    >
                      Posłowie klubu →
                    </Link>
                  </Card>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
