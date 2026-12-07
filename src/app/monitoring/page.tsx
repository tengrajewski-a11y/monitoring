import { Suspense } from "react";
import { getDomains, getItems } from "@/lib/queries";
import { ItemCard } from "@/components/ItemCard";
import { FilterBar } from "@/components/FilterBar";
import { requireUser } from "@/lib/auth";
import { parseItemSearchParams } from "@/lib/search-params";

export const dynamic = "force-dynamic";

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

  return (
    <div className="flex flex-col gap-6">
      <div>
        <p className="text-xs font-medium uppercase tracking-[0.2em] text-muted">
          Monitoring legislacyjny
        </p>
        <h1 className="mt-2 font-brand text-2xl text-foreground sm:text-3xl">
          Wszystkie pozycje
        </h1>
      </div>

      <Suspense>
        <FilterBar domains={domains} />
      </Suspense>

      <p className="text-sm text-muted">
        {items.length} {items.length === 1 ? "pozycja" : "pozycji"}
      </p>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {items.map((item) => (
          <ItemCard key={item.id} item={item} />
        ))}
        {items.length === 0 && (
          <p className="col-span-full rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted">
            Brak pozycji spełniających wybrane kryteria.
          </p>
        )}
      </div>
    </div>
  );
}
