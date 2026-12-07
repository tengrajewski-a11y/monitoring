"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function RefreshButton() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function handleClick() {
    setLoading(true);
    setMessage(null);
    try {
      const res = await fetch("/api/ingest", { method: "POST" });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        setMessage(body?.error ?? `Nie udało się odświeżyć danych (HTTP ${res.status}).`);
      }
      router.refresh();
    } catch {
      setMessage("Brak połączenia z serwerem.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        onClick={handleClick}
        disabled={loading}
        className="inline-flex items-center gap-2 rounded-md border border-border bg-surface px-3 py-1.5 text-sm font-medium text-foreground transition-colors hover:border-foreground/40 disabled:opacity-50"
      >
        {loading ? "Odświeżanie…" : "Odśwież dane"}
      </button>
      {message && (
        <p role="status" className="max-w-xs text-right text-xs text-red-800">
          {message}
        </p>
      )}
    </div>
  );
}
