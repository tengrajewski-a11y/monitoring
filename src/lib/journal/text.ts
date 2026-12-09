/**
 * Czyste funkcje tekstowe dziennika agencji: tytuł z wklejonej treści,
 * linki i #tagi z tekstu, daty w strefie Europe/Warsaw (pola datetime-local)
 * oraz „markdown-lite” (akapity, listy, **pogrubienie**, *kursywa*, linki).
 */

export const TITLE_MAX = 200;
export const BODY_MAX = 20_000;
export const MAX_LINKS = 20;
export const MAX_TAGS = 20;
export const TAG_MAX = 40;

const URL_RE = /https?:\/\/[^\s<>"'()\[\]{}]+[^\s<>"'()\[\]{}.,;:!?]/gi;

/** Bezpieczny link zewnętrzny (tylko http/https, bez danych logowania w URL). */
export function normalizeUrl(raw: string): string | null {
  const v = raw.trim();
  if (!v || v.length > 2000) return null;
  try {
    const url = new URL(v);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** Linki z tekstu (w kolejności, bez duplikatów). */
export function extractUrls(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(URL_RE)) {
    const url = normalizeUrl(m[0]);
    if (url && !out.includes(url)) out.push(url);
  }
  return out;
}

/** Normalizacja tagu: małe litery, bez „#”, spacje → „-”, tylko litery/cyfry/-/_. */
export function normalizeTag(raw: string): string | null {
  const tag = raw
    .trim()
    .replace(/^#+/, "")
    .toLocaleLowerCase("pl")
    .replace(/\s+/g, "-")
    .replace(/[^\p{L}\p{N}_-]/gu, "")
    .slice(0, TAG_MAX);
  return tag.length >= 2 ? tag : null;
}

/** Tagi z listy „a, b; c” oraz z #hashtagów w treści. */
export function parseTags(list: string, body = ""): string[] {
  const out: string[] = [];
  const push = (t: string | null) => {
    if (t && !out.includes(t) && out.length < MAX_TAGS) out.push(t);
  };
  for (const part of list.split(/[,;\n]/)) push(normalizeTag(part));
  for (const m of body.matchAll(/(?:^|[\s(])#([\p{L}\p{N}_-]{2,40})/gu)) push(normalizeTag(m[1]));
  return out;
}

/** Linki z pola „jeden na linię” + linki z treści (opcjonalnie). */
export function parseLinks(list: string, body = ""): string[] {
  const out: string[] = [];
  for (const part of list.split(/[\s,]+/)) {
    const url = normalizeUrl(part);
    if (url && !out.includes(url)) out.push(url);
  }
  for (const url of extractUrls(body)) if (!out.includes(url)) out.push(url);
  return out.slice(0, MAX_LINKS);
}

/**
 * Tytuł z treści wklejonej z komunikatora: pierwsza niepusta linia bez
 * znaczników (np. „[12:03, 8.12.2026] Jan: ”), bez linków; przycięta do ~120 znaków.
 */
export function deriveTitle(body: string, max = 120): string {
  for (const raw of body.split(/\r?\n/)) {
    // Nagłówek wiadomości z komunikatora: „[12:03, 8.12.2026] Jan Kowalski: ” (WhatsApp) — usuwamy
    // znacznik czasu i nadawcę (nadawcę tylko po znaczniku, żeby nie obciąć „Uwaga: …”).
    const stamped = raw.match(/^\s*\[[^\]]{1,40}\]\s*(.*)$/);
    const content = stamped ? stamped[1].replace(/^[\p{L}][\p{L}.' -]{0,40}:\s+/u, "") : raw;
    const line = content
      .replace(URL_RE, "")
      .replace(/^[\s#>*\-–•]+/, "")
      .replace(/\*\*/g, "")
      .trim();
    if (line.length >= 3) {
      if (line.length <= max) return line;
      const cut = line.slice(0, max);
      const space = cut.lastIndexOf(" ");
      return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trim()}…`;
    }
  }
  return "";
}

// ─── Daty: pola datetime-local w czasie polskim ─────────────────────────────

const WARSAW = "Europe/Warsaw";

function warsawParts(d: Date): Record<string, number> {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: WARSAW,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d);
  const out: Record<string, number> = {};
  for (const p of parts) if (p.type !== "literal") out[p.type] = Number(p.value);
  return out;
}

/** Przesunięcie Europe/Warsaw względem UTC (ms) w danej chwili. */
function warsawOffsetMs(d: Date): number {
  const p = warsawParts(d);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(d.getTime() / 1000) * 1000;
}

/** „2026-12-08T14:30” (czas polski) → Date (UTC). Niepoprawne → null. Sama data → 12:00. */
export function parseWarsawDateTime(value: string | null | undefined): Date | null {
  const v = (value ?? "").trim();
  const m = v.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?$/);
  if (!m) return null;
  const [y, mo, d, h, mi] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4] ?? 12), Number(m[5] ?? 0)];
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || y < 1900 || y > 2200) return null;
  const naive = Date.UTC(y, mo - 1, d, h, mi);
  // Dwa przybliżenia — poprawne także przy zmianie czasu.
  let ts = naive - warsawOffsetMs(new Date(naive));
  ts = naive - warsawOffsetMs(new Date(ts));
  const result = new Date(ts);
  const check = warsawParts(result);
  if (check.day !== d || check.month !== mo) return null; // np. 31 lutego
  return result;
}

/** Sama data „2026-12-08” (czas polski, początek dnia) → Date. */
export function parseWarsawDate(value: string | null | undefined): Date | null {
  const v = (value ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  return parseWarsawDateTime(`${v}T00:00`);
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Date → wartość pola datetime-local w czasie polskim („2026-12-08T14:30”). */
export function toWarsawInput(d: Date): string {
  const p = warsawParts(d);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

/** Date → wartość pola date w czasie polskim („2026-12-08”). */
export function toWarsawDateInput(d: Date | null | undefined): string {
  if (!d) return "";
  const p = warsawParts(d);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

// ─── Markdown-lite ──────────────────────────────────────────────────────────

export type Inline = { type: "text" | "bold" | "italic"; text: string } | { type: "link"; text: string; href: string };
export type Block = { type: "p"; lines: Inline[][] } | { type: "ul"; items: Inline[][] } | { type: "h"; content: Inline[] };

/** Fragment tekstu → elementy inline (bez HTML — renderowane jako węzły React). */
export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  const re = /\*\*([^*]+)\*\*|(?<![\w*])\*([^*\s][^*]*?)\*(?![\w*])|(https?:\/\/[^\s<>"'()\[\]{}]+[^\s<>"'()\[\]{}.,;:!?])/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    const idx = m.index ?? 0;
    if (idx > last) out.push({ type: "text", text: text.slice(last, idx) });
    if (m[1] !== undefined) out.push({ type: "bold", text: m[1] });
    else if (m[2] !== undefined) out.push({ type: "italic", text: m[2] });
    else {
      const href = normalizeUrl(m[3]);
      out.push(href ? { type: "link", text: m[3], href } : { type: "text", text: m[3] });
    }
    last = idx + m[0].length;
  }
  if (last < text.length) out.push({ type: "text", text: text.slice(last) });
  return out;
}

/** Treść → bloki: akapity (puste linie), listy („- ”, „* ”, „• ”), nagłówki („## ”). */
export function parseMarkdownLite(body: string): Block[] {
  const blocks: Block[] = [];
  let para: Inline[][] = [];
  let list: Inline[][] = [];
  const flush = () => {
    if (para.length) blocks.push({ type: "p", lines: para });
    if (list.length) blocks.push({ type: "ul", items: list });
    para = [];
    list = [];
  };
  for (const raw of body.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trimEnd();
    if (!line.trim()) {
      flush();
      continue;
    }
    const item = line.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)$/);
    const heading = line.match(/^\s*#{1,3}\s+(.*)$/);
    if (heading) {
      flush();
      blocks.push({ type: "h", content: parseInline(heading[1]) });
    } else if (item) {
      if (para.length) {
        blocks.push({ type: "p", lines: para });
        para = [];
      }
      list.push(parseInline(item[1]));
    } else {
      if (list.length) {
        blocks.push({ type: "ul", items: list });
        list = [];
      }
      para.push(parseInline(line.trim()));
    }
  }
  flush();
  return blocks;
}

/** Krótki podgląd treści (bez znaczników) do list. */
export function excerpt(body: string | null | undefined, max = 220): string {
  const plain = (body ?? "")
    .replace(/\*\*|__/g, "")
    .replace(/^\s*(?:[-*•]|#{1,3})\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
  if (plain.length <= max) return plain;
  const cut = plain.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trim()}…`;
}
