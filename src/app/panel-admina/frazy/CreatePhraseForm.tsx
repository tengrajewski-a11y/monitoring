"use client";

import { useActionState } from "react";
import { createPhrase, type PhraseFormState } from "./actions";

type Option = { id: string; name: string };

const initialState: PhraseFormState = { ok: false };
const field = "mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm outline-none focus:border-foreground";
const label = "text-xs font-medium uppercase tracking-wide text-muted";

export function CreatePhraseForm({ domains, clients }: { domains: Option[]; clients: Option[] }) {
  const [state, formAction, pending] = useActionState(createPhrase, initialState);

  return (
    <div className="rounded-lg border border-border bg-surface p-5">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">Nowa fraza obserwowana</h2>
      <form action={formAction} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div className="lg:col-span-2">
          <label className={label} htmlFor="phrase">Fraza</label>
          <input id="phrase" name="phrase" required minLength={2} maxLength={120} placeholder="np. Ministerstwo Zdrowia" className={field} />
        </div>
        <div>
          <label className={label} htmlFor="region">Zasięg</label>
          <select id="region" name="region" defaultValue="pl" className={field}>
            <option value="pl">Media polskie</option>
            <option value="eu">Media UE (EN)</option>
            <option value="all">Polskie i UE</option>
          </select>
        </div>
        <div>
          <label className={label} htmlFor="domainId">Dziedzina</label>
          <select id="domainId" name="domainId" defaultValue="" className={field}>
            <option value="">— brak —</option>
            {domains.map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label className={label} htmlFor="clientId">Klient</label>
          <select id="clientId" name="clientId" defaultValue="" className={field}>
            <option value="">— wszyscy (agencja) —</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-2 lg:col-span-4">
          <label className={label} htmlFor="note">Notatka (opcjonalnie)</label>
          <input id="note" name="note" maxLength={500} className={field} />
        </div>
        <div className="flex items-end">
          <button
            type="submit"
            disabled={pending}
            className="w-full rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {pending ? "Dodawanie…" : "Dodaj frazę"}
          </button>
        </div>
      </form>
      {state.message && (
        <p
          role="status"
          className={`mt-3 rounded-md border px-3 py-2 text-sm ${
            state.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-red-200 bg-red-50 text-red-800"
          }`}
        >
          {state.message}
        </p>
      )}
    </div>
  );
}
