/**
 * Przechowywanie załączników (zdjęć) dziennika agencji na lokalnym dysku.
 *
 *  - Katalog: `UPLOADS_DIR` (domyślnie `./uploads` względem katalogu roboczego
 *    serwera; aplikacja desktopowa ustawia `<userData>/uploads`). Na VPS warto
 *    wskazać trwały katalog poza wydaniem, np. `/var/lib/omnitoring/uploads`.
 *  - Nazwy plików generuje serwer (`journal/RRRR/MM/<losowe>.ext`) — nazwa od
 *    użytkownika trafia tylko do bazy (`originalName`), nigdy do ścieżki.
 *  - Walidacja: rozmiar, deklarowany typ MIME ORAZ sygnatura pliku („magic
 *    bytes”); typ zapisany w bazie wynika z sygnatury, nie z deklaracji klienta.
 *  - Pliki nie są serwowane statycznie — tylko przez Route Handler
 *    `/api/zalaczniki/[id]`, który sprawdza sesję i widoczność wpisu.
 *  - Komentarze `turbopackIgnore` — ścieżki są dynamiczne (katalog z env); bez nich
 *    Next śledziłby cały projekt do wyniku `standalone` (aplikacja desktopowa).
 */
import { randomBytes } from "node:crypto";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

export const IMAGE_MAX_BYTES = 10 * 1024 * 1024;
/** Maks. łączny rozmiar zdjęć w jednym zapisie formularza (limit Server Actions to 30 MB). */
export const IMAGES_MAX_TOTAL_BYTES = 25 * 1024 * 1024;
export const IMAGES_MAX_PER_ENTRY = 12;
export const IMAGES_MAX_PER_UPLOAD = 8;

export const IMAGE_TYPES = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
} as const;

export type ImageMime = keyof typeof IMAGE_TYPES;

const ALLOWED_EXTENSIONS = new Set(["jpg", "jpeg", "jfif", "png", "webp", "gif"]);

function hasPrefix(head: Uint8Array, bytes: number[], offset = 0): boolean {
  if (head.length < offset + bytes.length) return false;
  return bytes.every((b, i) => head[offset + i] === b);
}

/** Rozpoznaje format obrazu po pierwszych bajtach (min. 12). */
export function sniffImage(head: Uint8Array): ImageMime | null {
  if (hasPrefix(head, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (hasPrefix(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (hasPrefix(head, [0x47, 0x49, 0x46, 0x38]) && (head[4] === 0x37 || head[4] === 0x39) && head[5] === 0x61) {
    return "image/gif";
  }
  if (hasPrefix(head, [0x52, 0x49, 0x46, 0x46]) && hasPrefix(head, [0x57, 0x45, 0x42, 0x50], 8)) return "image/webp";
  return null;
}

export type ImageCheck = { ok: true; mime: ImageMime; extension: string } | { ok: false; error: string };

/** Walidacja zdjęcia: rozmiar, rozszerzenie, deklarowany MIME i sygnatura. */
export function validateImageUpload(file: { name: string; type: string; size: number }, head: Uint8Array): ImageCheck {
  const label = file.name ? `„${file.name.slice(0, 80)}”` : "Plik";
  if (file.size <= 0) return { ok: false, error: `${label} jest pusty.` };
  if (file.size > IMAGE_MAX_BYTES) {
    return {
      ok: false,
      error: `${label} jest za duży (${(file.size / 1024 / 1024).toFixed(1)} MB, maks. ${IMAGE_MAX_BYTES / 1024 / 1024} MB).`,
    };
  }
  const name = file.name.toLowerCase();
  const extension = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1) : "";
  if (extension && !ALLOWED_EXTENSIONS.has(extension)) {
    return { ok: false, error: `${label}: nieobsługiwany format. Dozwolone: JPG, PNG, WebP, GIF.` };
  }
  const declared = file.type.toLowerCase().split(";")[0].trim();
  if (declared && declared !== "application/octet-stream" && !(declared in IMAGE_TYPES)) {
    return { ok: false, error: `${label}: nieobsługiwany typ (${declared}). Dozwolone: JPG, PNG, WebP, GIF.` };
  }
  const mime = sniffImage(head);
  if (!mime) return { ok: false, error: `${label} nie wygląda na zdjęcie JPG/PNG/WebP/GIF.` };
  return { ok: true, mime, extension: IMAGE_TYPES[mime] };
}

/** Katalog załączników (bezwzględny). */
export function uploadsDir(env: Record<string, string | undefined> = process.env): string {
  const configured = env.UPLOADS_DIR?.trim();
  return path.resolve(/*turbopackIgnore: true*/ configured || path.join(process.cwd(), "uploads"));
}

const STORAGE_PATH_RE = /^journal\/\d{4}\/\d{2}\/[a-f0-9]{32}\.(jpg|png|webp|gif)$/;

/** Ścieżka względna → bezwzględna; odrzuca wszystko poza wzorcem generowanym przez serwer. */
export function resolveStoragePath(storagePath: string, root = uploadsDir()): string | null {
  if (!STORAGE_PATH_RE.test(storagePath)) return null;
  const full = path.resolve(/*turbopackIgnore: true*/ root, storagePath);
  const rel = path.relative(root, full);
  if (rel.startsWith("..") || path.isAbsolute(rel)) return null;
  return full;
}

export function newStoragePath(extension: string, now = new Date()): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  return `journal/${y}/${m}/${randomBytes(16).toString("hex")}.${extension}`;
}

export type StoredImage = { storagePath: string; originalName: string; mimeType: ImageMime; size: number };

/** Zapisuje zweryfikowany plik na dysku. */
export async function storeImage(
  data: Uint8Array,
  meta: { name: string; mime: ImageMime; extension: string },
  root = uploadsDir(),
): Promise<StoredImage> {
  const storagePath = newStoragePath(meta.extension);
  const full = resolveStoragePath(storagePath, root);
  if (!full) throw new Error("Nieprawidłowa ścieżka załącznika.");
  await mkdir(/*turbopackIgnore: true*/ path.dirname(full), { recursive: true });
  await writeFile(/*turbopackIgnore: true*/ full, data, { flag: "wx", mode: 0o640 });
  return {
    storagePath,
    originalName: sanitizeFileName(meta.name) || `zdjecie.${meta.extension}`,
    mimeType: meta.mime,
    size: data.byteLength,
  };
}

export async function readStoredFile(storagePath: string, root = uploadsDir()): Promise<Buffer | null> {
  const full = resolveStoragePath(storagePath, root);
  if (!full) return null;
  try {
    const info = await stat(/*turbopackIgnore: true*/ full);
    if (!info.isFile()) return null;
    return await readFile(/*turbopackIgnore: true*/ full);
  } catch {
    return null;
  }
}

/** Usuwa plik (brak pliku nie jest błędem). */
export async function deleteStoredFile(storagePath: string, root = uploadsDir()): Promise<void> {
  const full = resolveStoragePath(storagePath, root);
  if (!full) return;
  await rm(/*turbopackIgnore: true*/ full, { force: true });
}

/** Nazwa do wyświetlenia / Content-Disposition — bez ścieżek i znaków sterujących. */
export function sanitizeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  return base
    .replace(/[\u0000-\u001f\u007f"<>|*?:]/g, "")
    .trim()
    .slice(0, 120);
}
