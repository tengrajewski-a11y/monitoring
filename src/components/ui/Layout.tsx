import type { ReactNode } from "react";
import Link from "next/link";
import clsx from "clsx";
import { ArrowLeft, ArrowRight } from "lucide-react";

/** Nagłówek strony: etykieta (eyebrow), tytuł w kroju marki, opis, akcje. */
export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  back,
  className,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  back?: { href: string; label: string };
  className?: string;
}) {
  return (
    <header className={clsx("flex flex-col gap-3", className)}>
      {back && (
        <Link
          href={back.href}
          className="inline-flex w-fit items-center gap-1.5 rounded-md text-[0.8125rem] font-medium text-muted transition-colors hover:text-foreground"
        >
          <ArrowLeft size={15} aria-hidden="true" />
          {back.label}
        </Link>
      )}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          {eyebrow && (
            <p className="text-xs font-semibold uppercase tracking-[0.08em] text-muted">{eyebrow}</p>
          )}
          <h1 className="font-brand mt-1.5 text-[1.75rem] font-medium leading-[1.15] tracking-[-0.01em] text-foreground text-balance sm:text-[2.125rem]">
            {title}
          </h1>
          {description && (
            <p className="mt-2 max-w-2xl text-[0.9375rem] leading-relaxed text-muted text-pretty">{description}</p>
          )}
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </header>
  );
}

/** Sekcja strony z tytułem i opcjonalnym linkiem/akcją po prawej. */
export function Section({
  title,
  description,
  action,
  id,
  className,
  children,
}: {
  title?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  id?: string;
  className?: string;
  children: ReactNode;
}) {
  const headingId = id ? `${id}-title` : undefined;
  return (
    <section className={clsx("flex flex-col gap-3", className)} aria-labelledby={headingId}>
      {(title || action) && (
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            {title && (
              <h2 id={headingId} className="text-[0.9375rem] font-semibold text-foreground">
                {title}
              </h2>
            )}
            {description && <p className="mt-0.5 text-[0.8125rem] text-muted">{description}</p>}
          </div>
          {action && <div className="max-w-full shrink-0">{action}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

/** Link „Zobacz wszystkie →” w nagłówkach sekcji. */
export function SectionLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="group inline-flex items-center gap-1 rounded-md text-[0.8125rem] font-medium text-accent-text"
    >
      {children}
      <ArrowRight size={14} aria-hidden="true" className="transition-transform group-hover:translate-x-0.5" />
    </Link>
  );
}

/** Lista definicji (metadane pozycji). */
export function MetaList({ items, className }: { items: { label: string; value: ReactNode }[]; className?: string }) {
  return (
    <dl className={clsx("grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2", className)}>
      {items.map((it) => (
        <div key={it.label} className="min-w-0">
          <dt className="text-xs font-medium text-muted">{it.label}</dt>
          <dd className="mt-1 text-sm text-foreground break-words">{it.value}</dd>
        </div>
      ))}
    </dl>
  );
}
