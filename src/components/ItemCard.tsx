import Link from "next/link";
import { StatusBadge, FallbackNotice } from "./badges";
import { ChannelIcon } from "./ui/ChannelIcon";
import { DomainChip } from "./ui/Badge";
import { cardClasses } from "./ui/Card";
import { CHANNELS, channelForSource } from "@/lib/channels";
import { KIND_LABEL } from "@/lib/labels";
import type { MonitoringItem, Domain } from "../generated/prisma/client";

type ItemWithDomains = MonitoringItem & { domains: { domain: Domain }[] };

const dateFmt = new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "short", year: "numeric" });

function channelLabel(source: string) {
  return (CHANNELS[source as keyof typeof CHANNELS] ?? channelForSource(source))?.short ?? source;
}

/** Pozycja monitoringu jako karta (siatki, pulpit). */
export function ItemCard({ item }: { item: ItemWithDomains }) {
  return (
    <Link href={`/monitoring/${item.id}`} className={`${cardClasses("md", true)} group flex flex-col`}>
      <div className="flex flex-wrap items-center gap-2">
        <ChannelIcon channel={item.source} size="sm" />
        <span className="text-xs font-medium text-secondary">{channelLabel(item.source)}</span>
        <StatusBadge status={item.status} />
        {item.isFallback && <FallbackNotice />}
        {item.documentDate && (
          <time className="tnum ml-auto text-xs text-muted" dateTime={new Date(item.documentDate).toISOString()}>
            {dateFmt.format(new Date(item.documentDate))}
          </time>
        )}
      </div>
      <h3 className="mt-3 text-[0.9375rem] font-medium leading-snug text-foreground group-hover:underline group-hover:decoration-border-strong group-hover:underline-offset-2">
        {item.title}
      </h3>
      {item.stage && <p className="mt-1.5 line-clamp-2 text-[0.8125rem] text-muted">{item.stage}</p>}
      {item.domains.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {item.domains.map(({ domain }) => (
            <DomainChip key={domain.id} name={domain.name} color={domain.color} size="xs" />
          ))}
        </div>
      )}
    </Link>
  );
}

/** Pozycja monitoringu jako wiersz listy (strona Monitoring). Użyj wewnątrz `<List>`. */
export function ItemRow({ item }: { item: ItemWithDomains }) {
  return (
    <li>
      <Link
        href={`/monitoring/${item.id}`}
        className="group flex gap-3 px-4 py-4 transition-colors duration-150 hover:bg-sunken/70 focus-visible:outline-offset-[-2px] sm:gap-4 sm:px-5"
      >
        <ChannelIcon channel={item.source} size="md" className="mt-0.5" label={channelLabel(item.source)} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
            <span className="font-medium text-secondary">{channelLabel(item.source)}</span>
            <span aria-hidden="true">·</span>
            <span>{KIND_LABEL[item.kind] ?? item.kind}</span>
            {item.institution && (
              <>
                <span aria-hidden="true" className="max-sm:hidden">
                  ·
                </span>
                <span className="truncate max-sm:hidden">{item.institution}</span>
              </>
            )}
            {item.documentDate && (
              <time
                className="tnum ml-auto whitespace-nowrap"
                dateTime={new Date(item.documentDate).toISOString()}
              >
                {dateFmt.format(new Date(item.documentDate))}
              </time>
            )}
          </div>
          <h3 className="mt-1 text-[0.9375rem] font-medium leading-snug text-foreground group-hover:underline group-hover:decoration-border-strong group-hover:underline-offset-2">
            {item.title}
          </h3>
          {item.stage && <p className="mt-1 line-clamp-1 text-[0.8125rem] text-muted">{item.stage}</p>}
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <StatusBadge status={item.status} />
            {item.domains.map(({ domain }) => (
              <DomainChip key={domain.id} name={domain.name} color={domain.color} />
            ))}
            {item.isFallback && <FallbackNotice />}
          </div>
        </div>
      </Link>
    </li>
  );
}
