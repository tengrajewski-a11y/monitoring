"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import clsx from "clsx";
import { RefreshCw } from "lucide-react";
import { buttonClasses } from "./ui/Button";
import { useToast } from "./ui/Toast";

export function RefreshButton() {
  const router = useRouter();
  const toast = useToast();
  const [loading, setLoading] = useState(false);

  async function handleClick() {
    setLoading(true);
    try {
      const res = await fetch("/api/ingest", { method: "POST" });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        toast.show(body?.error ?? `Nie udało się odświeżyć danych (HTTP ${res.status}).`, "danger");
      } else {
        toast.show("Dane zostały odświeżone.", "success");
      }
      router.refresh();
    } catch {
      toast.show("Brak połączenia z serwerem.", "danger");
    } finally {
      setLoading(false);
    }
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={loading}
      aria-busy={loading}
      className={buttonClasses({ variant: "ghost" })}
    >
      <RefreshCw size={16} aria-hidden="true" className={clsx(loading && "animate-spin")} />
      {loading ? "Odświeżanie…" : "Odśwież dane"}
    </button>
  );
}
