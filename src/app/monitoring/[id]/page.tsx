import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowUpRight, History } from "lucide-react";
import { getItemById } from "@/lib/queries";
import { requireUser } from "@/lib/auth";
import { StatusBadge, KindLabel, FallbackNotice } from "@/components/badges";
import { Card, ChannelChip, DomainChip, EmptyState, EventTypeBadge, MetaList, buttonClasses } from "@/components/ui";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Pozycja monitoringu" };

const dateFmt = new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "long", year: "numeric" });

export default async function ItemDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await requireUser();
  // Pozycja spoza dziedzin klienta zwraca null → 404 (bez ujawniania, że istnieje).
  const item = await getItemById(user, id);
  if (!item) notFound();

  const meta = [
    item.institution && { label: "Instytucja", value: item.institution },
    item.stage && { label: "Aktualny etap", value: item.stage },
    item.documentDate && { label: "Data dokumentu", value: dateFmt.format(new Date(item.documentDate)) },
    item.publishedAt && { label: "Data publikacji", value: dateFmt.format(new Date(item.publishedAt)) },
  ].filter(Boolean) as { label: string; value: string }[];

  return (
    <div className="flex flex-col gap-6">
      <Link
        href="/monitoring"
        className="inline-flex w-fit items-center gap-1.5 rounded-md text-[0.8125rem] font-medium text-muted transition-colors hover:text-foreground"
      >
        <ArrowLeft size={15} aria-hidden="true" />
        Monitoring
      </Link>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <Card padding="lg" as="article">
          <div className="flex flex-wrap items-center gap-2">
            <ChannelChip channel={item.source} short={false} />
            <StatusBadge status={item.status} />
            <KindLabel kind={item.kind} />
            {item.isFallback && <FallbackNotice />}
          </div>

          <h1 className="mt-4 text-[1.375rem] font-semibold leading-snug tracking-[-0.01em] text-foreground text-pretty sm:text-[1.625rem]">
            {item.title}
          </h1>

          {item.summary && (
            <p className="mt-3 text-[0.9375rem] leading-relaxed text-secondary">{item.summary}</p>
          )}

          {item.domains.length > 0 && (
            <div className="mt-5 flex flex-wrap gap-1.5">
              {item.domains.map(({ domain }) => (
                <DomainChip
                  key={domain.id}
                  name={domain.name}
                  color={domain.color}
                  href={`/monitoring?dziedzina=${domain.slug}`}
                />
              ))}
            </div>
          )}

          {meta.length > 0 && <MetaList items={meta} className="mt-6 border-t border-border pt-6" />}

          <div className="mt-6 border-t border-border pt-6">
            <a
              href={item.url}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonClasses({ variant: "primary" })}
            >
              Otwórz w źródle
              <ArrowUpRight size={16} aria-hidden="true" />
              <span className="sr-only">(otwiera się w nowej karcie)</span>
            </a>
          </div>
        </Card>

        <section aria-labelledby="historia" className="flex flex-col gap-3">
          <h2 id="historia" className="text-[0.9375rem] font-semibold text-foreground">
            Historia procesu
          </h2>
          {item.events.length > 0 ? (
            <Card>
              <ol className="relative">
                {item.events.map((event, i) => (
                  <li key={event.id} className="relative flex gap-3 pb-5 last:pb-0">
                    {i < item.events.length - 1 && (
                      <span aria-hidden="true" className="absolute left-[7px] top-5 h-[calc(100%-12px)] w-px bg-border" />
                    )}
                    <span
                      aria-hidden="true"
                      className={`relative mt-1 flex h-[15px] w-[15px] shrink-0 items-center justify-center rounded-full border-2 ${
                        i === 0 ? "border-accent bg-accent-soft" : "border-border-strong bg-surface"
                      }`}
                    >
                      {i === 0 && <span className="h-1.5 w-1.5 rounded-full bg-accent" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <EventTypeBadge type={event.type} />
                        {event.date && (
                          <time dateTime={new Date(event.date).toISOString()} className="tnum text-xs text-muted">
                            {dateFmt.format(new Date(event.date))}
                          </time>
                        )}
                      </div>
                      <p className={`mt-1 text-sm leading-snug ${i === 0 ? "font-semibold text-foreground" : "text-secondary"}`}>
                        {event.label}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            </Card>
          ) : (
            <EmptyState
              compact
              icon={<History size={18} aria-hidden="true" />}
              title="Brak historii"
              description="Kolejne etapy pojawią się po wykryciu zmian przy imporcie."
            />
          )}
        </section>
      </div>
    </div>
  );
}
