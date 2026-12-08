import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  IMAGE_MAX_BYTES,
  deleteStoredFile,
  readStoredFile,
  resolveStoragePath,
  sanitizeFileName,
  sniffImage,
  storeImage,
  uploadsDir,
  validateImageUpload,
} from "./uploads";

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const GIF = new TextEncoder().encode("GIF89a......");
const WEBP = new Uint8Array([...new TextEncoder().encode("RIFF"), 1, 2, 3, 4, ...new TextEncoder().encode("WEBPVP8 ")]);
const HTML = new TextEncoder().encode("<html><script>alert(1)</script>");
const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg">');

describe("walidacja zdjęć dziennika", () => {
  it("rozpoznaje formaty po sygnaturze", () => {
    expect(sniffImage(JPEG)).toBe("image/jpeg");
    expect(sniffImage(PNG)).toBe("image/png");
    expect(sniffImage(GIF)).toBe("image/gif");
    expect(sniffImage(WEBP)).toBe("image/webp");
    expect(sniffImage(HTML)).toBeNull();
    expect(sniffImage(SVG)).toBeNull();
  });

  it("przyjmuje poprawne zdjęcie; typ z sygnatury, nie z deklaracji", () => {
    expect(validateImageUpload({ name: "foto.jpg", type: "image/jpeg", size: 1000 }, JPEG)).toEqual({
      ok: true,
      mime: "image/jpeg",
      extension: "jpg",
    });
    // Telefon zadeklarował zły typ, ale plik to PNG — zapisujemy jako PNG.
    expect(validateImageUpload({ name: "IMG_1.png", type: "application/octet-stream", size: 10 }, PNG)).toMatchObject({
      ok: true,
      mime: "image/png",
    });
  });

  it("odrzuca HTML/SVG udające zdjęcie, zły typ, rozszerzenie i rozmiar", () => {
    expect(validateImageUpload({ name: "x.jpg", type: "image/jpeg", size: 100 }, HTML).ok).toBe(false);
    expect(validateImageUpload({ name: "x.svg", type: "image/svg+xml", size: 100 }, SVG).ok).toBe(false);
    expect(validateImageUpload({ name: "x.png", type: "text/html", size: 100 }, PNG).ok).toBe(false);
    expect(validateImageUpload({ name: "x.exe", type: "image/png", size: 100 }, PNG).ok).toBe(false);
    expect(validateImageUpload({ name: "x.png", type: "image/png", size: IMAGE_MAX_BYTES + 1 }, PNG).ok).toBe(false);
    expect(validateImageUpload({ name: "x.png", type: "image/png", size: 0 }, PNG).ok).toBe(false);
  });
});

describe("magazyn plików", () => {
  let root = "";
  afterAll(async () => {
    if (root) await rm(root, { recursive: true, force: true });
  });

  it("UPLOADS_DIR z env albo ./uploads", () => {
    expect(uploadsDir({ UPLOADS_DIR: "/srv/omni/uploads" })).toBe(path.resolve("/srv/omni/uploads"));
    expect(uploadsDir({})).toBe(path.resolve(process.cwd(), "uploads"));
  });

  it("odrzuca ścieżki spoza wzorca (path traversal)", () => {
    expect(resolveStoragePath("../../etc/passwd", "/tmp/u")).toBeNull();
    expect(resolveStoragePath("journal/2026/12/../../../x.jpg", "/tmp/u")).toBeNull();
    expect(resolveStoragePath("/etc/passwd", "/tmp/u")).toBeNull();
    expect(resolveStoragePath(`journal/2026/12/${"a".repeat(32)}.jpg`, "/tmp/u")).toBe(
      path.resolve("/tmp/u", `journal/2026/12/${"a".repeat(32)}.jpg`),
    );
  });

  it("zapis, odczyt i usunięcie z losową nazwą", async () => {
    root = await mkdtemp(path.join(os.tmpdir(), "omni-uploads-"));
    const stored = await storeImage(JPEG, { name: "../../tajne/<zdjęcie>.jpg", mime: "image/jpeg", extension: "jpg" }, root);
    expect(stored.storagePath).toMatch(/^journal\/\d{4}\/\d{2}\/[a-f0-9]{32}\.jpg$/);
    expect(stored.originalName).toBe("zdjęcie.jpg");
    expect(new Uint8Array(await readFile(path.join(root, stored.storagePath)))).toEqual(JPEG);
    expect(new Uint8Array((await readStoredFile(stored.storagePath, root))!)).toEqual(JPEG);
    await deleteStoredFile(stored.storagePath, root);
    expect(await readStoredFile(stored.storagePath, root)).toBeNull();
  });

  it("czyści nazwy plików", () => {
    expect(sanitizeFileName('C:\\Users\\a\\"zły"\u0000.png')).toBe("zły.png");
  });
});
