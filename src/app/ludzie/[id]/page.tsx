import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { parsePositiveInt } from "@/lib/sejm/params";
import { getMpProfile } from "@/lib/sejm/queries";
import { formatDayPL, isoDay, SOURCE_LABEL_PL } from "@/lib/sejm/format";

export const dynamic = "force-dynamic";

export default async function MpPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const sejmId = parsePositiveInt((await params).id, 100_000);
  if (!sejmId) notFound();
  const profile = await getMpProfile(user, sejmId);
  if (!profile) notFound();
  const { mp, club, statements } = profile;

  return (
    <div className="flex flex-col gap-6">
      <Link href="/ludzie#poslowie" className="text-sm text-muted hover:text-foreground">
        ← Posłowie
      </Link>

      <div className="rounded-lg border border-border bg-surface p-5 sm:p-8">
        <p className="text-xs uppercase tracking-wide text-muted">Poseł na Sejm RP, {mp.term}. kadencja</p>
        <h1 className="mt-2 text-2xl font-semibold text-foreground">{mp.firstLastName}</h1>
        {!mp.active && (
          <p className="mt-1 text-sm text-muted">Mandat wygasł{mp.inactiveCause ? ` (${mp.inactiveCause})` : ""}</p>
        )}
        <dl className="mt-6 grid grid-cols-1 gap-4 border-t border-border pt-6 sm:grid-cols-2">
          <div>
            <dt className="text-xs uppercase tracking-wide text-muted">Klub</dt>
            <dd className="mt-1 text-sm text-foreground">{club?.name ?? mp.club ?? "—"}</dd>
            {club?.email && <dd className="text-xs text-muted">Klub: {club.email}</dd>}
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-muted">Okręg wyborczy</dt>
            <dd className="mt-1 text-sm text-foreground">
              {mp.districtNum ? `nr ${mp.districtNum} — ${mp.districtName ?? ""}` : "—"}
              {mp.voivodeship ? ` (woj. ${mp.voivodeship})` : ""}
            </dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-muted">E-mail (oficjalny)</dt>
            <dd className="mt-1 text-sm text-foreground">{mp.email ? <a href={`mailto:${mp.email}`}>{mp.email}</a> : "—"}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-muted">Zawód / głosy</dt>
            <dd className="mt-1 text-sm text-foreground">
              {mp.profession ?? "—"}
              {mp.numberOfVotes ? ` · ${mp.numberOfVotes.toLocaleString("pl-PL")} głosów` : ""}
            </dd>
          </div>
          {mp.photoUrl && (
            <div>
              <dt className="text-xs uppercase tracking-wide text-muted">Zdjęcie</dt>
              <dd className="mt-1 text-sm">
                <a href={mp.photoUrl} target="_blank" rel="noopener noreferrer" className="hover:underline">
                  Zdjęcie (API Sejmu) ↗
                </a>
              </dd>
            </div>
          )}
        </dl>
      </div>

      <section>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-foreground">Komisje</h2>
        <ul className="flex flex-col gap-1 text-sm">
          {mp.committees.map((c) => (
            <li key={c.committee.code}>
              <Link href={`/komisje/${c.committee.code}`} className="text-foreground hover:underline">
                {c.committee.name}
              </Link>{" "}
              <span className="text-muted">
                — {c.function ?? "członek"}
                {c.committee.phone ? ` · tel. sekretariatu ${c.committee.phone}` : ""}
              </span>
            </li>
          ))}
          {mp.committees.length === 0 && <li className="text-muted">Brak członkostwa w komisjach (wg API Sejmu).</li>}
        </ul>
      </section>

      <section>
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">
            Ostatnie wypowiedzi ({mp._count.statements} w bazie)
          </h2>
          <Link href={`/sejm/szukaj?posel=${mp.sejmId}&sort=data`} className="text-xs font-medium hover:underline">
            Szukaj w wypowiedziach posła →
          </Link>
        </div>
        <ol className="flex flex-col gap-2">
          {statements.map((s) => (
            <li key={s.id} className="rounded-lg border border-border bg-surface p-4">
              <p className="text-xs text-muted">
                {formatDayPL(s.date)} · {SOURCE_LABEL_PL[s.source]}:{" "}
                {s.source === "PLENARY" ? (
                  <Link href={`/sejm/${s.sittingNumber}/${isoDay(s.date)}`} className="hover:underline">
                    {s.sittingNumber}. posiedzenie Sejmu
                  </Link>
                ) : (
                  <Link href={`/komisje/${s.committeeCode}`} className="hover:underline">
                    {s.committeeName}
                  </Link>
                )}
              </p>
              {s.agendaItem && <p className="mt-1 text-xs text-muted">{s.agendaItem.slice(0, 250)}</p>}
              <p className="mt-2 text-sm text-muted">
                {(s.excerpt ?? "").replace(/\s+/g, " ")}
                {s.textLength > (s.excerpt?.length ?? 0) ? " …" : ""}
              </p>
              <Link href={`/sejm/wypowiedz/${s.id}`} className="mt-2 inline-block text-xs font-medium hover:underline">
                Cała wypowiedź
              </Link>
            </li>
          ))}
          {statements.length === 0 && <li className="text-sm text-muted">Brak wypowiedzi w pobranym okresie.</li>}
        </ol>
      </section>
    </div>
  );
}
