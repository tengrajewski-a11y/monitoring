"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { SOCIAL_PLATFORMS, SOCIAL_WATCH_TYPES, isSocialPlatform, parseHandlesText } from "@/lib/connectors/media/social";

/**
 * Akcje konfiguracji nasłuchu social (SocialWatch). Każda sprawdza uprawnienia admina
 * i waliduje dane (formularz jest niezaufany).
 */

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

const watchSchema = z
  .object({
    type: z.enum(SOCIAL_WATCH_TYPES),
    value: z
      .string()
      .trim()
      .transform((v) => v.replace(/^[#@]/, ""))
      .pipe(
        z
          .string()
          .min(2, "Wartość musi mieć co najmniej 2 znaki.")
          .max(120, "Wartość może mieć najwyżej 120 znaków.")
          // Cudzysłowy i znaki sterujące psułyby zapytania wyszukiwania.
          .regex(/^[^"\u0000-\u001f<>]+$/, "Wartość zawiera niedozwolone znaki."),
      ),
    platforms: z.array(z.enum(SOCIAL_PLATFORMS)).min(1, "Wybierz co najmniej jedną platformę."),
    handlesText: z.string().max(2000).default(""),
    maxResults: z.coerce.number().int().min(1, "Limit: 1–100.").max(100, "Limit: 1–100.").default(20),
    domainId: optionalId,
    clientId: optionalId,
    note: z
      .string()
      .trim()
      .max(500)
      .optional()
      .transform((v) => (v ? v : null)),
  })
  .transform((v, ctx) => {
    const { handles, errors } = parseHandlesText(v.handlesText);
    if (errors.length) {
      ctx.addIssue({ code: "custom", message: `Konta: ${errors[0]}` });
      return z.NEVER;
    }
    if (v.type === "hashtag" && /\s/.test(v.value)) {
      ctx.addIssue({ code: "custom", message: "Hashtag nie może zawierać spacji." });
      return z.NEVER;
    }
    if (v.type === "account" && /\s/.test(v.value) && Object.keys(handles).length === 0) {
      ctx.addIssue({ code: "custom", message: "Dla typu „konto” podaj konta platform (np. x:MZ_GOV_PL) albo nazwę konta bez spacji." });
      return z.NEVER;
    }
    const { handlesText: _unused, ...rest } = v;
    void _unused;
    return { ...rest, handles };
  });

function parseForm(formData: FormData) {
  return watchSchema.safeParse({
    type: str(formData.get("type")) ?? "",
    value: str(formData.get("value")) ?? "",
    platforms: formData.getAll("platforms").map(String).filter(isSocialPlatform),
    handlesText: str(formData.get("handles")) ?? "",
    maxResults: str(formData.get("maxResults")) || undefined,
    domainId: str(formData.get("domainId")),
    clientId: str(formData.get("clientId")),
    note: str(formData.get("note")),
  });
}

export type SocialWatchFormState = { ok: boolean; message?: string };

function revalidate() {
  revalidatePath("/panel-admina/frazy");
  revalidatePath("/media");
}

async function validateRefs(domainId: string | null, clientId: string | null): Promise<string | null> {
  if (domainId && !(await prisma.domain.findUnique({ where: { id: domainId }, select: { id: true } }))) {
    return "Wybrana dziedzina nie istnieje.";
  }
  if (clientId && !(await prisma.client.findUnique({ where: { id: clientId }, select: { id: true } }))) {
    return "Wybrany klient nie istnieje.";
  }
  return null;
}

export async function createSocialWatch(_prev: SocialWatchFormState, formData: FormData): Promise<SocialWatchFormState> {
  await requireAdmin();
  const parsed = parseForm(formData);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Nieprawidłowe dane." };
  const data = parsed.data;
  const refError = await validateRefs(data.domainId, data.clientId);
  if (refError) return { ok: false, message: refError };
  const duplicate = await prisma.socialWatch.findFirst({
    where: { type: data.type, value: { equals: data.value, mode: "insensitive" }, clientId: data.clientId },
    select: { id: true },
  });
  if (duplicate) return { ok: false, message: "Taka pozycja nasłuchu już istnieje (dla tego klienta)." };
  await prisma.socialWatch.create({ data });
  revalidate();
  return { ok: true, message: `Dodano pozycję „${data.value}”. Zostanie użyta przy najbliższym imporcie.` };
}

export async function updateSocialWatch(_prev: SocialWatchFormState, formData: FormData): Promise<SocialWatchFormState> {
  await requireAdmin();
  const id = idSchema.safeParse(str(formData.get("id")));
  const parsed = parseForm(formData);
  if (!id.success) return { ok: false, message: "Nieprawidłowy identyfikator." };
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Nieprawidłowe dane." };
  const refError = await validateRefs(parsed.data.domainId, parsed.data.clientId);
  if (refError) return { ok: false, message: refError };
  const exists = await prisma.socialWatch.findUnique({ where: { id: id.data }, select: { id: true } });
  if (!exists) return { ok: false, message: "Pozycja nie istnieje." };
  await prisma.socialWatch.update({ where: { id: id.data }, data: parsed.data });
  revalidate();
  return { ok: true, message: "Zapisano." };
}

export async function toggleSocialWatchActive(formData: FormData) {
  await requireAdmin();
  const id = idSchema.safeParse(str(formData.get("id")));
  if (!id.success) return;
  const watch = await prisma.socialWatch.findUnique({ where: { id: id.data }, select: { active: true } });
  if (!watch) return;
  await prisma.socialWatch.update({ where: { id: id.data }, data: { active: !watch.active } });
  revalidate();
}

export async function deleteSocialWatch(formData: FormData) {
  await requireAdmin();
  const id = idSchema.safeParse(str(formData.get("id")));
  if (!id.success) return;
  // Wzmianki zostają w bazie (matchedPhrases przechowuje etykietę pozycji).
  await prisma.socialWatch.deleteMany({ where: { id: id.data } });
  revalidate();
}
