/**
 * Parsowanie formularzy dziennika (FormData → zweryfikowane dane). Czyste funkcje —
 * wspólne dla Server Actions i testów. Dane z formularza są niezaufane: każde pole
 * ma limit długości, identyfikatory są tylko formatem (istnienie sprawdza warstwa zapisu).
 */
import { z } from "zod";
import type {
  JournalEntryType,
  MilestoneStatus,
  RecordVisibility,
  StakeholderType,
  TrackedProcessStatus,
} from "../../generated/prisma/enums";
import {
  JOURNAL_TYPES,
  MILESTONE_STATUSES,
  PROCESS_STATUSES,
  STAKEHOLDER_TYPES,
} from "./labels";
import {
  BODY_MAX,
  TITLE_MAX,
  deriveTitle,
  normalizeUrl,
  parseLinks,
  parseTags,
  parseWarsawDate,
  parseWarsawDateTime,
} from "./text";

type Form = Pick<FormData, "get" | "getAll">;

const MAX_REFS = 50;
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

function str(form: Form, name: string): string {
  const v = form.get(name);
  return typeof v === "string" ? v : "";
}

/** Lista identyfikatorów z wielu pól o tej samej nazwie (lub listy po przecinku). */
export function ids(form: Form, name: string): string[] {
  const out: string[] = [];
  for (const v of form.getAll(name)) {
    if (typeof v !== "string") continue;
    for (const part of v.split(",")) {
      const id = part.trim();
      if (ID_RE.test(id) && !out.includes(id)) out.push(id);
    }
  }
  return out.slice(0, MAX_REFS);
}

/**
 * Identyfikatory pozycji monitoringu z linków aplikacji („…/monitoring/<id>”)
 * lub samych id — pole „powiązane pozycje” przyjmuje wklejone adresy.
 */
export function itemIdsFromText(text: string): string[] {
  const out: string[] = [];
  for (const token of text.split(/[\s,]+/)) {
    const m = token.match(/\/monitoring\/([A-Za-z0-9_-]{1,64})(?:[/?#]|$)/) ?? token.match(/^([a-z0-9]{20,40})$/);
    if (m && !out.includes(m[1])) out.push(m[1]);
  }
  return out.slice(0, MAX_REFS);
}

const visibilitySchema = z.enum(["AGENCY", "SHARED"]).catch("AGENCY");

function optionalText(max: number) {
  return z
    .string()
    .trim()
    .max(max, `Tekst może mieć najwyżej ${max} znaków.`)
    .transform((v) => (v ? v : null));
}

export type FormResult<T> = { ok: true; data: T } | { ok: false; error: string };

function firstIssue(err: z.ZodError): string {
  return err.issues[0]?.message ?? "Nieprawidłowe dane formularza.";
}

// ─── Wpis dziennika ─────────────────────────────────────────────────────────

export type JournalEntryInput = {
  type: JournalEntryType;
  title: string;
  body: string | null;
  occurredAt: Date;
  place: string | null;
  links: string[];
  tags: string[];
  visibility: RecordVisibility;
  domainIds: string[];
  clientIds: string[];
  mpIds: string[];
  stakeholderIds: string[];
  itemIds: string[];
  processIds: string[];
};

const entrySchema = z.object({
  type: z.enum(JOURNAL_TYPES as [JournalEntryType, ...JournalEntryType[]]).catch("NOTATKA"),
  title: z.string().trim().max(TITLE_MAX, `Tytuł może mieć najwyżej ${TITLE_MAX} znaków.`),
  body: optionalText(BODY_MAX),
  place: optionalText(200),
  visibility: visibilitySchema,
});

/** Formularz wpisu; `now` — domyślna data (szybkie dodawanie bez daty). */
export function parseJournalEntryForm(form: Form, now = new Date()): FormResult<JournalEntryInput> {
  const parsed = entrySchema.safeParse({
    type: str(form, "type") || undefined,
    title: str(form, "title"),
    body: str(form, "body"),
    place: str(form, "place"),
    visibility: str(form, "visibility") || undefined,
  });
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const { type, body, place, visibility } = parsed.data;
  const title = parsed.data.title || deriveTitle(body ?? "");
  if (!title) return { ok: false, error: "Podaj tytuł albo treść wpisu." };

  const rawDate = str(form, "occurredAt").trim();
  const occurredAt = rawDate ? parseWarsawDateTime(rawDate) : now;
  if (!occurredAt) return { ok: false, error: "Nieprawidłowa data i godzina." };

  return {
    ok: true,
    data: {
      type,
      title: title.slice(0, TITLE_MAX),
      body,
      occurredAt,
      place,
      links: parseLinks(str(form, "links"), body ?? ""),
      tags: parseTags(str(form, "tags"), body ?? ""),
      visibility,
      domainIds: ids(form, "domainIds"),
      clientIds: ids(form, "clientIds"),
      mpIds: ids(form, "mpIds"),
      stakeholderIds: ids(form, "stakeholderIds"),
      itemIds: [...new Set([...ids(form, "itemIds"), ...itemIdsFromText(str(form, "itemLinks"))])].slice(0, MAX_REFS),
      processIds: ids(form, "processIds"),
    },
  };
}

// ─── Interesariusz ──────────────────────────────────────────────────────────

export type StakeholderInput = {
  type: StakeholderType;
  name: string;
  role: string | null;
  organization: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  notes: string | null;
  mpId: string | null;
  visibility: RecordVisibility;
  active: boolean;
  domainIds: string[];
  clientIds: string[];
};

const stakeholderSchema = z.object({
  type: z.enum(STAKEHOLDER_TYPES as [StakeholderType, ...StakeholderType[]], {
    error: "Wybierz typ interesariusza.",
  }),
  name: z.string().trim().min(2, "Nazwa musi mieć co najmniej 2 znaki.").max(200),
  role: optionalText(200),
  organization: optionalText(200),
  email: z
    .string()
    .trim()
    .max(254)
    .refine((v) => !v || z.email().safeParse(v).success, "Nieprawidłowy adres e-mail.")
    .transform((v) => (v ? v.toLowerCase() : null)),
  phone: z
    .string()
    .trim()
    .max(60)
    .refine((v) => !v || /^[+\d][\d\s()./-]{2,}$/.test(v), "Nieprawidłowy numer telefonu.")
    .transform((v) => (v ? v : null)),
  website: optionalText(2000),
  notes: optionalText(10_000),
  visibility: visibilitySchema,
});

export function parseStakeholderForm(form: Form): FormResult<StakeholderInput> {
  const parsed = stakeholderSchema.safeParse({
    type: str(form, "type"),
    name: str(form, "name"),
    role: str(form, "role"),
    organization: str(form, "organization"),
    email: str(form, "email"),
    phone: str(form, "phone"),
    website: str(form, "website"),
    notes: str(form, "notes"),
    visibility: str(form, "visibility") || undefined,
  });
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  let website: string | null = null;
  if (parsed.data.website) {
    website = normalizeUrl(/^https?:\/\//i.test(parsed.data.website) ? parsed.data.website : `https://${parsed.data.website}`);
    if (!website) return { ok: false, error: "Nieprawidłowy adres strony WWW." };
  }
  const mpId = ids(form, "mpId")[0] ?? null;
  return {
    ok: true,
    data: {
      ...parsed.data,
      website,
      mpId,
      active: str(form, "active") !== "0",
      domainIds: ids(form, "domainIds"),
      clientIds: ids(form, "clientIds"),
    },
  };
}

// ─── Proces śledzony ręcznie ────────────────────────────────────────────────

export type ProcessInput = {
  title: string;
  description: string | null;
  region: string;
  status: TrackedProcessStatus;
  startDate: Date | null;
  endDate: Date | null;
  tags: string[];
  visibility: RecordVisibility;
  domainIds: string[];
  clientIds: string[];
  stakeholderIds: string[];
  itemIds: string[];
};

const processSchema = z.object({
  title: z.string().trim().min(3, "Tytuł procesu musi mieć co najmniej 3 znaki.").max(TITLE_MAX),
  description: optionalText(BODY_MAX),
  region: z
    .string()
    .trim()
    .max(60)
    .transform((v) => v || "PL"),
  status: z.enum(PROCESS_STATUSES as [TrackedProcessStatus, ...TrackedProcessStatus[]]).catch("W_TOKU"),
  visibility: visibilitySchema,
});

function optionalDate(form: Form, name: string): { ok: true; value: Date | null } | { ok: false } {
  const raw = str(form, name).trim();
  if (!raw) return { ok: true, value: null };
  const value = parseWarsawDate(raw);
  return value ? { ok: true, value } : { ok: false };
}

export function parseProcessForm(form: Form): FormResult<ProcessInput> {
  const parsed = processSchema.safeParse({
    title: str(form, "title"),
    description: str(form, "description"),
    region: str(form, "region"),
    status: str(form, "status") || undefined,
    visibility: str(form, "visibility") || undefined,
  });
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const start = optionalDate(form, "startDate");
  const end = optionalDate(form, "endDate");
  if (!start.ok || !end.ok) return { ok: false, error: "Nieprawidłowa data." };
  if (start.value && end.value && end.value < start.value) {
    return { ok: false, error: "Data zakończenia nie może być wcześniejsza niż data rozpoczęcia." };
  }
  return {
    ok: true,
    data: {
      ...parsed.data,
      startDate: start.value,
      endDate: end.value,
      tags: parseTags(str(form, "tags")),
      domainIds: ids(form, "domainIds"),
      clientIds: ids(form, "clientIds"),
      stakeholderIds: ids(form, "stakeholderIds"),
      itemIds: [...new Set([...ids(form, "itemIds"), ...itemIdsFromText(str(form, "itemLinks"))])].slice(0, MAX_REFS),
    },
  };
}

export type MilestoneInput = {
  title: string;
  description: string | null;
  plannedDate: Date | null;
  actualDate: Date | null;
  status: MilestoneStatus;
  itemId: string | null;
};

const milestoneSchema = z.object({
  title: z.string().trim().min(2, "Podaj nazwę kamienia milowego.").max(TITLE_MAX),
  description: optionalText(2000),
  status: z.enum(MILESTONE_STATUSES as [MilestoneStatus, ...MilestoneStatus[]]).catch("PLANOWANY"),
});

export function parseMilestoneForm(form: Form): FormResult<MilestoneInput> {
  const parsed = milestoneSchema.safeParse({
    title: str(form, "title"),
    description: str(form, "description"),
    status: str(form, "status") || undefined,
  });
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const planned = optionalDate(form, "plannedDate");
  const actual = optionalDate(form, "actualDate");
  if (!planned.ok || !actual.ok) return { ok: false, error: "Nieprawidłowa data." };
  if (!planned.value && !actual.value) return { ok: false, error: "Podaj datę planowaną lub faktyczną." };
  // Data faktyczna bez statusu → zrealizowany (najczęstszy przypadek przy szybkim wpisie).
  const status = actual.value && parsed.data.status === "PLANOWANY" ? "ZREALIZOWANY" : parsed.data.status;
  return {
    ok: true,
    data: {
      ...parsed.data,
      status,
      plannedDate: planned.value,
      actualDate: actual.value,
      itemId: itemIdsFromText(str(form, "itemLink"))[0] ?? null,
    },
  };
}
