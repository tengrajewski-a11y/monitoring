"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import { Search, X } from "lucide-react";
import { Select, controlClasses } from "./ui/Input";
import { buttonClasses } from "./ui/Button";

const SOURCES = [
  { value: "", label: "Wszystkie źródła" },
  { value: "SEJM", label: "Sejm RP" },
  { value: "RCL", label: "RCL" },
  { value: "EUR_LEX", label: "EUR-Lex" },
];

const STATUSES = [
  { value: "", label: "Wszystkie statusy" },
  { value: "NOWY", label: "Nowy" },
  { value: "W_TOKU", label: "W toku" },
  { value: "PRZYJETY", label: "Przyjęty" },
  { value: "OPUBLIKOWANY", label: "Opublikowany" },
  { value: "ODRZUCONY", label: "Odrzucony" },
  { value: "WYCOFANY", label: "Wycofany" },
];

/**
 * Fraza, źródło i status monitoringu. Dziedziny filtruje globalny filtr branż
 * (chipy nad paskiem) albo parametr `?dziedzina=` z linku.
 */
export function FilterBar() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [q, setQ] = useState(searchParams.get("q") ?? "");
  const [pending, startTransition] = useTransition();

  function updateParam(key: string, value: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (value) params.set(key, value);
    else params.delete(key);
    startTransition(() => {
      router.push(`/monitoring?${params.toString()}`, { scroll: false });
    });
  }

  const hasFilters = ["q", "dziedzina", "zrodlo", "status"].some((k) => searchParams.get(k));

  return (
    <div className="flex flex-col gap-3" aria-busy={pending}>
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          updateParam("q", q.trim());
        }}
        className="flex gap-2"
      >
        <label className="relative flex-1">
          <span className="sr-only">Szukaj po tytule, opisie, instytucji lub etapie</span>
          <Search
            size={17}
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
          />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Szukaj po tytule, opisie, instytucji…"
            className={`${controlClasses} h-11 pl-10 pr-3`}
          />
        </label>
        <button type="submit" className={buttonClasses({ variant: "primary", size: "lg" })}>
          Szukaj
        </button>
      </form>

      <div className="flex flex-wrap items-center gap-2">
        <Select
          size="sm"
          aria-label="Źródło"
          defaultValue={searchParams.get("zrodlo") ?? ""}
          onChange={(e) => updateParam("zrodlo", e.target.value)}
          wrapperClassName="min-w-0 flex-1 sm:flex-none"
          className="sm:w-48"
        >
          {SOURCES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </Select>
        <Select
          size="sm"
          aria-label="Status"
          defaultValue={searchParams.get("status") ?? ""}
          onChange={(e) => updateParam("status", e.target.value)}
          wrapperClassName="min-w-0 flex-1 sm:flex-none"
          className="sm:w-48"
        >
          {STATUSES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </Select>
        {hasFilters && (
          <Link href="/monitoring" scroll={false} className={buttonClasses({ variant: "ghost", size: "sm" })}>
            <X size={14} aria-hidden="true" />
            Wyczyść filtry
          </Link>
        )}
      </div>
    </div>
  );
}
