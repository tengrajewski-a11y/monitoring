"use client";

import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Download, LoaderCircle, UserRound } from "lucide-react";
import { EmptyState, FormMessage, buttonClasses } from "@/components/ui";
import { importPeopleNow, type PeopleImportState } from "@/app/ludzie/actions";

const REFRESH_MS = 4000;

/** Odświeża dane strony co kilka sekund, dopóki import trwa. */
export function useAutoRefresh(active: boolean) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => router.refresh(), REFRESH_MS);
    return () => clearInterval(id);
  }, [active, router]);
}

/**
 * Pusty katalog posłów: wyjaśnienie, stan importu i (dla zespołu) przycisk
 * „Pobierz dane posłów”, który uruchamia tylko szybki import ludzi.
 */
export function PeopleImportPanel({
  canImport,
  running,
  lastError,
}: {
  canImport: boolean;
  /** Import trwa (blokada w bazie) — z serwera, odświeżane automatycznie. */
  running: boolean;
  lastError: string | null;
}) {
  const [state, action, pending] = useActionState<PeopleImportState, FormData>(importPeopleNow, {});
  const inProgress = running || pending || state.status === "running" || state.status === "busy";
  useAutoRefresh(running || state.status === "running" || state.status === "busy");

  return (
    <EmptyState
      icon={inProgress ? <LoaderCircle size={18} aria-hidden="true" className="animate-spin" /> : <UserRound size={18} aria-hidden="true" />}
      title={inProgress ? "Trwa pobieranie danych posłów…" : "Brak danych posłów"}
      description={
        inProgress
          ? "Pobieramy z API Sejmu listę posłów 10. kadencji (także wygasłe mandaty), kluby i składy komisji. Zwykle trwa to kilka sekund; gdy API jest przeciążone — do 2 minut. Lista pojawi się tu automatycznie."
          : `Katalog posłów, klubów i komisji nie został jeszcze pobrany z API Sejmu.${
              canImport ? " Pobierz go teraz — to kilka zapytań, niezależnie od stenogramów." : " Poproś zespół agencji o pobranie danych."
            }`
      }
      action={
        <div role="status" aria-live="polite" className="flex flex-col items-center gap-3">
          {canImport && (
            <form action={action}>
              <button type="submit" disabled={inProgress} aria-busy={inProgress} className={buttonClasses({ variant: "primary" })}>
                <Download size={15} aria-hidden="true" />
                {inProgress ? "Pobieranie…" : "Pobierz dane posłów"}
              </button>
            </form>
          )}
          {state.message && !inProgress && (
            <FormMessage tone={state.status === "error" ? "danger" : "success"}>{state.message}</FormMessage>
          )}
          {!state.message && lastError && !inProgress && <FormMessage>Ostatnia próba: {lastError}</FormMessage>}
        </div>
      }
    />
  );
}

/** Pasek nad wypełnionym katalogiem, gdy aktualizacja danych posłów trwa w tle. */
export function PeopleImportRunning() {
  useAutoRefresh(true);
  return (
    <FormMessage tone="info">
      <span className="inline-flex items-center gap-2">
        <LoaderCircle size={14} aria-hidden="true" className="animate-spin" />
        Trwa aktualizacja danych posłów z API Sejmu — lista odświeży się automatycznie.
      </span>
    </FormMessage>
  );
}
