import Link from "next/link";
import type { CSSProperties } from "react";
import clsx from "clsx";
import {
  CHANNELS,
  CHANNEL_GROUP_COLOR,
  CHANNEL_GROUP_LABEL,
  channelHref,
  type ChannelGroup,
} from "@/lib/channels";
import type { ChannelStat } from "@/lib/overview";
import { pluralizePL } from "@/lib/labels";
import { ChannelIcon } from "@/components/ui/ChannelIcon";

const nf = new Intl.NumberFormat("pl-PL");

/**
 * Zasięg źródeł — mapa kanałów pogrupowana jak w redakcyjnym spisie źródeł:
 * Legislacja / Parlament / Media / Social media. Każdy kanał: ikona, nazwa,
 * liczba pozycji i cienki słupek (skala pierwiastkowa — Sejm ma tysiące
 * pozycji, Telegram kilka, a oba mają być widoczne). Kanały bez danych są
 * wyciszone („w przygotowaniu”). Bez animacji, bez „magii” — skala w danych.
 */
export function Coverage({
  channels,
  filtered,
  className,
}: {
  channels: ChannelStat[];
  filtered?: boolean;
  className?: string;
}) {
  const max = Math.max(...channels.map((c) => c.count), 1);
  const groups = (Object.keys(CHANNEL_GROUP_LABEL) as ChannelGroup[]).map((g) => {
    const items = channels.filter((c) => CHANNELS[c.id].group === g);
    return { g, items, total: items.reduce((s, c) => s + c.count, 0), active: items.filter((c) => c.count > 0).length };
  });
  const total = channels.reduce((s, c) => s + c.count, 0);
  const active = channels.filter((c) => c.count > 0).length;

  return (
    <section
      aria-labelledby="zasieg-title"
      className={clsx("overflow-hidden rounded-xl border border-border bg-surface shadow-xs", className)}
    >
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2 border-b border-border px-4 py-4 sm:px-6">
        <div className="min-w-0">
          <h2 id="zasieg-title" className="text-xs font-semibold uppercase tracking-[0.08em] text-muted">
            Zasięg źródeł{filtered ? " · wybrane branże" : ""}
          </h2>
          <p className="mt-1.5 flex flex-wrap items-baseline gap-x-2 text-foreground">
            <span className="tnum text-[1.75rem] font-semibold leading-none tracking-[-0.02em]">{nf.format(total)}</span>
            <span className="text-sm text-secondary">
              {pluralizePL(total, "pozycja", "pozycje", "pozycji")} ·{" "}
              <strong className="font-semibold text-foreground">{active}</strong> z {channels.length} kanałów aktywnych
            </span>
          </p>
        </div>
        <p className="text-xs text-muted">Sejm i rząd · Unia Europejska · parlament · media · social media</p>
      </div>

      <div className="grid grid-cols-1 divide-y divide-border sm:grid-cols-2 sm:divide-y-0 xl:grid-cols-4">
        {groups.map(({ g, items, total: gTotal, active: gActive }, gi) => (
          <div
            key={g}
            className={clsx(
              "min-w-0",
              gi % 2 === 1 && "sm:border-l sm:border-border",
              gi >= 2 && "sm:border-t sm:border-border xl:border-t-0",
              gi >= 1 && "xl:border-l xl:border-border",
            )}
          >
            <div
              className="fc-head flex items-baseline justify-between gap-2 border-b border-transparent px-4 pb-1.5 pt-3 sm:px-5"
              style={{ "--c": CHANNEL_GROUP_COLOR[g] } as CSSProperties}
            >
              <h3 className="fc-head-ink text-[0.6875rem] font-semibold uppercase tracking-[0.08em] text-secondary">
                {CHANNEL_GROUP_LABEL[g]}
              </h3>
              <span className="tnum text-xs text-muted">
                {gActive}/{items.length} · {nf.format(gTotal)}
              </span>
            </div>
            <ul className="px-2 pb-3 pt-1 sm:px-3">
              {items.map((c) => {
                const ch = CHANNELS[c.id];
                const on = c.count > 0;
                const pct = on ? Math.max(4, Math.round(Math.sqrt(c.count / max) * 100)) : 0;
                const body = (
                  <>
                    <ChannelIcon channel={c.id} size="sm" className={on ? undefined : "opacity-45 grayscale"} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className={clsx("truncate text-[0.8125rem] font-medium", on ? "text-foreground" : "text-muted")}>
                          {ch.label}
                        </span>
                        <span className={clsx("tnum shrink-0 text-[0.8125rem]", on ? "font-semibold text-foreground" : "text-xs text-muted")}>
                          {on ? nf.format(c.count) : "wkrótce"}
                        </span>
                      </span>
                      <span className="mt-1 block h-[3px] w-full overflow-hidden rounded-full bg-sunken" aria-hidden="true">
                        {on && (
                          <span
                            className="cov-bar block h-full rounded-full"
                            style={{ width: `${pct}%`, "--c": ch.color } as CSSProperties}
                          />
                        )}
                      </span>
                    </span>
                  </>
                );
                const title = on
                  ? `${ch.label}: ${nf.format(c.count)}${c.live === false ? " (ostatni import nieudany)" : ""} — ${ch.description}`
                  : `${ch.label}: w przygotowaniu — ${ch.description}`;
                return (
                  <li key={c.id}>
                    {on ? (
                      <Link
                        href={channelHref(c.id)}
                        title={title}
                        className="flex items-center gap-2.5 rounded-md px-2 py-1.5 transition-colors hover:bg-sunken/80 focus-visible:outline-offset-[-2px]"
                      >
                        {body}
                      </Link>
                    ) : (
                      <div title={title} className="flex items-center gap-2.5 px-2 py-1.5">
                        {body}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
