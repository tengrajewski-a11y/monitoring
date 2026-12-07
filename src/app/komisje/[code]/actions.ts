"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireStaff } from "@/lib/auth";
import { transcribeAudioFile } from "@/lib/transcription";
import { validateAudioUpload } from "@/lib/audio-upload";

export type TranscribeState = { error?: string; success?: boolean };

/** Limit długości ręcznie zapisywanej transkrypcji (~kilka godzin nagrania). */
const TRANSCRIPT_MAX_CHARS = 2_000_000;

const sittingIdSchema = z.string().trim().min(1).max(64);

export async function transcribeSittingAudio(
  _prevState: TranscribeState,
  formData: FormData,
): Promise<TranscribeState> {
  await requireStaff();

  const sittingId = sittingIdSchema.safeParse(formData.get("sittingId"));
  const file = formData.get("file");

  if (!sittingId.success) return { error: "Brak identyfikatora posiedzenia." };
  if (!(file instanceof File) || file.size === 0) {
    return { error: "Wybierz plik audio do transkrypcji." };
  }

  // Najpierw tanie sprawdzenia (posiedzenie istnieje, format/rozmiar pliku), dopiero potem płatne API.
  const sitting = await prisma.committeeSitting.findUnique({
    where: { id: sittingId.data },
    select: { id: true },
  });
  if (!sitting) return { error: "Nie znaleziono posiedzenia." };

  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const check = validateAudioUpload({ name: file.name, type: file.type, size: file.size }, head);
  if (!check.ok) return { error: check.error };

  const result = await transcribeAudioFile(file);
  if (!result.ok) return { error: result.error };

  // Atomowe dopisanie w jednym UPDATE — równoległe transkrypcje fragmentów nie nadpiszą się nawzajem.
  const addition = result.text.slice(0, TRANSCRIPT_MAX_CHARS);
  await prisma.$executeRaw`
    UPDATE "CommitteeSitting"
    SET "transcript" = LEFT(
      CASE
        WHEN COALESCE(BTRIM("transcript"), '') = '' THEN ${addition}::text
        ELSE BTRIM("transcript") || E'\n\n' || ${addition}::text
      END,
      ${TRANSCRIPT_MAX_CHARS}::int
    )
    WHERE "id" = ${sitting.id}`;

  revalidatePath("/komisje/[code]", "page");
  return { success: true };
}

export async function saveSittingTranscript(formData: FormData) {
  await requireStaff();

  const parsed = z
    .object({
      sittingId: sittingIdSchema,
      transcript: z.string().max(TRANSCRIPT_MAX_CHARS).optional(),
    })
    .safeParse({
      sittingId: formData.get("sittingId"),
      transcript: formData.get("transcript") ?? undefined,
    });
  if (!parsed.success) return;

  const transcript = (parsed.data.transcript ?? "").trim();
  const exists = await prisma.committeeSitting.findUnique({
    where: { id: parsed.data.sittingId },
    select: { id: true },
  });
  if (!exists) return;

  await prisma.committeeSitting.update({
    where: { id: exists.id },
    data: { transcript: transcript || null },
  });

  revalidatePath("/komisje/[code]", "page");
}
