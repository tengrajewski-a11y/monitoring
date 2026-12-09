"use client";

import { useActionState, useId } from "react";
import { Plus } from "lucide-react";
import { createSocialWatch, updateSocialWatch, type SocialWatchFormState } from "./socialActions";
import { Field, FormMessage, Input, Select, Checkbox } from "@/components/ui/Input";
import { buttonClasses } from "@/components/ui/Button";
import {
  PAID_SOCIAL_PLATFORMS,
  SOCIAL_PLATFORMS,
  SOCIAL_PLATFORM_LABEL,
  SOCIAL_WATCH_TYPES,
  SOCIAL_WATCH_TYPE_LABEL,
} from "@/lib/connectors/media/social";

type Option = { id: string; name: string };

export type SocialWatchValues = {
  id: string;
  type: string;
  value: string;
  handles: string;
  platforms: string[];
  maxResults: number;
  domainId: string | null;
  clientId: string | null;
  note: string | null;
};

const initialState: SocialWatchFormState = { ok: false };

/** Formularz pozycji nasłuchu social — nowej (bez `values`) lub edytowanej. */
export function SocialWatchForm({
  domains,
  clients,
  values,
}: {
  domains: Option[];
  clients: Option[];
  values?: SocialWatchValues;
}) {
  const [state, formAction, pending] = useActionState(values ? updateSocialWatch : createSocialWatch, initialState);
  const uid = useId();
  const f = (name: string) => `${uid}-${name}`;
  const platforms = values?.platforms ?? ["x", "linkedin"];

  return (
    <form action={formAction} className="flex flex-col gap-3">
      {values && <input type="hidden" name="id" value={values.id} />}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
        <Field label="Typ" htmlFor={f("type")}>
          <Select id={f("type")} name="type" defaultValue={values?.type ?? "phrase"} wrapperClassName="w-full">
            {SOCIAL_WATCH_TYPES.map((t) => (
              <option key={t} value={t}>
                {SOCIAL_WATCH_TYPE_LABEL[t]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Wartość" htmlFor={f("value")} className="lg:col-span-2" hint="Hashtag bez #, imię i nazwisko, nazwa instytucji, fraza albo nazwa konta">
          <Input id={f("value")} name="value" required minLength={2} maxLength={120} defaultValue={values?.value} placeholder="np. Ministerstwo Zdrowia" />
        </Field>
        <Field label="Limit wyników" htmlFor={f("maxResults")} hint="na platformę i przebieg">
          <Input id={f("maxResults")} name="maxResults" type="number" min={1} max={100} defaultValue={values?.maxResults ?? 20} />
        </Field>
        <Field label="Dziedzina" htmlFor={f("domainId")}>
          <Select id={f("domainId")} name="domainId" defaultValue={values?.domainId ?? ""} wrapperClassName="w-full">
            <option value="">— brak —</option>
            {domains.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Klient" htmlFor={f("clientId")}>
          <Select id={f("clientId")} name="clientId" defaultValue={values?.clientId ?? ""} wrapperClassName="w-full">
            <option value="">— agencja —</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
            {values?.clientId && !clients.some((c) => c.id === values.clientId) && <option value={values.clientId}>klient nieaktywny</option>}
          </Select>
        </Field>
      </div>
      <fieldset className="flex flex-col gap-1.5">
        <legend className="text-[0.8125rem] font-medium text-secondary">Platformy</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {SOCIAL_PLATFORMS.map((p) => (
            <Checkbox
              key={p}
              name="platforms"
              value={p}
              defaultChecked={platforms.includes(p)}
              label={PAID_SOCIAL_PLATFORMS.includes(p) ? `${SOCIAL_PLATFORM_LABEL[p]} ($)` : SOCIAL_PLATFORM_LABEL[p]}
            />
          ))}
        </div>
      </fieldset>
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto]">
        <Field
          label="Konta na platformach (opcjonalnie)"
          htmlFor={f("handles")}
          hint="platforma:konto, oddzielone przecinkami — np. x:MZ_GOV_PL, linkedin:https://www.linkedin.com/company/…, telegram:kanal"
        >
          <Input id={f("handles")} name="handles" maxLength={2000} defaultValue={values?.handles} />
        </Field>
        <Field label="Notatka (opcjonalnie)" htmlFor={f("note")}>
          <Input id={f("note")} name="note" maxLength={500} defaultValue={values?.note ?? ""} />
        </Field>
        <div className="flex items-end pb-5">
          <button type="submit" disabled={pending} aria-busy={pending} className={buttonClasses({ variant: values ? "secondary" : "primary", className: "w-full" })}>
            {!values && <Plus size={16} aria-hidden="true" />}
            {pending ? "Zapisywanie…" : values ? "Zapisz" : "Dodaj pozycję"}
          </button>
        </div>
      </div>
      {state.message && (
        <FormMessage tone={state.ok ? "success" : "danger"}>{state.message}</FormMessage>
      )}
    </form>
  );
}
