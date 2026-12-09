"use client";

import { useActionState } from "react";
import { LoaderCircle, RotateCw } from "lucide-react";
import { FormMessage, buttonClasses } from "@/components/ui";
import { runImport, type RunImportState } from "@/app/panel-admina/stan-danych/actions";
import { useAutoRefresh } from "./PeopleImportPanel";

/** Przycisk ponowienia jednego importu (strona Stan danych). */
export function RunImportButton({
  job,
  label,
  running = false,
  variant = "secondary",
}: {
  job: string;
  label: string;
  /** Import tego rodzaju właśnie trwa (blokada w bazie). */
  running?: boolean;
  variant?: "primary" | "secondary" | "ghost";
}) {
  const [state, action, pending] = useActionState<RunImportState, FormData>(runImport, {});
  const busy = running || pending;
  useAutoRefresh(running || state.status === "running");

  return (
    <form action={action} className="flex flex-col items-start gap-2">
      <input type="hidden" name="job" value={job} />
      <button type="submit" disabled={busy} aria-busy={busy} className={buttonClasses({ variant, size: "sm" })}>
        {busy ? <LoaderCircle size={14} aria-hidden="true" className="animate-spin" /> : <RotateCw size={14} aria-hidden="true" />}
        {busy ? "Trwa…" : label}
      </button>
      {state.message && !pending && (
        <FormMessage tone={state.status === "error" ? "danger" : state.status === "done" ? "success" : "info"} className="text-xs">
          {state.message}
        </FormMessage>
      )}
    </form>
  );
}

/** Odświeża stronę, dopóki któryś import trwa. */
export function AutoRefreshWhile({ active }: { active: boolean }) {
  useAutoRefresh(active);
  return null;
}
