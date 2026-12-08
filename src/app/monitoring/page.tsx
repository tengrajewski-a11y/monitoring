import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { SearchX } from "lucide-react";
import { getDomains, getItems } from "@/lib/queries";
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
  const filters = parseItemSearchParams(await searchParams);
  const [domains, items] = await Promise.all([getDomains(user), getItems(user, filters, 100)]);
  const domain = domains.find((d) => d.slug === filters.domainSlug);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Legislacja"
        title={domain ? domain.name : "Monitoring"}
        description="Projekty i akty prawne z Sejmu RP, Rządowego Centrum Legislacji i EUR-Lex — klasyfikowane do dziedzin."
      />

      <Suspense>
        <FilterBar domains={domains} />
      </Suspense>

      <div className="flex flex-col gap-3">
        <p className="text-[0.8125rem] text-muted" aria-live="polite">
          <span className="tnum font-medium text-secondary">{items.length}</span>{" "}
          {pluralizePL(items.length, "pozycja", "pozycje", "pozycji")}
          {filters.q ? ` dla „${filters.q}”` : ""}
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
