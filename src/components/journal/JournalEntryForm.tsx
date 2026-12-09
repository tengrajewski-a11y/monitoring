"use client";

import { useState } from "react";
import { ChevronDown, Send } from "lucide-react";
import type { JournalEntryType, RecordVisibility } from "@/generated/prisma/enums";
import { Field, Input, Textarea } from "@/components/ui";
import { JOURNAL_TYPES, JOURNAL_TYPE_LABEL } from "@/lib/journal/labels";
import type { FormState } from "@/lib/journal/form-state";
import { ActionForm } from "./ActionForm";
import { ChoiceChips } from "./ChoiceChips";
import { ImagesInput } from "./ImagesInput";
import { RefPicker, type RefOption } from "./RefPicker";

export type EntryFormOptions = {
  domains: { id: string; name: string; color: string }[];
  clients: { id: string; name: string }[];
  mps: RefOption[];
  stakeholders: RefOption[];
  processes: RefOption[];
};

export type EntryFormDefaults = {
  id?: string;
  type?: JournalEntryType;
  title?: string;
  body?: string;
  occurredAt?: string;
  place?: string;
  links?: string;
  tags?: string;
  visibility?: RecordVisibility;
  domainIds?: string[];
  clientIds?: string[];
  mpIds?: string[];
  stakeholderIds?: string[];
  processIds?: string[];
  itemLinks?: string;
};

/**
 * Formularz wpisu dziennika. Tryb „szybki” (telefon): typ, treść do wklejenia,
 * zdjęcia, widoczność — reszta pól w „Więcej szczegółów” (otwarte, gdy wpis
 * ma już powiązania lub gdy formularz edytuje istniejący wpis).
 */
export function JournalEntryForm({
  action,
  options,
  defaults = {},
  mode = "create",
}: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  options: EntryFormOptions;
  defaults?: EntryFormDefaults;
  mode?: "create" | "edit";
}) {
  const hasRefs = Boolean(
    defaults.domainIds?.length ||
      defaults.clientIds?.length ||
      defaults.mpIds?.length ||
      defaults.stakeholderIds?.length ||
      defaults.processIds?.length,
  );
  const [open, setOpen] = useState(mode === "edit" || hasRefs);

  return (
    <ActionForm
      action={action}
      resetOnSuccess={mode === "create"}
      submitLabel={
        <>
          <Send size={16} aria-hidden="true" />
          {mode === "create" ? "Dodaj wpis" : "Zapisz zmiany"}
        </>
      }
      submitClassName="h-11 w-full sm:w-auto"
      className="flex flex-col gap-4"
    >
      {defaults.id && <input type="hidden" name="id" value={defaults.id} />}
      <ChoiceChips
        legend="Rodzaj"
        name="type"
        type="radio"
        options={JOURNAL_TYPES.map((t) => ({ value: t, label: JOURNAL_TYPE_LABEL[t] }))}
        defaultValues={[defaults.type ?? "NOTATKA"]}
      />
      <Field
        label="Treść"
        htmlFor="entry-body"
        hint="Wklej wiadomość z komunikatora. Tytuł, linki i #tagi zostaną wyciągnięte automatycznie."
      >
        <Textarea
          id="entry-body"
          name="body"
          rows={mode === "create" ? 5 : 10}
          maxLength={20000}
          defaultValue={defaults.body}
          placeholder="Np. Spotkanie z wiceministrem cyfryzacji w sprawie wdrożenia AI Act — ustalenia: …"
          className="min-h-32 text-base sm:text-sm"
        />
      </Field>
      <ImagesInput />
      <ChoiceChips
        legend="Widoczność"
        name="visibility"
        type="radio"
        options={[
          { value: "AGENCY", label: "Tylko agencja" },
          { value: "SHARED", label: "Udostępnij klientowi" },
        ]}
        defaultValues={[defaults.visibility ?? "AGENCY"]}
      />

      <div className="rounded-lg border border-border">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-sm font-medium text-secondary hover:text-foreground"
        >
          Więcej szczegółów: tytuł, data, miejsce, powiązania
          <ChevronDown size={16} aria-hidden="true" className={open ? "rotate-180 transition-transform" : "transition-transform"} />
        </button>
        {/* Pola zostają w DOM także po zwinięciu — wartości trafiają do formularza. */}
        <div hidden={!open} className="grid grid-cols-1 gap-4 border-t border-border p-3 sm:grid-cols-2">
          <Field label="Tytuł (opcjonalnie)" htmlFor="entry-title" className="sm:col-span-2">
            <Input id="entry-title" name="title" maxLength={200} defaultValue={defaults.title} placeholder="Z pierwszej linii treści" />
          </Field>
          <Field label="Data i godzina" htmlFor="entry-date" hint="Puste = teraz">
            <Input id="entry-date" name="occurredAt" type="datetime-local" defaultValue={defaults.occurredAt} />
          </Field>
          <Field label="Miejsce" htmlFor="entry-place">
            <Input id="entry-place" name="place" maxLength={200} defaultValue={defaults.place} placeholder="np. Sejm, sala 118" />
          </Field>
          <Field label="Linki (jeden na linię)" htmlFor="entry-links" className="sm:col-span-2">
            <Textarea id="entry-links" name="links" rows={2} defaultValue={defaults.links} placeholder="https://…" />
          </Field>
          <Field label="Tagi (po przecinku)" htmlFor="entry-tags">
            <Input id="entry-tags" name="tags" maxLength={500} defaultValue={defaults.tags} placeholder="ai-act, wiatraki" />
          </Field>
          <Field
            label="Powiązane pozycje monitoringu"
            htmlFor="entry-items"
            hint="Wklej linki z aplikacji (…/monitoring/…)"
          >
            <Input id="entry-items" name="itemLinks" defaultValue={defaults.itemLinks} placeholder="/monitoring/…" />
          </Field>
          <ChoiceChips
            className="sm:col-span-2"
            legend="Dziedziny"
            name="domainIds"
            options={options.domains.map((d) => ({ value: d.id, label: d.name, color: d.color }))}
            defaultValues={defaults.domainIds}
          />
          <ChoiceChips
            className="sm:col-span-2"
            legend="Klienci"
            name="clientIds"
            options={options.clients.map((c) => ({ value: c.id, label: c.name }))}
            defaultValues={defaults.clientIds}
          />
          <RefPicker name="mpIds" label="Posłowie" options={options.mps} defaultIds={defaults.mpIds} placeholder="Nazwisko posła…" />
          <RefPicker
            name="stakeholderIds"
            label="Interesariusze"
            options={options.stakeholders}
            defaultIds={defaults.stakeholderIds}
            placeholder="Osoba, organizacja, firma…"
          />
          <RefPicker
            name="processIds"
            label="Procesy śledzone"
            options={options.processes}
            defaultIds={defaults.processIds}
            placeholder="np. AI Act…"
          />
        </div>
      </div>
    </ActionForm>
  );
}
