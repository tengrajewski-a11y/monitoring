import Link from "next/link";
import type { Metadata } from "next";
import { ArrowRight } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { getDomainsOverview } from "@/lib/queries";
import { pluralizePL } from "@/lib/labels";
import type { CSSProperties } from "react";
import { Card, DomainIcon, EmptyState, PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Dziedziny" };

export default async function DziedzinyPage() {
  const user = await requireUser();
  const domains = await getDomainsOverview(user);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Przegląd"
        title="Dziedziny monitoringu"
        description="Dokumenty z Sejmu RP, RCL i EUR-Lex są automatycznie klasyfikowane do dziedzin na podstawie słów kluczowych."
      />

      {domains.length === 0 ? (
        <EmptyState title="Brak dziedzin" description="Nie masz jeszcze przypisanych dziedzin monitoringu." />
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-[repeat(auto-fill,minmax(320px,1fr))]">
          {domains.map((domain) => (
            <Card
              key={domain.id}
              as="article"
              className="dm-card flex flex-col"
              style={{ "--d": domain.color } as CSSProperties}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <DomainIcon icon={domain.icon} slug={domain.slug} color={domain.color} size="md" />
                  <h2 className="text-base font-semibold text-foreground">{domain.name}</h2>
                </div>
                <p className="shrink-0 text-right">
                  <span className="tnum block text-2xl font-semibold leading-none tracking-[-0.02em] text-foreground">
                    {domain._count.items}
                  </span>
                  <span className="text-xs text-muted">
                    {pluralizePL(domain._count.items, "pozycja", "pozycje", "pozycji")}
                  </span>
                </p>
              </div>
              {domain.description && (
                <p className="mt-2 text-sm leading-relaxed text-muted">{domain.description}</p>
              )}
              <div className="mt-4">
                <p className="text-xs font-medium text-secondary">Słowa kluczowe</p>
                <ul className="mt-2 flex flex-wrap gap-1.5">
                  {domain.keywords.slice(0, 12).map((k) => (
                    <li key={k.id} className="rounded-md bg-sunken px-2 py-0.5 text-xs text-secondary">
                      {k.term}
                    </li>
                  ))}
                  {domain.keywords.length > 12 && (
                    <li className="px-1 py-0.5 text-xs text-muted">+{domain.keywords.length - 12} więcej</li>
                  )}
                </ul>
              </div>
              <Link
                href={`/monitoring?dziedzina=${domain.slug}`}
                className="group mt-auto inline-flex w-fit items-center gap-1 rounded-md pt-4 text-sm font-medium text-accent-text"
              >
                Zobacz monitorowane pozycje
                <ArrowRight size={15} aria-hidden="true" className="transition-transform group-hover:translate-x-0.5" />
              </Link>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
