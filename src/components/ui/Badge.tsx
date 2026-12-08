import type { CSSProperties, ReactNode } from "react";
import Link from "next/link";
import clsx from "clsx";
import { CHANNELS, channelForSource, type ChannelId } from "@/lib/channels";
import { ChannelIcon } from "./ChannelIcon";

export type Tone = "neutral" | "accent" | "success" | "warning" | "danger";

const TONE: Record<Tone, string> = {
  neutral: "bg-sunken text-secondary border-border",
  accent: "bg-accent-soft text-accent-text border-accent/20",
  success: "bg-success-soft text-success border-success/20",
  warning: "bg-warning-soft text-warning border-warning/25",
  danger: "bg-danger-soft text-danger border-danger/20",
};

const DOT: Record<Tone, string> = {
  neutral: "bg-subtle",
  accent: "bg-accent",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-danger",
};

/** Mały znacznik stanu (pigułka). Zawsze z tekstem — kolor nie jest jedynym nośnikiem. */
export function Badge({
  tone = "neutral",
  dot = false,
  className,
  title,
  children,
}: {
  tone?: Tone;
  dot?: boolean;
  className?: string;
  title?: string;
  children: ReactNode;
}) {
  return (
    <span
      title={title}
      className={clsx(
        "inline-flex h-6 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 text-xs font-medium",
        TONE[tone],
        className,
      )}
    >
      {dot && <span className={clsx("h-1.5 w-1.5 rounded-full", DOT[tone])} aria-hidden="true" />}
      {children}
    </span>
  );
}

/** Chip kanału — ikona w kolorze kanału + etykieta w kolorze tekstu. */
export function ChannelChip({
  channel,
  short = true,
  className,
}: {
  channel: ChannelId | string;
  short?: boolean;
  className?: string;
}) {
  const ch = CHANNELS[channel as ChannelId] ?? channelForSource(channel);
  return (
    <span
      className={clsx(
        "inline-flex h-6 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-border bg-surface pl-0.5 pr-2 text-xs font-medium text-secondary",
        className,
      )}
    >
      <ChannelIcon channel={channel} size="xs" />
      {ch ? (short ? ch.short : ch.label) : channel}
    </span>
  );
}

/** Chip dziedziny — kolor z bazy (dowolny hex) tylko w kropce i delikatnym tle. */
export function DomainChip({
  name,
  color,
  href,
  size = "sm",
  className,
}: {
  name: string;
  color: string;
  href?: string;
  size?: "xs" | "sm";
  className?: string;
}) {
  const style = { "--d": color } as CSSProperties;
  const classes = clsx(
    "dm-chip inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border font-medium text-secondary",
    size === "xs" ? "h-5 px-2 text-[0.6875rem]" : "h-6 px-2.5 text-xs",
    href && "transition-colors hover:text-foreground",
    className,
  );
  const content = (
    <>
      <span className="dm-dot h-1.5 w-1.5 rounded-full" aria-hidden="true" />
      {name}
    </>
  );
  if (href) {
    return (
      <Link href={href} className={classes} style={style}>
        {content}
      </Link>
    );
  }
  return (
    <span className={classes} style={style}>
      {content}
    </span>
  );
}

/** Kropka dziedziny (np. w nagłówkach kart). */
export function DomainDot({ color, className }: { color: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={clsx("dm-dot inline-block h-2 w-2 shrink-0 rounded-full", className)}
      style={{ "--d": color } as CSSProperties}
    />
  );
}

/**
 * Chip filtra (link lub przycisk) — stan aktywny w akcencie, z `aria-current`
 * / `aria-pressed`. Opcjonalny kolor dziedziny (`color`) dla kropki.
 */
export function FilterChip({
  active,
  href,
  onClick,
  color,
  count,
  children,
}: {
  active: boolean;
  href?: string;
  onClick?: () => void;
  color?: string;
  count?: number;
  children: ReactNode;
}) {
  const classes = clsx(
    "inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-[0.8125rem] font-medium transition-colors duration-150",
    active
      ? "border-accent/40 bg-accent-soft text-accent-text"
      : "border-border bg-surface text-secondary hover:border-border-strong hover:text-foreground",
  );
  const inner = (
    <>
      {color && (
        <span
          className="dm-dot h-2 w-2 rounded-full"
          style={{ "--d": color } as CSSProperties}
          aria-hidden="true"
        />
      )}
      {children}
      {typeof count === "number" && (
        <span className={clsx("tnum text-xs", active ? "text-accent-text/80" : "text-muted")}>{count}</span>
      )}
    </>
  );
  if (href) {
    return (
      <Link href={href} className={classes} aria-current={active ? "page" : undefined} scroll={false}>
        {inner}
      </Link>
    );
  }
  return (
    <button type="button" onClick={onClick} className={classes} aria-pressed={active}>
      {inner}
    </button>
  );
}
