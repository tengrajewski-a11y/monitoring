import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto flex max-w-lg flex-col items-center gap-4 py-16 text-center">
      <p className="text-xs font-medium uppercase tracking-[0.2em] text-muted">404</p>
      <h1 className="font-brand text-2xl text-foreground">Nie znaleziono strony</h1>
      <p className="text-sm text-muted">
        Strona lub pozycja nie istnieje albo nie masz do niej dostępu.
      </p>
      <Link
        href="/"
        className="rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background hover:opacity-90"
      >
        Wróć na pulpit
      </Link>
    </div>
  );
}
