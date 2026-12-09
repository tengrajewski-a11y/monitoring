/**
 * Zapis dziennika agencji (wpisy + zdjęcia, interesariusze, procesy i kamienie
 * milowe). Wywoływane z Server Actions PO sprawdzeniu roli (requireStaff) —
 * tu nie ma sprawdzania uprawnień, jest za to walidacja referencji: id z
 * formularza, które nie istnieją w bazie, są pomijane (sfałszowany formularz
 * nie utworzy powiązania z nieistniejącym rekordem ani nie spowoduje błędu 500).
 */
import type { PrismaClient } from "../../generated/prisma/client";
import { prisma as defaultDb } from "../db";
import {
  IMAGES_MAX_PER_ENTRY,
  IMAGES_MAX_PER_UPLOAD,
  IMAGES_MAX_TOTAL_BYTES,
  deleteStoredFile,
  storeImage,
  validateImageUpload,
  type StoredImage,
} from "../uploads";
import type { JournalEntryInput, MilestoneInput, ProcessInput, StakeholderInput } from "./forms";

export type MutationResult = { ok: true; id: string; warning?: string } | { ok: false; error: string };

type Db = PrismaClient;

/** Pliki z formularza (File z FormData; w testach — dowolny obiekt o tym kształcie). */
export type UploadFile = { name: string; type: string; size: number; arrayBuffer(): Promise<ArrayBuffer> };

export function isUploadFile(v: unknown): v is UploadFile {
  return (
    typeof v === "object" &&
    v !== null &&
    typeof (v as UploadFile).arrayBuffer === "function" &&
    typeof (v as UploadFile).size === "number" &&
    (v as UploadFile).size > 0
  );
}

async function existing(
  db: Db,
  refs: {
    domainIds?: string[];
    clientIds?: string[];
    mpIds?: string[];
    stakeholderIds?: string[];
    itemIds?: string[];
    processIds?: string[];
  },
) {
  const pick = async (ids: string[] | undefined, find: (ids: string[]) => Promise<{ id: string }[]>) =>
    ids && ids.length ? (await find(ids)).map((r) => ({ id: r.id })) : [];
  const [domains, clients, mps, stakeholders, items, processes] = await Promise.all([
    pick(refs.domainIds, (ids) => db.domain.findMany({ where: { id: { in: ids } }, select: { id: true } })),
    pick(refs.clientIds, (ids) => db.client.findMany({ where: { id: { in: ids } }, select: { id: true } })),
    pick(refs.mpIds, (ids) => db.mp.findMany({ where: { id: { in: ids } }, select: { id: true } })),
    pick(refs.stakeholderIds, (ids) => db.stakeholder.findMany({ where: { id: { in: ids } }, select: { id: true } })),
    pick(refs.itemIds, (ids) => db.monitoringItem.findMany({ where: { id: { in: ids } }, select: { id: true } })),
    pick(refs.processIds, (ids) => db.trackedProcess.findMany({ where: { id: { in: ids } }, select: { id: true } })),
  ]);
  return { domains, clients, mps, stakeholders, items, processes };
}

// ─── Zdjęcia ────────────────────────────────────────────────────────────────

type CheckedImage = { data: Uint8Array; name: string; mime: StoredImage["mimeType"]; extension: string };

/** Walidacja wszystkich plików przed zapisem czegokolwiek (wszystko albo nic). */
export async function checkImages(
  files: UploadFile[],
  alreadyAttached = 0,
): Promise<{ ok: true; images: CheckedImage[] } | { ok: false; error: string }> {
  if (files.length > IMAGES_MAX_PER_UPLOAD) {
    return { ok: false, error: `Jednorazowo można dodać najwyżej ${IMAGES_MAX_PER_UPLOAD} zdjęć.` };
  }
  if (alreadyAttached + files.length > IMAGES_MAX_PER_ENTRY) {
    return { ok: false, error: `Wpis może mieć najwyżej ${IMAGES_MAX_PER_ENTRY} zdjęć.` };
  }
  const total = files.reduce((sum, f) => sum + f.size, 0);
  if (total > IMAGES_MAX_TOTAL_BYTES) {
    return {
      ok: false,
      error: `Zdjęcia są łącznie za duże (${(total / 1024 / 1024).toFixed(1)} MB, maks. ${IMAGES_MAX_TOTAL_BYTES / 1024 / 1024} MB) — dodaj je w kilku turach.`,
    };
  }
  const images: CheckedImage[] = [];
  for (const file of files) {
    const data = new Uint8Array(await file.arrayBuffer());
    // Rozmiar z faktycznych bajtów (deklaracja `size` mogłaby być fałszywa).
    const check = validateImageUpload({ name: file.name, type: file.type, size: data.byteLength }, data.subarray(0, 16));
    if (!check.ok) return { ok: false, error: check.error };
    images.push({ data, name: file.name, mime: check.mime, extension: check.extension });
  }
  return { ok: true, images };
}

async function storeAll(images: CheckedImage[], uploadsRoot?: string): Promise<StoredImage[]> {
  const stored: StoredImage[] = [];
  try {
    for (const img of images) stored.push(await storeImage(img.data, img, uploadsRoot));
    return stored;
  } catch (err) {
    await Promise.all(stored.map((s) => deleteStoredFile(s.storagePath, uploadsRoot)));
    throw err;
  }
}

export type WriteOptions = { db?: Db; uploadsRoot?: string };

// ─── Wpisy dziennika ────────────────────────────────────────────────────────

export async function createJournalEntry(
  authorId: string | null,
  input: JournalEntryInput,
  files: UploadFile[] = [],
  options: WriteOptions = {},
): Promise<MutationResult> {
  const db = options.db ?? defaultDb;
  const checked = await checkImages(files);
  if (!checked.ok) return checked;
  const refs = await existing(db, input);
  const stored = await storeAll(checked.images, options.uploadsRoot);
  try {
    const author = authorId ? await db.user.findUnique({ where: { id: authorId }, select: { id: true } }) : null;
    const entry = await db.journalEntry.create({
      data: {
        type: input.type,
        title: input.title,
        body: input.body,
        occurredAt: input.occurredAt,
        place: input.place,
        links: input.links,
        tags: input.tags,
        visibility: input.visibility,
        authorId: author?.id ?? null,
        domains: { connect: refs.domains },
        clients: { connect: refs.clients },
        mps: { connect: refs.mps },
        stakeholders: { connect: refs.stakeholders },
        items: { connect: refs.items },
        processes: { connect: refs.processes },
        attachments: { create: stored },
      },
      select: { id: true },
    });
    return { ok: true, id: entry.id };
  } catch (err) {
    await Promise.all(stored.map((s) => deleteStoredFile(s.storagePath, options.uploadsRoot)));
    throw err;
  }
}

export async function updateJournalEntry(
  id: string,
  input: JournalEntryInput,
  files: UploadFile[] = [],
  options: WriteOptions = {},
): Promise<MutationResult> {
  const db = options.db ?? defaultDb;
  const current = await db.journalEntry.findUnique({
    where: { id },
    select: { id: true, _count: { select: { attachments: true } } },
  });
  if (!current) return { ok: false, error: "Nie znaleziono wpisu." };
  const checked = await checkImages(files, current._count.attachments);
  if (!checked.ok) return checked;
  const refs = await existing(db, input);
  const stored = await storeAll(checked.images, options.uploadsRoot);
  try {
    await db.journalEntry.update({
      where: { id },
      data: {
        type: input.type,
        title: input.title,
        body: input.body,
        occurredAt: input.occurredAt,
        place: input.place,
        links: input.links,
        tags: input.tags,
        visibility: input.visibility,
        domains: { set: refs.domains },
        clients: { set: refs.clients },
        mps: { set: refs.mps },
        stakeholders: { set: refs.stakeholders },
        items: { set: refs.items },
        processes: { set: refs.processes },
        attachments: { create: stored },
      },
    });
    return { ok: true, id };
  } catch (err) {
    await Promise.all(stored.map((s) => deleteStoredFile(s.storagePath, options.uploadsRoot)));
    throw err;
  }
}

export async function deleteJournalEntry(id: string, options: WriteOptions = {}): Promise<MutationResult> {
  const db = options.db ?? defaultDb;
  const entry = await db.journalEntry.findUnique({
    where: { id },
    select: { id: true, attachments: { select: { storagePath: true } } },
  });
  if (!entry) return { ok: false, error: "Nie znaleziono wpisu." };
  await db.journalEntry.delete({ where: { id } });
  await Promise.all(entry.attachments.map((a) => deleteStoredFile(a.storagePath, options.uploadsRoot)));
  return { ok: true, id };
}

/** Usuwa jedno zdjęcie; zwraca id wpisu (do odświeżenia strony/indeksu). */
export async function deleteAttachment(attachmentId: string, options: WriteOptions = {}): Promise<MutationResult> {
  const db = options.db ?? defaultDb;
  const att = await db.journalAttachment.findUnique({
    where: { id: attachmentId },
    select: { id: true, entryId: true, storagePath: true },
  });
  if (!att) return { ok: false, error: "Nie znaleziono załącznika." };
  await db.journalAttachment.delete({ where: { id: att.id } });
  await deleteStoredFile(att.storagePath, options.uploadsRoot);
  return { ok: true, id: att.entryId };
}

// ─── Interesariusze ─────────────────────────────────────────────────────────

function stakeholderData(input: StakeholderInput) {
  return {
    type: input.type,
    name: input.name,
    role: input.role,
    organization: input.organization,
    email: input.email,
    phone: input.phone,
    website: input.website,
    notes: input.notes,
    visibility: input.visibility,
    active: input.active,
  };
}

async function existingMp(db: Db, mpId: string | null): Promise<string | null> {
  if (!mpId) return null;
  return (await db.mp.findUnique({ where: { id: mpId }, select: { id: true } }))?.id ?? null;
}

export async function createStakeholder(input: StakeholderInput, options: WriteOptions = {}): Promise<MutationResult> {
  const db = options.db ?? defaultDb;
  const refs = await existing(db, input);
  const duplicate = await db.stakeholder.findFirst({
    where: { name: { equals: input.name, mode: "insensitive" }, type: input.type },
    select: { id: true },
  });
  const row = await db.stakeholder.create({
    data: {
      ...stakeholderData(input),
      mpId: await existingMp(db, input.mpId),
      domains: { connect: refs.domains },
      clients: { connect: refs.clients },
    },
    select: { id: true },
  });
  return {
    ok: true,
    id: row.id,
    warning: duplicate ? "Uwaga: interesariusz o tej nazwie i typie już istniał — sprawdź, czy to nie duplikat." : undefined,
  };
}

export async function updateStakeholder(
  id: string,
  input: StakeholderInput,
  options: WriteOptions = {},
): Promise<MutationResult> {
  const db = options.db ?? defaultDb;
  if (!(await db.stakeholder.findUnique({ where: { id }, select: { id: true } }))) {
    return { ok: false, error: "Nie znaleziono interesariusza." };
  }
  const refs = await existing(db, input);
  await db.stakeholder.update({
    where: { id },
    data: {
      ...stakeholderData(input),
      mpId: await existingMp(db, input.mpId),
      domains: { set: refs.domains },
      clients: { set: refs.clients },
    },
  });
  return { ok: true, id };
}

export async function deleteStakeholder(id: string, options: WriteOptions = {}): Promise<MutationResult> {
  const db = options.db ?? defaultDb;
  const deleted = await db.stakeholder.deleteMany({ where: { id } });
  return deleted.count ? { ok: true, id } : { ok: false, error: "Nie znaleziono interesariusza." };
}

// ─── Procesy i kamienie milowe ──────────────────────────────────────────────

function processData(input: ProcessInput) {
  return {
    title: input.title,
    description: input.description,
    region: input.region,
    status: input.status,
    startDate: input.startDate,
    endDate: input.endDate,
    tags: input.tags,
    visibility: input.visibility,
  };
}

export async function createProcess(input: ProcessInput, options: WriteOptions = {}): Promise<MutationResult> {
  const db = options.db ?? defaultDb;
  const refs = await existing(db, input);
  const row = await db.trackedProcess.create({
    data: {
      ...processData(input),
      domains: { connect: refs.domains },
      clients: { connect: refs.clients },
      stakeholders: { connect: refs.stakeholders },
      items: { connect: refs.items },
    },
    select: { id: true },
  });
  return { ok: true, id: row.id };
}

export async function updateProcess(id: string, input: ProcessInput, options: WriteOptions = {}): Promise<MutationResult> {
  const db = options.db ?? defaultDb;
  if (!(await db.trackedProcess.findUnique({ where: { id }, select: { id: true } }))) {
    return { ok: false, error: "Nie znaleziono procesu." };
  }
  const refs = await existing(db, input);
  await db.trackedProcess.update({
    where: { id },
    data: {
      ...processData(input),
      domains: { set: refs.domains },
      clients: { set: refs.clients },
      stakeholders: { set: refs.stakeholders },
      items: { set: refs.items },
    },
  });
  return { ok: true, id };
}

export async function deleteProcess(id: string, options: WriteOptions = {}): Promise<MutationResult> {
  const db = options.db ?? defaultDb;
  const deleted = await db.trackedProcess.deleteMany({ where: { id } });
  return deleted.count ? { ok: true, id } : { ok: false, error: "Nie znaleziono procesu." };
}

async function existingItem(db: Db, itemId: string | null): Promise<string | null> {
  if (!itemId) return null;
  return (await db.monitoringItem.findUnique({ where: { id: itemId }, select: { id: true } }))?.id ?? null;
}

export async function addMilestone(
  processId: string,
  input: MilestoneInput,
  options: WriteOptions = {},
): Promise<MutationResult> {
  const db = options.db ?? defaultDb;
  if (!(await db.trackedProcess.findUnique({ where: { id: processId }, select: { id: true } }))) {
    return { ok: false, error: "Nie znaleziono procesu." };
  }
  const row = await db.processMilestone.create({
    data: { ...input, itemId: await existingItem(db, input.itemId), processId },
    select: { id: true },
  });
  await db.trackedProcess.update({ where: { id: processId }, data: { updatedAt: new Date() } });
  return { ok: true, id: row.id };
}

/** Aktualizacja kamienia — tylko w obrębie wskazanego procesu (ochrona przed podmianą id). */
export async function updateMilestone(
  processId: string,
  milestoneId: string,
  input: MilestoneInput,
  options: WriteOptions = {},
): Promise<MutationResult> {
  const db = options.db ?? defaultDb;
  const updated = await db.processMilestone.updateMany({
    where: { id: milestoneId, processId },
    data: { ...input, itemId: await existingItem(db, input.itemId) },
  });
  return updated.count ? { ok: true, id: milestoneId } : { ok: false, error: "Nie znaleziono kamienia milowego." };
}

export async function deleteMilestone(
  processId: string,
  milestoneId: string,
  options: WriteOptions = {},
): Promise<MutationResult> {
  const db = options.db ?? defaultDb;
  const deleted = await db.processMilestone.deleteMany({ where: { id: milestoneId, processId } });
  return deleted.count ? { ok: true, id: milestoneId } : { ok: false, error: "Nie znaleziono kamienia milowego." };
}
