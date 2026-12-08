/**
 * Znaczniki domenowe (status, źródło, rodzaj, dziedzina, dane przykładowe).
 * Zbudowane na prymitywach `src/components/ui` — nazwy eksportów zachowane
 * dla zgodności z istniejącymi i nowymi stronami.
 */
import type { ItemStatus, SourceType, ItemKind } from "../generated/prisma/client";
import { STATUS_LABEL, KIND_LABEL } from "../lib/labels";
import { Badge, ChannelChip, DomainChip, type Tone } from "./ui/Badge";

const STATUS_TONE: Record<ItemStatus, Tone> = {
  NOWY: "accent",
  W_TOKU: "warning",
  PRZYJETY: "success",
  ODRZUCONY: "danger",
  OPUBLIKOWANY: "success",
  WYCOFANY: "neutral",
  NIEZNANY: "neutral",
};

export function StatusBadge({ status }: { status: ItemStatus }) {
  return (
    <Badge tone={STATUS_TONE[status] ?? "neutral"} dot>
      {STATUS_LABEL[status] ?? status}
    </Badge>
  );
}

export function SourceBadge({ source }: { source: SourceType | string }) {
  return <ChannelChip channel={source} />;
}

export function KindLabel({ kind }: { kind: ItemKind }) {
  return <span className="text-xs font-medium text-muted">{KIND_LABEL[kind] ?? kind}</span>;
}

export function DomainTag({ name, color, href }: { name: string; color: string; href?: string }) {
  return <DomainChip name={name} color={color} href={href} />;
}

export function FallbackNotice() {
  return (
    <Badge
      tone="neutral"
      className="border-dashed"
      title="Brak połączenia z API źródłowym w tym środowisku — pokazano dane przykładowe."
    >
      dane przykładowe
    </Badge>
  );
}
