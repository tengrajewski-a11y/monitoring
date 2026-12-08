"use client"; // Granice błędów muszą być komponentami klienckimi.

import Link from "next/link";
import { useEffect } from "react";
import { TriangleAlert } from "lucide-react";
import { buttonClasses } from "@/components/ui/Button";

export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  const digest =
    typeof error === "object" && error !== null && "digest" in error ? String(error.digest) : undefined;

  return (
    <div className="mx-auto flex max-w-lg flex-col items-center gap-4 py-16 text-center sm:py-24">
      <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-danger-soft text-danger">
        <TriangleAlert size={24} aria-hidden="true" />
      </span>
      <p className="text-xs font-semibold uppercase tracking-[0.08em] text-muted">Błąd</p>
      <h1 className="font-brand text-[1.875rem] font-medium leading-tight text-foreground">Coś poszło nie tak</h1>
      <p className="text-[0.9375rem] leading-relaxed text-muted">
        Nie udało się wyświetlić tej strony. Spróbuj ponownie — jeśli problem się powtarza, skontaktuj się z
        administratorem
        {digest ? (
          <>
            {" "}
            i podaj kod błędu <code className="rounded bg-sunken px-1 font-mono text-sm">{digest}</code>
          </>
        ) : null}
        .
      </p>
      <div className="mt-2 flex flex-wrap justify-center gap-2">
        <button type="button" onClick={() => retry()} className={buttonClasses({ variant: "primary" })}>
          Spróbuj ponownie
        </button>
        <Link href="/" className={buttonClasses({ variant: "secondary" })}>
          Przegląd
        </Link>
      </div>
    </div>
  );
}
