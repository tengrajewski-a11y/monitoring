import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getAttachmentForViewer } from "@/lib/journal/queries";
import { IMAGE_TYPES, readStoredFile, sanitizeFileName } from "@/lib/uploads";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * Zdjęcie z dziennika agencji. Plik nie jest dostępny statycznie — każde
 * żądanie sprawdza sesję (konto aktywne, rola) i widoczność wpisu dla
 * użytkownika (klient: tylko wpisy udostępnione jemu). Spoza zakresu → 404.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ ok: false, error: "Brak autoryzacji." }, { status: 401, headers: NO_STORE });

  const { id } = await params;
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) {
    return NextResponse.json({ ok: false, error: "Nie znaleziono." }, { status: 404, headers: NO_STORE });
  }
  const attachment = await getAttachmentForViewer(user, id);
  // Typ MIME tylko z białej listy (w bazie i tak jest typ z sygnatury pliku).
  if (!attachment || !(attachment.mimeType in IMAGE_TYPES)) {
    return NextResponse.json({ ok: false, error: "Nie znaleziono." }, { status: 404, headers: NO_STORE });
  }
  const data = await readStoredFile(attachment.storagePath);
  if (!data) return NextResponse.json({ ok: false, error: "Plik niedostępny." }, { status: 404, headers: NO_STORE });

  const download = new URL(request.url).searchParams.get("pobierz") === "1";
  const name = sanitizeFileName(attachment.originalName) || "zdjecie";
  const asciiName = name.replace(/[^\x20-\x7e]/g, "_");
  return new NextResponse(new Uint8Array(data), {
    status: 200,
    headers: {
      "Content-Type": attachment.mimeType,
      "Content-Length": String(data.byteLength),
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      // Prywatne dane — tylko pamięć przeglądarki zalogowanego użytkownika.
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  });
}
