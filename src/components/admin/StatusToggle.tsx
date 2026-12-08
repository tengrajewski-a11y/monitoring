import clsx from "clsx";

/** Przycisk-pigułka stanu (Aktywny / Wyłączony) — przełącza stan w formularzu Server Action. */
export function StatusToggle({ active, onLabel, offLabel }: { active: boolean; onLabel: string; offLabel: string }) {
  return (
    <button
      type="submit"
      title={active ? "Kliknij, aby wyłączyć" : "Kliknij, aby włączyć"}
      className={clsx(
        "inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 text-xs font-medium transition-colors",
        active
          ? "border-success/25 bg-success-soft text-success hover:border-success/50"
          : "border-border bg-sunken text-muted hover:border-border-strong",
      )}
    >
      <span className={clsx("h-1.5 w-1.5 rounded-full", active ? "bg-success" : "bg-subtle")} aria-hidden="true" />
      {active ? onLabel : offLabel}
      <span className="sr-only">{active ? " — wyłącz" : " — włącz"}</span>
    </button>
  );
}
