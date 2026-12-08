"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Compass, Hammer } from "lucide-react";
import { NAV_GROUPS, isPendingRoute } from "@/lib/nav";
import { buttonClasses } from "@/components/ui/Button";

/** Treść 404 — dla modułów z nawigacji, które jeszcze powstają, pokazuje „w przygotowaniu”. */
export function NotFoundBody() {
  const pathname = usePathname() ?? "";
  const pending = isPendingRoute(pathname);
  const item = NAV_GROUPS.flatMap((g) => g.items).find(
    (it) => pathname === it.href || pathname.startsWith(`${it.href}/`),
  );
  const Icon = pending ? Hammer : Compass;

  return (
    <div className="mx-auto flex max-w-lg flex-col items-center gap-4 py-16 text-center sm:py-24">
      <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-accent-soft text-accent-text">
        <Icon size={24} aria-hidden="true" />
      </span>
      <p className="text-xs font-semibold uppercase tracking-[0.08em] text-muted">
        {pending ? "W przygotowaniu" : "404"}
      </p>
      <h1 className="font-brand text-[1.875rem] font-medium leading-tight text-foreground">
        {pending ? `Moduł „${item?.label ?? pathname}” wkrótce` : "Nie znaleziono strony"}
      </h1>
      <p className="text-[0.9375rem] leading-relaxed text-muted">
        {pending
          ? "Ten kanał jest właśnie podłączany do Omnitoringu. Gdy będzie gotowy, pojawi się tutaj i na pulpicie."
          : "Strona lub pozycja nie istnieje albo nie masz do niej dostępu."}
      </p>
      <div className="mt-2 flex flex-wrap justify-center gap-2">
        <Link href="/" className={buttonClasses({ variant: "primary" })}>
          Wróć do przeglądu
        </Link>
        <Link href="/monitoring" className={buttonClasses({ variant: "secondary" })}>
          Monitoring
        </Link>
      </div>
    </div>
  );
}
