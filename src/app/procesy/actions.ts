"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { requireStaff } from "@/lib/auth";
import { parseMilestoneForm, parseProcessForm } from "@/lib/journal/forms";
import { failure, success, type FormState } from "@/lib/journal/form-state";
import {
  addMilestone,
  createProcess,
  deleteMilestone,
  deleteProcess,
  updateMilestone,
  updateProcess,
} from "@/lib/journal/mutations";
import { syncSearchRecord } from "@/lib/journal/search-sync";

const idSchema = z.string().trim().regex(/^[A-Za-z0-9_-]{1,64}$/);

function revalidate(id?: string) {
  revalidatePath("/procesy");
  if (id) revalidatePath(`/procesy/${id}`);
  revalidatePath("/klienci", "layout");
}

function reindex(id: string) {
  after(() => syncSearchRecord("process", id).then(() => undefined));
}

export async function createProcessAction(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireStaff();
  const parsed = parseProcessForm(formData);
  if (!parsed.ok) return failure(parsed.error);
  const result = await createProcess(parsed.data);
  if (!result.ok) return failure(result.error);
  revalidate(result.id);
  reindex(result.id);
  return success(`Dodano proces „${parsed.data.title}”.`, `/procesy/${result.id}`);
}

export async function updateProcessAction(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireStaff();
  const id = idSchema.safeParse(formData.get("id"));
  if (!id.success) return failure("Brak identyfikatora procesu.");
  const parsed = parseProcessForm(formData);
  if (!parsed.ok) return failure(parsed.error);
  const result = await updateProcess(id.data, parsed.data);
  if (!result.ok) return failure(result.error);
  revalidate(id.data);
  reindex(id.data);
  return success("Zapisano zmiany.");
}

export async function deleteProcessAction(formData: FormData): Promise<void> {
  await requireStaff();
  const id = idSchema.safeParse(formData.get("id"));
  if (!id.success) return;
  const result = await deleteProcess(id.data);
  if (result.ok) {
    revalidate(id.data);
    reindex(id.data);
  }
  redirect("/procesy");
}

/** Dodanie (bez `milestoneId`) albo edycja kamienia milowego. */
export async function saveMilestoneAction(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireStaff();
  const processId = idSchema.safeParse(formData.get("processId"));
  if (!processId.success) return failure("Brak identyfikatora procesu.");
  const parsed = parseMilestoneForm(formData);
  if (!parsed.ok) return failure(parsed.error);
  const rawMilestone = formData.get("milestoneId");
  const result = rawMilestone
    ? await (async () => {
        const mid = idSchema.safeParse(rawMilestone);
        return mid.success
          ? updateMilestone(processId.data, mid.data, parsed.data)
          : ({ ok: false, error: "Nieprawidłowy kamień milowy." } as const);
      })()
    : await addMilestone(processId.data, parsed.data);
  if (!result.ok) return failure(result.error);
  revalidate(processId.data);
  reindex(processId.data);
  return success(rawMilestone ? "Zapisano kamień milowy." : "Dodano kamień milowy.");
}

export async function deleteMilestoneAction(formData: FormData): Promise<void> {
  await requireStaff();
  const processId = idSchema.safeParse(formData.get("processId"));
  const milestoneId = idSchema.safeParse(formData.get("milestoneId"));
  if (!processId.success || !milestoneId.success) return;
  const result = await deleteMilestone(processId.data, milestoneId.data);
  if (result.ok) {
    revalidate(processId.data);
    reindex(processId.data);
  }
}
