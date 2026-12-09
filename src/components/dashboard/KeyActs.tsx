import Link from "next/link";
import type { CSSProperties } from "react";
import { Scale } from "lucide-react";
import type { ItemKind, ItemStatus } from "@/generated/prisma/enums";
import { KIND_LABEL } from "@/lib/labels";
import { channelForSource } from "@/lib/channels";
import { StatusBadge } from "@/components/badges";
import { ChannelIcon } from "@/components/ui/ChannelIcon";
import { DomainChip } from "@/components/ui/Badge";
import { EventTypeBadge } from "@/components/ui/EventTypeBadge";
import { EmptyState } from "@/components/ui/Feedback";

export type KeyAct = {
  id: string;
  title: string;
  kind: ItemKind;
  status: ItemStatus;
  source: string;
  label: string;
  eventType: string | null;
  date: Date;
  recent: boolean;
  domains: { id: string; slug: string; name: string; color: string }[];
};

const dateFmt = new Intl.DateTimeFormat("pl-PL", { timeZone: "Europe/Warsaw", day: "numeric", month: "short" });

/**
 * Kluczowe akty prawne: ustawy, projekty i rozporządzenia z branż klientów,
 * z ostatnim ruchem w procesie (reguły: `src/lib/key-acts.ts`).
 */
export function KeyActs({ acts, filtered }: { acts: KeyAct[]; filtered: boolean }) {
  if (acts.length === 0) {
    return (
      <EmptyState
        compact
        icon={<Scale size={18} aria-hidden="true" />}
        title={filtered ? "Brak ruchu w aktach z wybranych branż" : "Brak ruchu w aktach prawnych"}
        description="Pojawią się tu ustawy, projekty i rozporządzenia z nowym etapem lub zmianą statusu."
      />
    );
  }
  return (
    <ol className="overflow-hidden rounded-lg border border-border bg-surface shadow-xs">
      {acts.map((a) => (
        <li key={a.id} className="border-b border-border last:border-0">
          <Link
            href={`/monitoring/${a.id}`}
            style={{ "--c": channelForSource(a.source)?.color ?? "var(--subtle)" } as CSSProperties}
            className="ch-rail group flex gap-3 px-4 py-3 transition-colors hover:bg-sunken/70 focus-visible:outline-offset-[-2px] sm:px-5"
          >
            <ChannelIcon channel={a.source} size="md" className="mt-0.5" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[0.6875rem] font-semibold uppercase tracking-[0.06em] text-muted">
                  {KIND_LABEL[a.kind] ?? a.kind}
                </span>
                <StatusBadge status={a.status} />
              </div>
              <p className="mt-1 line-clamp-2 text-sm font-medium leading-snug text-foreground group-hover:underline group-hover:decoration-border-strong group-hover:underline-offset-2">
                {a.title}
              </p>
              <div className="mt-1.5 flex min-w-0 items-center gap-2">
                <EventTypeBadge type={a.eventType} />
                <span className="min-w-0 flex-1 truncate text-[0.8125rem] text-secondary" title={a.label}>
                  {a.label}
                </span>
                {a.recent && (
                  <time dateTime={a.date.toISOString()} className="tnum shrink-0 text-xs text-muted">
                    {dateFmt.format(a.date)}
                  </time>
                )}
              </div>
              {a.domains.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1">
                  {a.domains.map((d) => (
                    <DomainChip key={d.id} name={d.name} color={d.color} size="xs" />
                  ))}
                </div>
              )}
            </div>
          </Link>
        </li>
      ))}
    </ol>
  );
}
