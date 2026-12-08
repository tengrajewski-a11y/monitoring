import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { SearchX } from "lucide-react";
import { getItems } from "@/lib/queries";
import { getDomainFilter } from "@/lib/domain-filter.server";
import { DomainFilterChips } from "@/components/shell/DomainFilter";
import { DomainScopeNote } from "@/components/shell/DomainScopeNote";
import { ItemRow } from "@/components/ItemCard";
import { FilterBar } from "@/components/FilterBar";
import { requireUser } from "@/lib/auth";
import { parseItemSearchParams } from "@/lib/search-params";
import { pluralizePL } from "@/lib/labels";
import { EmptyState, List, PageHeader, buttonClasses } from "@/components/ui";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Monitoring" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function MonitoringPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const user = await requireUser();
  // Parametry z URL są niezaufane — niepoprawne wartości enumów są ignorowane (zamiast błędu 500).
  const sp = await searchParams;
  const filters = parseItemSearchParams(sp);
  // Dziedzina z URL ma pierwszeństwo przed globalnym filtrem branż (ciasteczko).
  const df = await getDomainFilter(user, filters.domainSlug);
  const items = await getItems(user, { ...filters, ...df.query }, 100);
  const domain = df.urlDomain;
  const withoutDomain = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) if (k !== "dziedzina" && typeof v === "string") withoutDomain.set(k, v);
  const clearUrlHref = `/monitoring${withoutDomain.size ? `?${withoutDomain}` : ""}`;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Legislacja"
        title={domain ? domain.name : "Monitoring"}
        description="Projekty i akty prawne z Sejmu RP, Rządowego Centrum Legislacji i EUR-Lex — klasyfikowane do dziedzin."
      />

      <DomainFilterChips />
      {domain && <DomainScopeNote urlDomain={domain} clearUrlHref={clearUrlHref} />}

      <Suspense>
        <FilterBar />
      </Suspense>

      <div className="flex flex-col gap-3">
        <p className="text-[0.8125rem] text-muted" aria-live="polite">
          <span className="tnum font-medium text-secondary">{items.length}</span>{" "}
          {pluralizePL(items.length, "pozycja", "pozycje", "pozycji")}
          {filters.q ? ` dla „${filters.q}”` : ""}
          {df.source === "global" && ` · ${df.selected.map((d) => d.name).join(", ")}`}
        </p>
        {items.length > 0 ? (
          <List>
            {items.map((item) => (
              <ItemRow key={item.id} item={item} />
            ))}
          </List>
        ) : (
          <EmptyState
            icon={<SearchX size={18} aria-hidden="true" />}
            title="Brak pozycji spełniających kryteria"
            description="Zmień frazę lub poluzuj filtry — wyszukiwanie obejmuje tytuł, opis, instytucję i etap."
            action={
              <Link href="/monitoring" className={buttonClasses({ variant: "secondary", size: "sm" })}>
                Wyczyść filtry
              </Link>
            }
          />
        )}
      </div>
    </div>
  );
}
