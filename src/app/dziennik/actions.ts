"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { requireStaff } from "@/lib/auth";
import { parseJournalEntryForm } from "@/lib/journal/forms";
import { failure, success, type FormState } from "@/lib/journal/form-state";
import {
  createJournalEntry,
  deleteAttachment,
  deleteJournalEntry,
  isUploadFile,
  updateJournalEntry,
} from "@/lib/journal/mutations";
import { syncSearchRecord } from "@/lib/journal/search-sync";

const idSchema = z.string().trim().regex(/^[A-Za-z0-9_-]{1,64}$/);

function photos(formData: FormData) {
  return formData.getAll("photos").filter((v): v is File => isUploadFile(v));
}

function revalidateJournal(id?: string) {
  revalidatePath("/dziennik");
  if (id) revalidatePath(`/dziennik/${id}`);
  revalidatePath("/klienci", "layout");
  revalidatePath("/procesy", "layout");
  revalidatePath("/ludzie/ekosystem", "layout");
}

function reindex(id: string) {
  after(() => syncSearchRecord("journal", id).then(() => undefined));
}

export async function createEntryAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireStaff();
  const parsed = parseJournalEntryForm(formData);
  if (!parsed.ok) return failure(parsed.error);
  const result = await createJournalEntry(user.sub, parsed.data, photos(formData));
  if (!result.ok) return failure(result.error);
  revalidateJournal(result.id);
  reindex(result.id);
  return success(`Dodano wpis „${parsed.data.title}”.`, `/dziennik/${result.id}`);
}

export async function updateEntryAction(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireStaff();
  const id = idSchema.safeParse(formData.get("id"));
  if (!id.success) return failure("Brak identyfikatora wpisu.");
  const parsed = parseJournalEntryForm(formData);
  if (!parsed.ok) return failure(parsed.error);
  const result = await updateJournalEntry(id.data, parsed.data, photos(formData));
  if (!result.ok) return failure(result.error);
  revalidateJournal(id.data);
  reindex(id.data);
  return success("Zapisano zmiany.");
}

export async function deleteEntryAction(formData: FormData): Promise<void> {
  await requireStaff();
  const id = idSchema.safeParse(formData.get("id"));
  if (!id.success) return;
  const result = await deleteJournalEntry(id.data);
  if (result.ok) {
    revalidateJournal(id.data);
    reindex(id.data);
  }
  redirect("/dziennik");
}

export async function deleteAttachmentAction(formData: FormData): Promise<void> {
  await requireStaff();
  const id = idSchema.safeParse(formData.get("attachmentId"));
  if (!id.success) return;
  const result = await deleteAttachment(id.data);
  if (result.ok) {
    revalidateJournal(result.id);
    reindex(result.id);
  }
}
