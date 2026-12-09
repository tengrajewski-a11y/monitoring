import Link from "next/link";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Check, Minus } from "lucide-react";
import { requireAdmin } from "@/lib/auth";
import { getDataStatus, type PlenaryDayStatus, type RecordStatus } from "@/lib/sejm/data-status";
import { formatDayShort, formatTimePL } from "@/lib/sejm/format";
import { NOT_LISTED_STATUS } from "@/lib/sejm/upcoming";
import { Badge, Card, EmptyState, FormMessage, Section, StatTile, Table, Td, Th, Tr, type Tone } from "@/components/ui";
import { AutoRefreshWhile, RunImportButton } from "@/components/sejm/RunImportButton";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Stan danych" };

const DAY_STATUS: Record<PlenaryDayStatus, { label: string; tone: Tone }> = {
  ok: { label: "komplet", tone: "success" },
  "not-imported": { label: "nie pobrano", tone: "warning" },
  "no-statements": { label: "brak stenogramu", tone: "warning" },
  incomplete: { label: "wypowiedzi bez treści", tone: "warning" },
  error: { label: "błąd pobrania", tone: "danger" },
};

const RECORD_STATUS: Record<RecordStatus, { label: string; tone: Tone; hint: string }> = {
  ok: { label: "jest zapis", tone: "success", hint: "" },
  closed: { label: "niejawne", tone: "neutral", hint: "posiedzenie zamknięte — zapisu nie publikuje się" },
  pending: { label: "jeszcze nieopublikowany", tone: "neutral", hint: "zapisy pojawiają się zwykle 2–4 tygodnie po posiedzeniu" },
  overdue: { label: "brak > 30 dni", tone: "warning", hint: "API wciąż zwraca 404 — sprawdzane ponownie co ~20 h" },
  error: { label: "błąd pobrania", tone: "danger", hint: "ponawiane przy każdym imporcie" },
  unchecked: { label: "niesprawdzony", tone: "warning", hint: "czeka na import zapisów" },
};

const STATUS_TONE: Record<string, Tone> = { success: "success", fallback: "warning", error: "danger" };
const STATUS_LABEL: Record<string, string> = { success: "OK", fallback: "dane zapasowe", error: "błąd" };

function dateTime(d: Date | null | undefined) {
  if (!d) return "—";
  return `${new Date(d).toLocaleDateString("pl-PL", { timeZone: "Europe/Warsaw" })} ${formatTimePL(d)}`;
}

function Yes({ ok, label }: { ok: boolean; label: string }) {
  return ok ? (
    <Check size={15} aria-label={`${label}: jest`} className="text-success" />
  ) : (
    <Minus size={15} aria-label={`${label}: brak`} className="text-warning" />
  );
}

function Stats({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{children}</div>;
}

export default async function DataStatusPage() {
  await requireAdmin();
  const s = await getDataStatus();
  const running = new Set(s.running);
  const anyRunning = running.size > 0;
  const plenaryProblems = s.plenary.days.filter((d) => d.status !== "ok");
  const missingPeople = s.people.mpsApi !== null && s.people.mpsTotal < s.people.mpsApi;

  return (
    <div className="flex flex-col gap-8">
      <AutoRefreshWhile active={anyRunning} />

      <Card className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-foreground">Kompletność danych</p>
          <p className="mt-0.5 text-[0.8125rem] text-muted">
            Ostatnie przebiegi importów i luki z ostatnich {Math.round((s.today.getTime() - s.windowFrom.getTime()) / 86_400_000)} dni.
            Każdy import można ponowić osobno — działają blokady jak w harmonogramie (równoległy przebieg dostaje „już trwa”).
          </p>
          {anyRunning && (
            <FormMessage tone="info" className="mt-2">
              Trwa: {[...running].map((r) => ({ all: "pełny import", sejmRecords: "stenogramy/zapisy", sejmPeople: "posłowie", sejmUpcoming: "harmonogram komisji" })[r]).join(", ")} — strona odświeża się sama.
            </FormMessage>
          )}
        </div>
        <RunImportButton job="all" label="Pełny import (wszystkie źródła)" running={running.has("all")} variant="primary" />
      </Card>

      <Section title="Źródła" description="Ostatni przebieg każdego importu; „błędy 7 dni” = przebiegi zakończone błędem albo danymi zapasowymi.">
        {s.sources.length === 0 ? (
          <EmptyState compact title="Żaden import jeszcze się nie odbył" />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Import</Th>
                <Th>Ostatni przebieg</Th>
                <Th>Status</Th>
                <Th className="text-right">Pozycje</Th>
                <Th>Ostatni sukces</Th>
                <Th className="text-right">Błędy 7 dni</Th>
                <Th>Komunikat</Th>
              </tr>
            </thead>
            <tbody>
              {s.sources.map((l) => (
                <Tr key={`${l.source}-${l.connector}-${l.platform}`}>
                  <Td className="font-medium text-foreground">{l.label}</Td>
                  <Td className="whitespace-nowrap text-xs text-muted">{dateTime(l.startedAt)}</Td>
                  <Td>
                    <Badge tone={STATUS_TONE[l.status] ?? "neutral"}>{STATUS_LABEL[l.status] ?? l.status}</Badge>
                  </Td>
                  <Td className="tnum text-right">{l.itemsFound}</Td>
                  <Td className="whitespace-nowrap text-xs text-muted">{dateTime(l.lastSuccessAt)}</Td>
                  <Td className="tnum text-right">{l.errors7d || "—"}</Td>
                  <Td className="max-w-[28rem] text-xs text-muted">
                    {l.errorMessage ? <span title={l.errorMessage}>{l.errorMessage.slice(0, 220)}{l.errorMessage.length > 220 ? "…" : ""}</span> : "—"}
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Section>

      <Section
        title="Posłowie, kluby i komisje"
        description="Pełna lista posłów 10. kadencji (także wygasłe mandaty) i składy komisji z API Sejmu."
        action={<RunImportButton job="people" label="Importuj posłów" running={running.has("sejmPeople")} />}
      >
        <Stats>
          <StatTile
            label="Posłowie w bazie"
            value={s.people.mpsTotal}
            hint={s.people.mpsApi !== null ? `API: ${s.people.mpsApi} · urzędujący ${s.people.mpsActive}` : `urzędujący ${s.people.mpsActive}`}
          />
          <StatTile label="Kluby i koła" value={s.people.clubs} />
          <StatTile label="Komisje (aktywne)" value={s.people.committeesActive} hint={`${s.people.members} członkostw`} />
          <StatTile
            label="Ostatni import"
            value={s.people.lastPeopleAt ? formatDayShort(s.people.lastPeopleAt) : "—"}
            hint={s.people.lastPeopleMode === "per-record" ? "tryb zapasowy (API odrzuciło listy)" : s.people.lastPeopleAt ? formatTimePL(s.people.lastPeopleAt) : "nie było"}
          />
        </Stats>
        <ul className="mt-3 flex flex-col gap-1.5 text-[0.8125rem]">
          {missingPeople && <li className="text-warning">W bazie jest mniej posłów niż w API ({s.people.mpsTotal} z {s.people.mpsApi}).</li>}
          {s.people.mpsNoEmail > 0 && <li className="text-warning">{s.people.mpsNoEmail} posłów bez adresu e-mail (niepełny rekord — zostanie uzupełniony importem).</li>}
          {s.people.committeesNoMembers.length > 0 && (
            <li className="text-warning">
              Komisje bez składu: {s.people.committeesNoMembers.map((c) => `${c.code}${c.isFallback ? " (dane przykładowe)" : ""}`).join(", ")}
            </li>
          )}
          {s.people.committeesNoChair.length > 0 && (
            <li className="text-warning">Komisje bez przewodniczącego w składzie: {s.people.committeesNoChair.map((c) => c.code).join(", ")}</li>
          )}
          {!missingPeople && s.people.mpsNoEmail === 0 && s.people.committeesNoMembers.length === 0 && s.people.committeesNoChair.length === 0 && s.people.mpsTotal > 0 && (
            <li className="text-success">Komplet: każda aktywna komisja ma skład z przewodniczącym, każdy poseł ma e-mail.</li>
          )}
        </ul>
      </Section>

      <Section
        title="Nadchodzące posiedzenia komisji"
        description="Harmonogram z API Sejmu (porządek obrad, godzina, sala, transmisja), odświeżany co 30 min. Posiedzenia podkomisji nie są importowane."
        action={<RunImportButton job="upcoming" label="Odśwież harmonogram" running={running.has("sejmUpcoming")} />}
      >
        <Stats>
          <StatTile label="Zaplanowane posiedzenia" value={s.upcoming.total} hint={`${s.upcoming.committees} komisji`} />
          <StatTile label="Najdalsze" value={s.upcoming.lastDate ? formatDayShort(s.upcoming.lastDate) : "—"} hint={s.upcoming.lastRun?.mode ?? undefined} />
          <StatTile
            label="Braki"
            value={s.upcoming.withoutAgenda + s.upcoming.withoutTime + s.upcoming.withoutRoom}
            hint={`porządek ${s.upcoming.withoutAgenda} · godzina ${s.upcoming.withoutTime} · sala ${s.upcoming.withoutRoom} · transmisja ${s.upcoming.withoutVideo}`}
          />
          <StatTile
            label="Ostatnie odświeżenie"
            value={s.upcoming.lastRun ? formatTimePL(s.upcoming.lastRun.startedAt) : "—"}
            hint={s.upcoming.lastRun ? `${formatDayShort(s.upcoming.lastRun.startedAt)} · ${STATUS_LABEL[s.upcoming.lastRun.status] ?? s.upcoming.lastRun.status}` : "nie było"}
          />
        </Stats>
        {s.upcoming.notListed.length > 0 && (
          <FormMessage tone="danger" className="mt-3">
            Zniknęły z harmonogramu (odwołane lub przeniesione):{" "}
            {s.upcoming.notListed.map((u) => `${u.committee.code} nr ${u.number} (${formatDayShort(u.date)})`).join(", ")}
          </FormMessage>
        )}
        {s.upcoming.next.length === 0 ? (
          <EmptyState compact className="mt-3" title="Brak zaplanowanych posiedzeń w bazie" description="Odśwież harmonogram — API publikuje posiedzenia zwykle 1–3 tygodnie naprzód." />
        ) : (
          <Table className="mt-3">
            <thead>
              <tr>
                <Th>Termin</Th>
                <Th>Komisja</Th>
                <Th>Sala</Th>
                <Th className="text-center">Porządek</Th>
                <Th className="text-center">Transmisja</Th>
                <Th>Status</Th>
              </tr>
            </thead>
            <tbody>
              {s.upcoming.next.map((u) => (
                <Tr key={u.id}>
                  <Td className="whitespace-nowrap text-xs">{u.startTime ? dateTime(u.startTime) : formatDayShort(u.date)}</Td>
                  <Td>
                    <Link href={`/komisje/${u.committee.code}`} className="text-sm font-medium text-foreground hover:underline">
                      {u.committee.code}
                    </Link>{" "}
                    <span className="text-xs text-muted">nr {u.number}</span>
                  </Td>
                  <Td className="max-w-[16rem] truncate text-xs text-muted">{u.room ?? "—"}</Td>
                  <Td className="text-center"><Yes ok={Boolean(u.agenda?.trim())} label="Porządek obrad" /></Td>
                  <Td className="text-center"><Yes ok={Boolean(u.videoUrl || u.remoteUrl)} label="Transmisja" /></Td>
                  <Td className="text-xs text-muted">{u.status === NOT_LISTED_STATUS ? "zniknęło z harmonogramu" : (u.status ?? "—")}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Section>

      <Section
        title="Stenogramy posiedzeń Sejmu"
        description="Dni obrad z okna: czy jest lista wypowiedzi i czy każda wypowiedź ma treść."
        action={<RunImportButton job="plenary" label="Importuj stenogramy" running={running.has("sejmRecords")} />}
      >
        <Stats>
          <StatTile label="Dni obrad w oknie" value={s.plenary.days.length} />
          <StatTile label="Komplet" value={s.plenary.counts.ok ?? 0} />
          <StatTile label="Z lukami" value={plenaryProblems.length} />
          <StatTile label="Wypowiedzi bez treści" value={s.plenary.statementsWithoutText} />
        </Stats>
        {plenaryProblems.length > 0 && (
          <Table className="mt-3">
            <thead>
              <tr>
                <Th>Dzień</Th>
                <Th>Posiedzenie</Th>
                <Th>Stan</Th>
                <Th className="text-right">Wypowiedzi (z treścią / w API)</Th>
                <Th>Uwagi</Th>
              </tr>
            </thead>
            <tbody>
              {plenaryProblems.map((d) => (
                <Tr key={`${d.sitting}-${d.date.toISOString()}`}>
                  <Td className="whitespace-nowrap">
                    <Link href={`/sejm/${d.sitting}/${d.date.toISOString().slice(0, 10)}`} className="hover:underline">
                      {formatDayShort(d.date)}
                    </Link>
                  </Td>
                  <Td className="tnum">{d.sitting}.</Td>
                  <Td><Badge tone={DAY_STATUS[d.status].tone}>{DAY_STATUS[d.status].label}</Badge></Td>
                  <Td className="tnum text-right">{d.withText} / {d.statementsCount}</Td>
                  <Td className="max-w-[24rem] text-xs text-muted">{d.lastError ?? (d.checkedAt ? `sprawdzono ${dateTime(d.checkedAt)}` : "—")}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Section>

      <Section
        title="Oficjalne zapisy posiedzeń komisji"
        description="Przeszłe posiedzenia komisji z okna i powód braku zapisu."
        action={
          <div className="flex flex-wrap gap-2">
            <RunImportButton job="committee-records" label="Importuj zapisy" running={running.has("sejmRecords")} />
            <RunImportButton job="retry-records" label="Sprawdź ponownie brakujące" running={running.has("sejmRecords")} variant="ghost" />
          </div>
        }
      >
        <Stats>
          <StatTile label="Posiedzenia w oknie" value={s.committeeRecords.total} hint={`niejawne: ${s.committeeRecords.counts.closed ?? 0}`} />
          <StatTile label="Z zapisem" value={s.committeeRecords.counts.ok ?? 0} />
          <StatTile
            label="Bez zapisu"
            value={(s.committeeRecords.counts.pending ?? 0) + (s.committeeRecords.counts.overdue ?? 0) + (s.committeeRecords.counts.error ?? 0) + (s.committeeRecords.counts.unchecked ?? 0)}
            hint={`nieopubl. ${s.committeeRecords.counts.pending ?? 0} · >30 dni ${s.committeeRecords.counts.overdue ?? 0} · błąd ${s.committeeRecords.counts.error ?? 0} · niesprawdz. ${s.committeeRecords.counts.unchecked ?? 0}`}
          />
          <StatTile label="Bez porządku obrad" value={s.committeeRecords.withoutAgenda} hint={s.committeeRecords.fallback ? `dane przykładowe: ${s.committeeRecords.fallback}` : undefined} />
        </Stats>
        {s.committeeRecords.missing.length > 0 && (
          <Table className="mt-3">
            <thead>
              <tr>
                <Th>Data</Th>
                <Th>Komisja</Th>
                <Th>Powód</Th>
                <Th>Szczegóły</Th>
              </tr>
            </thead>
            <tbody>
              {s.committeeRecords.missing.map((r) => (
                <Tr key={r.id}>
                  <Td className="whitespace-nowrap text-xs">{formatDayShort(r.date)}</Td>
                  <Td>
                    <Link href={`/komisje/${r.committee.code}`} className="font-medium text-foreground hover:underline">
                      {r.committee.code}
                    </Link>{" "}
                    <span className="text-xs text-muted">nr {r.number}</span>
                  </Td>
                  <Td><Badge tone={RECORD_STATUS[r.recordStatus].tone}>{RECORD_STATUS[r.recordStatus].label}</Badge></Td>
                  <Td className="max-w-[28rem] text-xs text-muted">
                    {r.recordError ?? (r.recordCheckedAt ? `sprawdzono ${dateTime(r.recordCheckedAt)} — ${RECORD_STATUS[r.recordStatus].hint}` : RECORD_STATUS[r.recordStatus].hint)}
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Section>
    </div>
  );
}
