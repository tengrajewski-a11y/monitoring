"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { runScheduledIngestion } from "@/lib/scheduler";
import { ingestSejmRecords } from "@/lib/sejm/ingest";
import { ingestSejmPeople } from "@/lib/sejm/people-ingest";
import { ingestUpcomingCommitteeSittings } from "@/lib/sejm/upcoming";
import { startInBackground } from "@/lib/sejm/import-status";
import { STATUS_WINDOW_DAYS } from "@/lib/sejm/data-rules";

export type RunImportState = { status?: "done" | "running" | "busy" | "error"; message?: string; job?: string };

const JOBS = ["people", "upcoming", "plenary", "committee-records", "retry-records", "all"] as const;
type Job = (typeof JOBS)[number];
const jobSchema = z.enum(JOBS);

const DAY_MS = 86_400_000;

/** Zapisy komisji z okna bez treści (także „jeszcze nieopublikowane”) — do ponownego sprawdzenia od razu. */
async function resetRecordChecks() {
  const from = new Date(Date.now() - STATUS_WINDOW_DAYS * DAY_MS);
  const r = await prisma.committeeSitting.updateMany({
    where: { date: { gte: from }, recordFetchedAt: null, closed: false },
    data: { recordCheckedAt: null, recordError: null },
  });
  return r.count;
}

/** Zwraca { busy } albo krótki opis wyniku — wspólny kształt dla komunikatu w UI. */
async function runJob(job: Job): Promise<{ busy: boolean; text: string }> {
  switch (job) {
    case "people": {
      const r = await ingestSejmPeople();
      return { busy: r.status === "busy", text: `posłowie: ${r.mps}, komisje: ${r.committees}, członkostwa: ${r.committeeMembers}, błędy: ${r.errors.length}` };
    }
    case "upcoming": {
      const r = await ingestUpcomingCommitteeSittings();
      return { busy: r.status === "busy", text: `posiedzenia: ${r.committeeSittings} (nowe ${r.created}), dni z błędem: ${r.failedDays.length}` };
    }
    case "plenary": {
      const r = await ingestSejmRecords({ sinceDays: STATUS_WINDOW_DAYS, people: false, committees: false, upcoming: false });
      return { busy: r.status === "busy", text: `dni sprawdzone: ${r.plenaryDaysChecked}, nowe wypowiedzi: ${r.statementsNew}, błędy: ${r.errors.length}` };
    }
    case "committee-records":
    case "retry-records": {
      const reset = job === "retry-records" ? await resetRecordChecks() : 0;
      const r = await ingestSejmRecords({
        sinceDays: STATUS_WINDOW_DAYS,
        recordWindowDays: STATUS_WINDOW_DAYS,
        people: false,
        plenary: false,
        upcoming: false,
      });
      return {
        busy: r.status === "busy",
        text: `${reset ? `ponownie sprawdzane: ${reset}, ` : ""}zapisy sprawdzone: ${r.committeeRecordsChecked}, nowe: ${r.committeeRecordsNew}, błędy: ${r.errors.length}`,
      };
    }
    case "all": {
      const r = await runScheduledIngestion({ trigger: "manual" });
      return { busy: r.status === "busy", text: r.status === "ran" ? `import zakończony w ${Math.round(r.summary.durationMs / 1000)} s` : "" };
    }
  }
}

/** Ponowienie pojedynczego importu ze strony Stan danych (tylko ADMIN; blokady doradcze jak w harmonogramie). */
export async function runImport(_prev: RunImportState, form: FormData): Promise<RunImportState> {
  void _prev;
  await requireAdmin();
  const parsed = jobSchema.safeParse(form.get("job"));
  if (!parsed.success) return { status: "error", message: "Nieznany import." };
  const job = parsed.data;

  const started = await startInBackground(() => runJob(job), (p) => after(() => p));
  revalidatePath("/panel-admina/stan-danych");
  if (started.state === "running") return { job, status: "running", message: "Import trwa w tle — strona odświeży się sama." };
  if (started.state === "failed") return { job, status: "error", message: `Import nie powiódł się: ${started.error}` };
  if (started.result.busy) return { job, status: "busy", message: "Ten import już trwa — spróbuj za chwilę." };
  return { job, status: "done", message: `Gotowe — ${started.result.text}.` };
}
