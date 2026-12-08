import { createElement, type CSSProperties } from "react";
import clsx from "clsx";
import {
  HeartPulse,
  Leaf,
  Microchip,
  MonitorSmartphone,
  Shapes,
  ShoppingBag,
  Zap,
  type LucideIcon,
} from "lucide-react";

/*
 * Ikony dziedzin — klucz `Domain.icon` z bazy (src/lib/domains.ts) → glif lucide.
 * „sparkles” (Technologie i AI) rysujemy jako układ scalony: dziedzina obejmuje
 * centra danych, półprzewodniki i AI — bez „magicznych” iskier, które w UI
 * zarezerwowane są dla funkcji AI.
 */
const BY_ICON: Record<string, LucideIcon> = {
  bolt: Zap,
  cross: HeartPulse,
  cpu: MonitorSmartphone,
  sparkles: Microchip,
  "shopping-bag": ShoppingBag,
  leaf: Leaf,
};

/** Zapasowe dopasowanie po slugu (gdy ikona w bazie jest pusta lub nieznana). */
const BY_SLUG: Record<string, LucideIcon> = {
  "energetyka-i-klimat": Zap,
  "zdrowie-i-farmacja": HeartPulse,
  "cyfryzacja-i-telekomunikacja": MonitorSmartphone,
  technologie: Microchip,
  "handel-i-e-commerce": ShoppingBag,
  tyton: Leaf,
};

export function domainIconFor(icon?: string | null, slug?: string | null): LucideIcon {
  return (icon && BY_ICON[icon]) || (slug && BY_SLUG[slug]) || Shapes;
}

const TILE = { xs: "h-5 w-5 rounded-[5px]", sm: "h-6 w-6 rounded-[6px]", md: "h-8 w-8 rounded-[8px]", lg: "h-10 w-10 rounded-[10px]" };
const GLYPH = { xs: 12, sm: 14, md: 16, lg: 20 };

/** Ikona dziedziny: kafelek w kolorze dziedziny (`tile`) albo sam glif (`glyph`). */
export function DomainIcon({
  icon,
  slug,
  color,
  variant = "tile",
  size = "sm",
  className,
}: {
  icon?: string | null;
  slug?: string | null;
  color: string;
  variant?: "tile" | "glyph";
  size?: "xs" | "sm" | "md" | "lg";
  className?: string;
}) {
  // createElement — komponent ikony wybierany z mapy (stałej), nie tworzony w renderze.
  const glyph = createElement(domainIconFor(icon, slug), { size: GLYPH[size], strokeWidth: 1.85 });
  return (
    <span
      aria-hidden="true"
      style={{ "--d": color } as CSSProperties}
      className={clsx(
        "inline-flex shrink-0 items-center justify-center",
        variant === "tile" ? ["dm-tile", TILE[size]] : "dm-ink",
        className,
      )}
    >
      {glyph}
    </span>
  );
}
