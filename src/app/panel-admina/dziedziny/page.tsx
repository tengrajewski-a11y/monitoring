import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { updateDomain, toggleDomainActive } from "./actions";
import { Card, DomainDot, Field, Input, Textarea, buttonClasses } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function DziedzinyAdminPage() {
  // Layout nie jest barierą bezpieczeństwa (nie renderuje się ponownie przy nawigacji) — sprawdzamy w stronie.
  await requireAdmin();

  const domains = await prisma.domain.findMany({
    orderBy: { order: "asc" },
    include: { _count: { select: { items: true } } },
  });

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted">
        Słowa kluczowe (klasyfikacja dokumentów) edytuje się w kodzie —{" "}
        <code className="rounded bg-sunken px-1 py-0.5 font-mono text-xs text-secondary">src/lib/domains.ts</code>.
        Poniżej zmienisz nazwę, opis, kolor i widoczność dziedziny.
      </p>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-[repeat(auto-fill,minmax(340px,1fr))]">
        {domains.map((domain) => (
          <Card key={domain.id} as="article">
            <div className="flex items-center justify-between gap-3">
              <span className="inline-flex min-w-0 items-center gap-2 text-sm font-semibold text-foreground">
                <DomainDot color={domain.color} className="h-2.5 w-2.5" />
                <span className="truncate">{domain.name}</span>
              </span>
              <form action={toggleDomainActive}>
                <input type="hidden" name="id" value={domain.id} />
                <button
                  type="submit"
                  title={domain.active ? "Kliknij, aby ukryć" : "Kliknij, aby pokazać"}
                  className={`inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors ${
                    domain.active
                      ? "border-success/25 bg-success-soft text-success hover:border-success/50"
                      : "border-border bg-sunken text-muted hover:border-border-strong"
                  }`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${domain.active ? "bg-success" : "bg-subtle"}`} aria-hidden="true" />
                  {domain.active ? "Widoczna" : "Ukryta"}
                  <span className="sr-only">{domain.active ? " — ukryj dziedzinę" : " — pokaż dziedzinę"}</span>
                </button>
              </form>
            </div>
            <p className="mt-1 text-xs text-muted">{domain._count.items} pozycji</p>

            <form action={updateDomain} className="mt-4 flex flex-col gap-3">
              <input type="hidden" name="id" value={domain.id} />
              <Field label="Nazwa" htmlFor={`name-${domain.id}`}>
                <Input id={`name-${domain.id}`} name="name" defaultValue={domain.name} required />
              </Field>
              <Field label="Opis" htmlFor={`desc-${domain.id}`}>
                <Textarea id={`desc-${domain.id}`} name="description" defaultValue={domain.description ?? ""} rows={2} />
              </Field>
              <div className="flex items-end gap-3">
                <Field label="Kolor" htmlFor={`color-${domain.id}`}>
                  <input
                    id={`color-${domain.id}`}
                    name="color"
                    type="color"
                    defaultValue={domain.color}
                    className="h-10 w-14 cursor-pointer rounded-md border border-border-strong/80 bg-surface p-1"
                  />
                </Field>
                <button type="submit" className={buttonClasses({ variant: "secondary", className: "ml-auto" })}>
                  Zapisz
                </button>
              </div>
            </form>
          </Card>
        ))}
      </div>
    </div>
  );
}
