/**
 * Natychmiastowa aktualizacja indeksu wyszukiwania po zapisie w dzienniku
 * (wpis / interesariusz / proces). Nigdy nie rzuca — zapis jest ważniejszy niż
 * świeżość indeksu; pełna synchronizacja i tak następuje w `indexPending()`
 * (adaptery w src/lib/search/adapters/journal.ts) po każdym imporcie danych.
 */
import type { PrismaClient } from "../../generated/prisma/client";
import { prisma as defaultDb } from "../db";
import {
  JOURNAL_KIND,
  PROCESS_KIND,
  STAKEHOLDER_KIND,
  loadJournalDocument,
  loadProcessDocument,
  loadStakeholderDocument,
} from "../search/adapters/journal";
import { indexDocument, removeDocument } from "../search/indexer";

export type JournalSearchKind = typeof JOURNAL_KIND | typeof STAKEHOLDER_KIND | typeof PROCESS_KIND;

const LOADERS = {
  [JOURNAL_KIND]: loadJournalDocument,
  [STAKEHOLDER_KIND]: loadStakeholderDocument,
  [PROCESS_KIND]: loadProcessDocument,
} as const;

export async function syncSearchRecord(
  kind: JournalSearchKind,
  id: string,
  db: PrismaClient = defaultDb,
): Promise<"indexed" | "removed" | "error"> {
  try {
    const doc = await LOADERS[kind](db, id);
    if (doc) {
      await indexDocument(doc, { db });
      return "indexed";
    }
    await removeDocument(kind, id, { db });
    return "removed";
  } catch (err) {
    console.warn(`[search] Nie udało się zaktualizować indeksu (${kind}/${id}):`, err instanceof Error ? err.message : err);
    return "error";
  }
}
