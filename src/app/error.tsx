"use client"; // Granice błędów muszą być komponentami klienckimi.

import Link from "next/link";
import { useEffect } from "react";

export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  const digest =
    typeof error === "object" && error !== null && "digest" in error ? String(error.digest) : undefined;

  return (
    <div className="mx-auto flex max-w-lg flex-col items-center gap-4 py-16 text-center">
      <p className="text-xs font-medium uppercase tracking-[0.2em] text-muted">Błąd</p>
      <h1 className="font-brand text-2xl text-foreground">Coś poszło nie tak</h1>
      <p className="text-sm text-muted">
        Nie udało się wyświetlić tej strony. Spróbuj ponownie — jeśli problem się powtarza,
        skontaktuj się z administratorem
        {digest ? (
          <>
            {" "}
            i podaj kod błędu <code className="rounded bg-black/[.04] px-1">{digest}</code>
          </>
        ) : null}
        .
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => retry()}
          className="rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background hover:opacity-90"
        >
          Spróbuj ponownie
        </button>
        <Link
          href="/"
          className="rounded-md border border-border px-4 py-2 text-sm font-medium text-muted hover:text-foreground"
        >
          Strona główna
        </Link>
      </div>
    </div>
  );
}
