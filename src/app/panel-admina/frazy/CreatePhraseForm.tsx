"use client";

import { useActionState } from "react";
import { Plus } from "lucide-react";
import { createPhrase, type PhraseFormState } from "./actions";
import { Card } from "@/components/ui/Card";
import { Field, FormMessage, Input, Select } from "@/components/ui/Input";
import { buttonClasses } from "@/components/ui/Button";

type Option = { id: string; name: string };

const initialState: PhraseFormState = { ok: false };

export function CreatePhraseForm({ domains, clients }: { domains: Option[]; clients: Option[] }) {
  const [state, formAction, pending] = useActionState(createPhrase, initialState);

  return (
    <Card>
      <h2 className="text-[0.9375rem] font-semibold text-foreground">Nowa fraza obserwowana</h2>
      <form action={formAction} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Field label="Fraza" htmlFor="phrase" className="lg:col-span-2">
          <Input id="phrase" name="phrase" required minLength={2} maxLength={120} placeholder="np. Ministerstwo Zdrowia" />
        </Field>
        <Field label="Zasięg" htmlFor="region">
          <Select id="region" name="region" defaultValue="pl" wrapperClassName="w-full">
            <option value="pl">Media polskie</option>
            <option value="eu">Media UE (EN)</option>
            <option value="all">Polskie i UE</option>
          </Select>
        </Field>
        <Field label="Dziedzina" htmlFor="domainId">
          <Select id="domainId" name="domainId" defaultValue="" wrapperClassName="w-full">
            <option value="">— brak —</option>
            {domains.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Klient" htmlFor="clientId">
          <Select id="clientId" name="clientId" defaultValue="" wrapperClassName="w-full">
            <option value="">— wszyscy (agencja) —</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Notatka (opcjonalnie)" htmlFor="note" className="sm:col-span-2 lg:col-span-4">
          <Input id="note" name="note" maxLength={500} />
        </Field>
        <div className="flex items-end">
          <button
            type="submit"
            disabled={pending}
            aria-busy={pending}
            className={buttonClasses({ variant: "primary", className: "w-full" })}
          >
            <Plus size={16} aria-hidden="true" />
            {pending ? "Dodawanie…" : "Dodaj frazę"}
          </button>
        </div>
      </form>
      {state.message && (
        <FormMessage tone={state.ok ? "success" : "danger"} className="mt-3">
          {state.message}
        </FormMessage>
      )}
    </Card>
  );
}
