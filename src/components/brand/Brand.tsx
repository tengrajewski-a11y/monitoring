import Image from "next/image";
import Link from "next/link";
import clsx from "clsx";

/** Ścieżka pięciu segmentów pierścienia (kanały) — źródło: scripts/brand/gen-brand.mjs. */
export const SYMBOL_RING =
  "M42.97 11.79A23 23 0 0 1 54.61 27.81M54.61 36.19A23 23 0 0 1 42.97 52.21M35.00 54.80A23 23 0 0 1 16.17 48.68M11.24 41.90A23 23 0 0 1 11.24 22.10M16.17 15.32A23 23 0 0 1 35.00 9.20";

/** Symbol Omnitoring: pięć kanałów wokół jednego rdzenia. Kolory z tokenów (oba motywy). */
export function BrandMark({ size = 28, className, title }: { size?: number; className?: string; title?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      className={clsx("shrink-0", className)}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    >
      <path d={SYMBOL_RING} fill="none" stroke="var(--foreground)" strokeWidth="6.5" strokeLinecap="round" />
      <circle cx="32" cy="32" r="8" fill="var(--accent)" />
    </svg>
  );
}

/** Wordmark: symbol + „Omnitoring” (Newsreader). Opcjonalnie z taglinem. */
export function Wordmark({
  size = "md",
  tagline = false,
  href,
  className,
}: {
  size?: "sm" | "md" | "lg" | "xl";
  tagline?: boolean;
  href?: string;
  className?: string;
}) {
  const s = {
    sm: { mark: 22, text: "text-[1.1875rem]", gap: "gap-2" },
    md: { mark: 26, text: "text-[1.375rem]", gap: "gap-2.5" },
    lg: { mark: 34, text: "text-[1.875rem]", gap: "gap-3" },
    xl: { mark: 44, text: "text-[2.5rem]", gap: "gap-3.5" },
  }[size];
  const content = (
    <span className={clsx("inline-flex flex-col", className)}>
      <span className={clsx("inline-flex items-center", s.gap)}>
        <BrandMark size={s.mark} />
        <span className={clsx("font-brand font-medium leading-none tracking-[-0.01em] text-foreground", s.text)}>
          Omnitoring
        </span>
      </span>
      {tagline && <Tagline className={clsx("mt-2", size === "xl" || size === "lg" ? "text-sm" : "text-xs")} />}
    </span>
  );
  if (!href) return content;
  return (
    <Link href={href} aria-label="Omnitoring — przegląd" className="inline-flex rounded-md">
      {content}
    </Link>
  );
}

/** Tagline marki — zawsze po angielsku, w tej pisowni. */
export function Tagline({ className, emphasize = true }: { className?: string; emphasize?: boolean }) {
  return (
    <span lang="en" className={clsx("font-medium tracking-[0.01em] text-muted", className)}>
      All Channels. <span className={emphasize ? "text-accent-text" : undefined}>One Intelligence.</span>
    </span>
  );
}

/** Rekomendacja „by Trinity Trust Corporate Counsel” (logo jako endorsement). */
export function TrinityEndorsement({
  size = "sm",
  className,
  label = "by",
}: {
  size?: "sm" | "md";
  className?: string;
  label?: string;
}) {
  const h = size === "md" ? 30 : 22;
  return (
    <span className={clsx("inline-flex items-center gap-2.5 text-xs text-muted", className)}>
      {label && <span>{label}</span>}
      <Image
        src="/brand/trinity-trust-logo.webp"
        alt="Trinity Trust Corporate Counsel"
        width={Math.round(h * 5.6)}
        height={h}
        className="tt-logo h-auto"
        style={{ height: h, width: "auto" }}
        unoptimized
      />
    </span>
  );
}
