import type { CSSProperties } from "react";
import clsx from "clsx";
import { CirclePlus, History, Milestone, RefreshCcw, type LucideIcon } from "lucide-react";

/**
 * Rodzaj zdarzenia (`ItemEvent.type`): new / stage / status / source.
 * Starsze wiersze (null) to historia etapów ze źródła — rysujemy je jako „Historia”.
 */
export type EventType = "new" | "stage" | "status" | "source";

export const EVENT_TYPE: Record<EventType, { label: string; long: string; icon: LucideIcon; color: string }> = {
  new: { label: "Nowe", long: "Nowa pozycja w monitoringu", icon: CirclePlus, color: "#15803D" },
  stage: { label: "Etap", long: "Nowy etap procesu", icon: Milestone, color: "#2B5DAA" },
  status: { label: "Status", long: "Zmiana statusu", icon: RefreshCcw, color: "#B45309" },
  source: { label: "Historia", long: "Etap z historii źródła", icon: History, color: "#5B6372" },
};

export function eventType(type: string | null | undefined): EventType {
  return type === "new" || type === "stage" || type === "status" || type === "source" ? type : "source";
}

/** Mały znacznik typu zdarzenia: ikona + krótka etykieta (pełna nazwa w `title` i dla czytników). */
export function EventTypeBadge({
  type,
  className,
  iconOnly = false,
}: {
  type: string | null | undefined;
  className?: string;
  iconOnly?: boolean;
}) {
  const t = EVENT_TYPE[eventType(type)];
  const Icon = t.icon;
  return (
    <span
      title={t.long}
      style={{ "--t": t.color } as CSSProperties}
      className={clsx(
        "ev-badge inline-flex h-5 shrink-0 items-center gap-1 whitespace-nowrap rounded-[5px] border text-[0.6875rem] font-semibold leading-none",
        iconOnly ? "w-5 justify-center" : "pl-1 pr-1.5",
        className,
      )}
    >
      <Icon size={12} strokeWidth={2.1} aria-hidden="true" />
      {iconOnly ? <span className="sr-only">{t.label}</span> : t.label}
    </span>
  );
}
