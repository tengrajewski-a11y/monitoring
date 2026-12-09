"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { requireStaff } from "@/lib/auth";
import { parseStakeholderForm } from "@/lib/journal/forms";
import { failure, success, type FormState } from "@/lib/journal/form-state";
import { createStakeholder, deleteStakeholder, updateStakeholder } from "@/lib/journal/mutations";
import { syncSearchRecord } from "@/lib/journal/search-sync";

const idSchema = z.string().trim().regex(/^[A-Za-z0-9_-]{1,64}$/);

function revalidate(id?: string) {
  revalidatePath("/ludzie/ekosystem");
  if (id) revalidatePath(`/ludzie/ekosystem/${id}`);
  revalidatePath("/klienci", "layout");
  revalidatePath("/dziennik", "layout");
}

function reindex(id: string) {
  after(() => syncSearchRecord("stakeholder", id).then(() => undefined));
}

export async function createStakeholderAction(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireStaff();
  const parsed = parseStakeholderForm(formData);
  if (!parsed.ok) return failure(parsed.error);
  const result = await createStakeholder(parsed.data);
  if (!result.ok) return failure(result.error);
  revalidate(result.id);
  reindex(result.id);
  return success(result.warning ?? `Dodano: ${parsed.data.name}.`, `/ludzie/ekosystem/${result.id}`);
}

export async function updateStakeholderAction(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireStaff();
  const id = idSchema.safeParse(formData.get("id"));
  if (!id.success) return failure("Brak identyfikatora.");
  const parsed = parseStakeholderForm(formData);
  if (!parsed.ok) return failure(parsed.error);
  const result = await updateStakeholder(id.data, parsed.data);
  if (!result.ok) return failure(result.error);
  revalidate(id.data);
  reindex(id.data);
  return success("Zapisano zmiany.");
}

export async function deleteStakeholderAction(formData: FormData): Promise<void> {
  await requireStaff();
  const id = idSchema.safeParse(formData.get("id"));
  if (!id.success) return;
  const result = await deleteStakeholder(id.data);
  if (result.ok) {
    revalidate(id.data);
    reindex(id.data);
  }
  redirect("/ludzie/ekosystem");
}
