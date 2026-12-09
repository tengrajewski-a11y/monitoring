"use client";

import { Save, UserPlus } from "lucide-react";
import type { RecordVisibility, StakeholderType } from "@/generated/prisma/enums";
import { Field, Input, Select, Textarea } from "@/components/ui";
import { STAKEHOLDER_TYPES, STAKEHOLDER_TYPE_LABEL } from "@/lib/journal/labels";
import type { FormState } from "@/lib/journal/form-state";
import { ActionForm } from "./ActionForm";
import { ChoiceChips } from "./ChoiceChips";
import { RefPicker, type RefOption } from "./RefPicker";

export type StakeholderFormDefaults = {
  id?: string;
  type?: StakeholderType;
  name?: string;
  role?: string;
  organization?: string;
  email?: string;
  phone?: string;
  website?: string;
  notes?: string;
  mpId?: string | null;
  visibility?: RecordVisibility;
  active?: boolean;
  domainIds?: string[];
  clientIds?: string[];
};

export function StakeholderForm({
  action,
  options,
  defaults = {},
  mode = "create",
}: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  options: { domains: { id: string; name: string; color: string }[]; clients: { id: string; name: string }[]; mps: RefOption[] };
  defaults?: StakeholderFormDefaults;
  mode?: "create" | "edit";
}) {
  return (
    <ActionForm
      action={action}
      navigate={mode === "create"}
      submitLabel={
        mode === "create" ? (
          <>
            <UserPlus size={16} aria-hidden="true" />
            Dodaj interesariusza
          </>
        ) : (
          <>
            <Save size={16} aria-hidden="true" />
            Zapisz zmiany
          </>
        )
      }
      className="grid grid-cols-1 gap-4 sm:grid-cols-2"
    >
      {defaults.id && <input type="hidden" name="id" value={defaults.id} />}
      <Field label="Typ" htmlFor="sh-type">
        <Select id="sh-type" name="type" required defaultValue={defaults.type ?? ""} wrapperClassName="w-full">
          <option value="" disabled>
            — wybierz —
          </option>
          {STAKEHOLDER_TYPES.map((t) => (
            <option key={t} value={t}>
              {STAKEHOLDER_TYPE_LABEL[t]}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Nazwa / imię i nazwisko" htmlFor="sh-name">
        <Input id="sh-name" name="name" required minLength={2} maxLength={200} defaultValue={defaults.name} />
      </Field>
      <Field label="Funkcja / rola" htmlFor="sh-role">
        <Input id="sh-role" name="role" maxLength={200} defaultValue={defaults.role} placeholder="np. przewodnicząca, rzecznik" />
      </Field>
      <Field label="Organizacja" htmlFor="sh-org">
        <Input id="sh-org" name="organization" maxLength={200} defaultValue={defaults.organization} placeholder="np. partia, firma, ministerstwo" />
      </Field>
      <Field label="E-mail" htmlFor="sh-email">
        <Input id="sh-email" name="email" type="email" maxLength={254} defaultValue={defaults.email} />
      </Field>
      <Field label="Telefon" htmlFor="sh-phone">
        <Input id="sh-phone" name="phone" type="tel" maxLength={60} defaultValue={defaults.phone} />
      </Field>
      <Field label="Strona WWW / profil" htmlFor="sh-www">
        <Input id="sh-www" name="website" maxLength={2000} defaultValue={defaults.website} placeholder="https://…" />
      </Field>
      <RefPicker
        name="mpId"
        label="Powiązany poseł (opcjonalnie)"
        options={options.mps}
        defaultIds={defaults.mpId ? [defaults.mpId] : []}
        single
        placeholder="Nazwisko posła…"
      />
      <Field label="Notatki wewnętrzne" htmlFor="sh-notes" hint="Nigdy nie są pokazywane klientom." className="sm:col-span-2">
        <Textarea id="sh-notes" name="notes" rows={3} maxLength={10000} defaultValue={defaults.notes} />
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
      <ChoiceChips
        legend="Widoczność"
        name="visibility"
        type="radio"
        options={[
          { value: "AGENCY", label: "Tylko agencja" },
          { value: "SHARED", label: "Widoczny dla klienta" },
        ]}
        defaultValues={[defaults.visibility ?? "AGENCY"]}
      />
      {mode === "edit" && (
        <ChoiceChips
          legend="Status"
          name="active"
          type="radio"
          options={[
            { value: "1", label: "Aktywny" },
            { value: "0", label: "Archiwalny" },
          ]}
          defaultValues={[defaults.active === false ? "0" : "1"]}
        />
      )}
    </ActionForm>
  );
}
