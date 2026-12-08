import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { firstParam } from "@/lib/search-params";
import { COMMITTEE_TYPE_LABEL } from "@/lib/labels";
import { parseCode } from "@/lib/sejm/params";
import { getPeopleOverview } from "@/lib/sejm/queries";

export const dynamic = "force-dynamic";

export default async function PeoplePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireUser();
  const sp = await searchParams;
  const club = parseCode(firstParam(sp.klub));
  const q = firstParam(sp.q)?.slice(0, 100);
  const showInactive = firstParam(sp.wygasle) === "1";
  const { mps, clubs, committees } = await getPeopleOverview(user, { club, q, showInactive });
  const inputCls = "mt-1 rounded-md border border-border bg-surface px-3 py-2 text-sm";

  return (
    <div className="flex flex-col gap-8">
      <div>
        <p className="text-xs font-medium uppercase tracking-[0.2em] text-muted">Ludzie i kontakty</p>
        <h1 className="mt-2 font-brand text-2xl text-foreground sm:text-3xl">Posłowie, kluby i komisje</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted">
          Oficjalne dane kontaktowe z API Sejmu: telefony sekretariatów komisji i ich składy, adresy klubów, e-maile posłów.
        </p>
      </div>

      <section id="komisje">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-foreground">Numery do komisji</h2>
        <div className="flex flex-col gap-2">
          {committees.map((c) => (
            <details key={c.code} className="rounded-lg border border-border bg-surface p-4">
              <summary className="cursor-pointer">
                <span className="text-sm font-medium text-foreground">{c.name}</span>{" "}
                <span className="text-xs text-muted">
                  ({c.code}
                  {c.type ? `, ${COMMITTEE_TYPE_LABEL[c.type] ?? c.type}` : ""}) · tel. {c.phone ?? "—"} · {c.members.length} członków
                </span>
              </summary>
              <div className="mt-3 flex flex-wrap gap-4 text-xs">
                <Link href={`/komisje/${c.code}`} className="font-medium hover:underline">
                  Posiedzenia komisji
                </Link>
                <Link href={`/sejm/szukaj?zrodlo=komisje&komisja=${encodeURIComponent(c.code)}&sort=data&q=`} className="hover:underline">
                  Wypowiedzi na posiedzeniach
                </Link>
              </div>
              <table className="mt-3 w-full text-left text-sm">
                <thead className="text-xs text-muted">
                  <tr>
                    <th className="py-1 pr-3 font-normal">Poseł</th>
                    <th className="py-1 pr-3 font-normal">Funkcja</th>
                    <th className="py-1 pr-3 font-normal">Klub</th>
                    <th className="py-1 font-normal">E-mail</th>
                  </tr>
                </thead>
                <tbody>
                  {c.members.map((m) => (
                    <tr key={m.mp.sejmId} className="border-t border-border">
                      <td className="py-1 pr-3">
                        <Link href={`/ludzie/${m.mp.sejmId}`} className="hover:underline">
                          {m.mp.firstLastName}
                        </Link>
                      </td>
                      <td className="py-1 pr-3 text-muted">{m.function ?? "członek"}</td>
                      <td className="py-1 pr-3 text-muted">{m.club ?? ""}</td>
                      <td className="py-1 text-muted">{m.mp.email && <a href={`mailto:${m.mp.email}`}>{m.mp.email}</a>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          ))}
          {committees.length === 0 && <p className="text-sm text-muted">Brak danych — uruchom import Sejmu.</p>}
        </div>
      </section>

      <section id="kluby">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-foreground">Kluby i koła</h2>
        <table className="w-full text-left text-sm">
          <thead className="text-xs text-muted">
            <tr>
              <th className="py-1 pr-3 font-normal">Klub</th>
              <th className="py-1 pr-3 font-normal">Posłów</th>
              <th className="py-1 pr-3 font-normal">E-mail</th>
              <th className="py-1 font-normal">Telefon</th>
            </tr>
          </thead>
          <tbody>
            {clubs.map((c) => (
              <tr key={c.id} className="border-t border-border">
                <td className="py-1 pr-3">
                  <Link href={`/ludzie?klub=${encodeURIComponent(c.code)}#poslowie`} className="hover:underline">
                    {c.name}
                  </Link>
                </td>
                <td className="py-1 pr-3 text-muted">{c.membersCount ?? ""}</td>
                <td className="py-1 pr-3 text-muted">{c.email}</td>
                <td className="py-1 text-muted">{c.phone ?? c.fax ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section id="poslowie">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-foreground">Posłowie</h2>
        <form action="/ludzie" className="mb-3 flex flex-wrap items-end gap-2">
          <label className="flex flex-col text-xs text-muted">
            Imię, nazwisko lub okręg
            <input name="q" defaultValue={q ?? ""} className={inputCls} />
          </label>
          <label className="flex flex-col text-xs text-muted">
            Klub
            <select name="klub" defaultValue={club ?? ""} className={inputCls}>
              <option value="">wszystkie</option>
              {clubs.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2 text-xs text-muted">
            <input type="checkbox" name="wygasle" value="1" defaultChecked={showInactive} /> także wygasłe mandaty
          </label>
          <button type="submit" className="rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background">
            Filtruj
          </button>
        </form>
        <p className="mb-2 text-sm text-muted">{mps.length} posłów</p>
        <table className="w-full text-left text-sm">
          <thead className="text-xs text-muted">
            <tr>
              <th className="py-1 pr-3 font-normal">Poseł</th>
              <th className="py-1 pr-3 font-normal">Klub</th>
              <th className="py-1 pr-3 font-normal">Okręg</th>
              <th className="py-1 pr-3 font-normal">Komisje</th>
              <th className="py-1 font-normal">E-mail</th>
            </tr>
          </thead>
          <tbody>
            {mps.map((m) => (
              <tr key={m.sejmId} className="border-t border-border">
                <td className="py-1 pr-3">
                  <Link href={`/ludzie/${m.sejmId}`} className="hover:underline">
                    {m.firstLastName}
                  </Link>
                  {!m.active && <span className="ml-2 text-xs text-muted">(mandat wygasł)</span>}
                </td>
                <td className="py-1 pr-3 text-muted">{m.club}</td>
                <td className="py-1 pr-3 text-muted">
                  {m.districtNum ? `${m.districtNum}. ${m.districtName ?? ""}` : ""}
                </td>
                <td className="py-1 pr-3 text-muted">{m._count.committees}</td>
                <td className="py-1 text-muted">{m.email && <a href={`mailto:${m.email}`}>{m.email}</a>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
