"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";

const idSchema = z.string().trim().min(1).max(64);

function str(value: FormDataEntryValue | null): string | undefined {
  return typeof value === "string" ? value : undefined;
}

const optionalId = z
  .string()
  .trim()
  .max(64)
  .optional()
  .transform((v) => (v ? v : null));

const phraseFormSchema = z.object({
  phrase: z
    .string()
    .trim()
    .min(2, "Fraza musi mieć co najmniej 2 znaki.")
    .max(120, "Fraza może mieć najwyżej 120 znaków.")
    // Cudzysłowy i znaki sterujące psułyby zapytania wyszukiwania (Google News, X).
    .regex(/^[^"\u0000-\u001f<>]+$/, "Fraza zawiera niedozwolone znaki."),
  region: z.enum(["pl", "eu", "all"]).default("pl"),
  domainId: optionalId,
  clientId: optionalId,
  note: z
    .string()
    .trim()
    .max(500)
    .optional()
    .transform((v) => (v ? v : null)),
});

export type PhraseFormState = { ok: boolean; message?: string };

function revalidate() {
  revalidatePath("/panel-admina/frazy");
  revalidatePath("/media");
}

/** Sprawdza, że wskazana dziedzina / klient istnieją (ochrona przed sfałszowanym formularzem). */
async function validateRefs(domainId: string | null, clientId: string | null): Promise<string | null> {
  if (domainId && !(await prisma.domain.findUnique({ where: { id: domainId }, select: { id: true } }))) {
    return "Wybrana dziedzina nie istnieje.";
  }
  if (clientId && !(await prisma.client.findUnique({ where: { id: clientId }, select: { id: true } }))) {
    return "Wybrany klient nie istnieje.";
  }
  return null;
}

export async function createPhrase(_prev: PhraseFormState, formData: FormData): Promise<PhraseFormState> {
  await requireAdmin();
  const parsed = phraseFormSchema.safeParse({
    phrase: str(formData.get("phrase")) ?? "",
    region: str(formData.get("region")) || undefined,
    domainId: str(formData.get("domainId")),
    clientId: str(formData.get("clientId")),
    note: str(formData.get("note")),
  });
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Nieprawidłowe dane." };
  const { phrase, region, domainId, clientId, note } = parsed.data;

  const refError = await validateRefs(domainId, clientId);
  if (refError) return { ok: false, message: refError };

  const duplicate = await prisma.watchPhrase.findFirst({
    where: { phrase: { equals: phrase, mode: "insensitive" }, clientId },
    select: { id: true },
  });
  if (duplicate) return { ok: false, message: "Taka fraza już istnieje (dla tego klienta)." };

  await prisma.watchPhrase.create({ data: { phrase, region, domainId, clientId, note } });
  revalidate();
  return { ok: true, message: `Dodano frazę „${phrase}”. Zostanie użyta przy najbliższym imporcie.` };
}

export async function updatePhrase(formData: FormData) {
  await requireAdmin();
  const id = idSchema.safeParse(str(formData.get("id")));
  const parsed = phraseFormSchema.safeParse({
    phrase: str(formData.get("phrase")) ?? "",
    region: str(formData.get("region")) || undefined,
    domainId: str(formData.get("domainId")),
    clientId: str(formData.get("clientId")),
    note: str(formData.get("note")),
  });
  if (!id.success || !parsed.success) return;
  const { domainId, clientId } = parsed.data;
  if (await validateRefs(domainId, clientId)) return;
  const exists = await prisma.watchPhrase.findUnique({ where: { id: id.data }, select: { id: true } });
  if (!exists) return;
  await prisma.watchPhrase.update({ where: { id: id.data }, data: parsed.data });
  revalidate();
}

export async function togglePhraseActive(formData: FormData) {
  await requireAdmin();
  const id = idSchema.safeParse(str(formData.get("id")));
  if (!id.success) return;
  const phrase = await prisma.watchPhrase.findUnique({ where: { id: id.data }, select: { active: true } });
  if (!phrase) return;
  await prisma.watchPhrase.update({ where: { id: id.data }, data: { active: !phrase.active } });
  revalidate();
}

export async function deletePhrase(formData: FormData) {
  await requireAdmin();
  const id = idSchema.safeParse(str(formData.get("id")));
  if (!id.success) return;
  // Wzmianki zostają w bazie (pole matchedPhrases przechowuje tekst frazy).
  await prisma.watchPhrase.deleteMany({ where: { id: id.data } });
  revalidate();
}
