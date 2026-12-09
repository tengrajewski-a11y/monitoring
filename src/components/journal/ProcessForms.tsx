"use client";

import { Plus, Save } from "lucide-react";
import type { MilestoneStatus, RecordVisibility, TrackedProcessStatus } from "@/generated/prisma/enums";
import { Field, Input, Select, Textarea } from "@/components/ui";
import {
  MILESTONE_STATUSES,
  MILESTONE_STATUS_LABEL,
  PROCESS_REGIONS,
  PROCESS_STATUSES,
  PROCESS_STATUS_LABEL,
} from "@/lib/journal/labels";
import type { FormState } from "@/lib/journal/form-state";
import { ActionForm } from "./ActionForm";
import { ChoiceChips } from "./ChoiceChips";
import { RefPicker, type RefOption } from "./RefPicker";

type Action = (prev: FormState, formData: FormData) => Promise<FormState>;

export type ProcessFormDefaults = {
  id?: string;
  title?: string;
  description?: string;
  region?: string;
  status?: TrackedProcessStatus;
  startDate?: string;
  endDate?: string;
  tags?: string;
  visibility?: RecordVisibility;
  domainIds?: string[];
  clientIds?: string[];
  stakeholderIds?: string[];
  itemLinks?: string;
};

export function ProcessForm({
  action,
  options,
  defaults = {},
  mode = "create",
}: {
  action: Action;
  options: {
    domains: { id: string; name: string; color: string }[];
    clients: { id: string; name: string }[];
    stakeholders: RefOption[];
  };
  defaults?: ProcessFormDefaults;
  mode?: "create" | "edit";
}) {
  return (
    <ActionForm
      action={action}
      navigate={mode === "create"}
      submitLabel={
        mode === "create" ? (
          <>
            <Plus size={16} aria-hidden="true" />
            Dodaj proces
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
      <Field label="Nazwa procesu" htmlFor="pr-title" className="sm:col-span-2">
        <Input
          id="pr-title"
          name="title"
          required
          minLength={3}
          maxLength={200}
          defaultValue={defaults.title}
          placeholder="np. AI Act — stosowanie przepisów od stycznia"
        />
      </Field>
      <Field label="Opis" htmlFor="pr-desc" className="sm:col-span-2">
        <Textarea id="pr-desc" name="description" rows={3} maxLength={20000} defaultValue={defaults.description} />
      </Field>
      <Field label="Obszar" htmlFor="pr-region" hint="PL, UE, USA albo dowolny, np. „USA — Kalifornia”">
        <Input id="pr-region" name="region" list="pr-regions" maxLength={60} defaultValue={defaults.region ?? "PL"} />
        <datalist id="pr-regions">
          {PROCESS_REGIONS.map((r) => (
            <option key={r} value={r} />
          ))}
        </datalist>
      </Field>
      <Field label="Status" htmlFor="pr-status">
        <Select id="pr-status" name="status" defaultValue={defaults.status ?? "W_TOKU"} wrapperClassName="w-full">
          {PROCESS_STATUSES.map((s) => (
            <option key={s} value={s}>
              {PROCESS_STATUS_LABEL[s]}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Początek" htmlFor="pr-start">
        <Input id="pr-start" name="startDate" type="date" defaultValue={defaults.startDate} />
      </Field>
      <Field label="Koniec (planowany)" htmlFor="pr-end">
        <Input id="pr-end" name="endDate" type="date" defaultValue={defaults.endDate} />
      </Field>
      <Field label="Tagi (po przecinku)" htmlFor="pr-tags">
        <Input id="pr-tags" name="tags" maxLength={500} defaultValue={defaults.tags} />
      </Field>
      <Field label="Powiązane pozycje monitoringu" htmlFor="pr-items" hint="Wklej linki z aplikacji (…/monitoring/…)">
        <Input id="pr-items" name="itemLinks" defaultValue={defaults.itemLinks} />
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
      <RefPicker
        name="stakeholderIds"
        label="Interesariusze"
        options={options.stakeholders}
        defaultIds={defaults.stakeholderIds}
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
    </ActionForm>
  );
}

export type MilestoneFormDefaults = {
  milestoneId?: string;
  title?: string;
  description?: string;
  plannedDate?: string;
  actualDate?: string;
  status?: MilestoneStatus;
  itemLink?: string;
};

/** Kamień milowy — dodanie (bez `milestoneId`) albo edycja. */
export function MilestoneForm({
  action,
  processId,
  defaults = {},
}: {
  action: Action;
  processId: string;
  defaults?: MilestoneFormDefaults;
}) {
  const edit = Boolean(defaults.milestoneId);
  const p = defaults.milestoneId ?? "new";
  return (
    <ActionForm
      action={action}
      resetOnSuccess={!edit}
      submitLabel={edit ? "Zapisz" : "Dodaj kamień milowy"}
      className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
    >
      <input type="hidden" name="processId" value={processId} />
      {defaults.milestoneId && <input type="hidden" name="milestoneId" value={defaults.milestoneId} />}
      <Field label="Kamień milowy" htmlFor={`ms-title-${p}`} className="sm:col-span-2">
        <Input id={`ms-title-${p}`} name="title" required minLength={2} maxLength={200} defaultValue={defaults.title} />
      </Field>
      <Field label="Data planowana" htmlFor={`ms-plan-${p}`}>
        <Input id={`ms-plan-${p}`} name="plannedDate" type="date" defaultValue={defaults.plannedDate} />
      </Field>
      <Field label="Data faktyczna" htmlFor={`ms-act-${p}`}>
        <Input id={`ms-act-${p}`} name="actualDate" type="date" defaultValue={defaults.actualDate} />
      </Field>
      <Field label="Status" htmlFor={`ms-status-${p}`}>
        <Select id={`ms-status-${p}`} name="status" defaultValue={defaults.status ?? "PLANOWANY"} wrapperClassName="w-full">
          {MILESTONE_STATUSES.map((s) => (
            <option key={s} value={s}>
              {MILESTONE_STATUS_LABEL[s]}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Pozycja monitoringu (link)" htmlFor={`ms-item-${p}`}>
        <Input id={`ms-item-${p}`} name="itemLink" defaultValue={defaults.itemLink} placeholder="/monitoring/…" />
      </Field>
      <Field label="Opis" htmlFor={`ms-desc-${p}`} className="sm:col-span-2">
        <Input id={`ms-desc-${p}`} name="description" maxLength={2000} defaultValue={defaults.description} />
      </Field>
    </ActionForm>
  );
}
