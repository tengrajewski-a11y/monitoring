/**
 * Walidacja plików audio przed wysłaniem do OpenAI Whisper API
 * (rozszerzenie, typ MIME, rozmiar oraz sygnatura pliku — „magic bytes”).
 */

export const AUDIO_MAX_BYTES = 25 * 1024 * 1024; // limit Whisper API

/** Rozszerzenia akceptowane przez Whisper API. */
export const AUDIO_EXTENSIONS = ["flac", "m4a", "mp3", "mp4", "mpeg", "mpga", "oga", "ogg", "wav", "webm"] as const;

const ALLOWED_MIME = new Set([
  "audio/flac",
  "audio/x-flac",
  "audio/m4a",
  "audio/x-m4a",
  "audio/mp4",
  "audio/aac",
  "audio/mpeg",
  "audio/mp3",
  "audio/mpga",
  "audio/ogg",
  "audio/opus",
  "audio/wav",
  "audio/x-wav",
  "audio/wave",
  "audio/vnd.wave",
  "audio/webm",
  "video/mp4",
  "video/mpeg",
  "video/webm",
  "video/ogg",
  "application/ogg",
  // Część przeglądarek/systemów nie rozpoznaje typu — wtedy decyduje rozszerzenie + sygnatura.
  "application/octet-stream",
  "",
]);

export type AudioCheck = { ok: true; extension: string } | { ok: false; error: string };

function hasPrefix(head: Uint8Array, bytes: number[], offset = 0): boolean {
  if (head.length < offset + bytes.length) return false;
  return bytes.every((b, i) => head[offset + i] === b);
}

/** Rozpoznaje kontener audio/wideo po pierwszych bajtach pliku. */
export function sniffAudioContainer(head: Uint8Array): string | null {
  if (hasPrefix(head, [0x49, 0x44, 0x33])) return "mp3"; // "ID3"
  if (head.length >= 2 && head[0] === 0xff && (head[1] & 0xe0) === 0xe0) return "mpeg"; // ramka MPEG audio / ADTS
  if (hasPrefix(head, [0x52, 0x49, 0x46, 0x46]) && hasPrefix(head, [0x57, 0x41, 0x56, 0x45], 8)) return "wav"; // RIFF....WAVE
  if (hasPrefix(head, [0x4f, 0x67, 0x67, 0x53])) return "ogg"; // "OggS"
  if (hasPrefix(head, [0x66, 0x4c, 0x61, 0x43])) return "flac"; // "fLaC"
  if (hasPrefix(head, [0x66, 0x74, 0x79, 0x70], 4)) return "mp4"; // ....ftyp (mp4/m4a)
  if (hasPrefix(head, [0x1a, 0x45, 0xdf, 0xa3])) return "webm"; // EBML (webm/mkv)
  if (hasPrefix(head, [0x00, 0x00, 0x01, 0xba]) || hasPrefix(head, [0x00, 0x00, 0x01, 0xb3])) return "mpeg"; // MPEG-PS
  return null;
}

export function validateAudioUpload(file: { name: string; type: string; size: number }, head: Uint8Array): AudioCheck {
  if (file.size <= 0) return { ok: false, error: "Wybierz plik audio do transkrypcji." };
  if (file.size > AUDIO_MAX_BYTES) {
    return {
      ok: false,
      error: `Plik jest za duży (${(file.size / 1024 / 1024).toFixed(1)} MB). Whisper API przyjmuje maksymalnie 25 MB — podziel nagranie na krótsze fragmenty i wgraj je po kolei.`,
    };
  }

  const name = file.name.toLowerCase();
  const extension = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1) : "";
  if (!(AUDIO_EXTENSIONS as readonly string[]).includes(extension)) {
    return {
      ok: false,
      error: `Nieobsługiwany format pliku. Dozwolone: ${AUDIO_EXTENSIONS.join(", ")}.`,
    };
  }

  const mime = file.type.toLowerCase().split(";")[0].trim();
  if (!ALLOWED_MIME.has(mime)) {
    return { ok: false, error: `Nieobsługiwany typ pliku (${mime}). Wgraj nagranie audio.` };
  }

  if (!sniffAudioContainer(head)) {
    return { ok: false, error: "Plik nie wygląda na nagranie audio/wideo (nierozpoznana zawartość)." };
  }

  return { ok: true, extension };
}
