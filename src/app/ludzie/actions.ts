"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { requireStaff } from "@/lib/auth";
import { ingestSejmPeople } from "@/lib/sejm/people-ingest";
import { startInBackground } from "@/lib/sejm/import-status";

export type PeopleImportState = {
  status?: "done" | "running" | "busy" | "error";
  message?: string;
};

/**
 * „Pobierz dane posłów” — tylko import posłów, klubów i składów komisji (bez
 * stenogramów i legislacji). Zwykle kończy się w kilka sekund; gdy API Sejmu
 * odrzuca listy, biegnie dalej w tle, a strona odświeża się sama.
 */
export async function importPeopleNow(_prev: PeopleImportState, _form: FormData): Promise<PeopleImportState> {
  void _prev;
  void _form;
  await requireStaff();

  const started = await startInBackground(() => ingestSejmPeople(), (p) => after(() => p));
  revalidatePath("/ludzie");

  if (started.state === "running") {
    return { status: "running", message: "Pobieranie trwa — lista uzupełni się automatycznie." };
  }
  if (started.state === "failed") {
    return { status: "error", message: `Import nie powiódł się: ${started.error}` };
  }
  const r = started.result;
  if (r.status === "busy") {
    return { status: "busy", message: "Import danych posłów już trwa — lista uzupełni się automatycznie." };
  }
  if (r.mps === 0) {
    return { status: "error", message: `Nie udało się pobrać posłów z API Sejmu. ${r.errors[0] ?? ""}`.trim() };
  }
  return {
    status: "done",
    message: `Pobrano ${r.mps} posłów, ${r.clubs} klubów i ${r.committees} komisji (${r.committeeMembers} członkostw).`,
  };
}
