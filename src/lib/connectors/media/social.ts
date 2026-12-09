/**
 * Nasłuch social media — konfiguracja (`SocialWatch`) i jej wspólna interpretacja przez
 * konektory social (Apify, Composio, X API, Bluesky, Mastodon, YouTube, Telegram).
 *
 * Zasada: konektory social pytają WYŁĄCZNIE o aktywne pozycje nasłuchu włączone dla danej
 * platformy (bez zapytań „dziedzinowych”), każda z własnym limitem wyników — żeby nie
 * zaciągać za dużo i kontrolować koszt płatnych platform.
 *
 * Typy pozycji:
 *  - hashtag     — „AIAct” → `#AIAct` (wyszukiwanie hashtagu; Instagram/Mastodon: oś hashtagu),
 *  - phrase      — dowolna fraza (wyszukiwanie dokładnej frazy),
 *  - person      — imię i nazwisko (wyszukiwanie wzmianek); z kontem platformy także jego wpisy,
 *  - institution — nazwa instytucji/firmy (jak person),
 *  - account     — tylko wpisy wskazanego konta (konto per platforma w `handles`).
 */

export const SOCIAL_PLATFORMS = [
  "x",
  "linkedin",
  "facebook",
  "instagram",
  "tiktok",
  "youtube",
  "bluesky",
  "mastodon",
  "telegram",
] as const;
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];

export const SOCIAL_PLATFORM_LABEL: Record<SocialPlatform, string> = {
  x: "X",
  linkedin: "LinkedIn",
  facebook: "Facebook",
  instagram: "Instagram",
  tiktok: "TikTok",
  youtube: "YouTube",
  bluesky: "Bluesky",
  mastodon: "Mastodon",
  telegram: "Telegram",
};

export const SOCIAL_WATCH_TYPES = ["hashtag", "person", "institution", "phrase", "account"] as const;
export type SocialWatchType = (typeof SOCIAL_WATCH_TYPES)[number];

export const SOCIAL_WATCH_TYPE_LABEL: Record<SocialWatchType, string> = {
  hashtag: "Hashtag",
  person: "Osoba",
  institution: "Instytucja / firma",
  phrase: "Fraza",
  account: "Konto",
};

export type MediaSocialWatch = {
  id: string;
  type: SocialWatchType;
  value: string;
  /** Konta per platforma (znormalizowane: bez „@”, adresy URL zostają adresami). */
  handles: Partial<Record<SocialPlatform, string>>;
  platforms: SocialPlatform[];
  domainSlug: string | null;
  clientName: string | null;
  maxResults: number;
};

export function isSocialPlatform(v: string): v is SocialPlatform {
  return (SOCIAL_PLATFORMS as readonly string[]).includes(v);
}

export function isSocialWatchType(v: string): v is SocialWatchType {
  return (SOCIAL_WATCH_TYPES as readonly string[]).includes(v);
}

/** Normalizacja konta: "@MZ_GOV_PL" -> "MZ_GOV_PL", "https://x.com/MZ_GOV_PL" -> "MZ_GOV_PL" (X), URL-e LinkedIn/FB zostają. */
export function normalizeHandle(platform: SocialPlatform, raw: string): string {
  const v = raw.trim();
  if (!v) return "";
  if (platform === "x") return v.replace(/^https?:\/\/(www\.)?(x|twitter)\.com\//i, "").replace(/^@/, "").split(/[/?#]/)[0];
  if (platform === "telegram") return v.replace(/^https?:\/\/t\.me\/(s\/)?/i, "").replace(/^@/, "").split(/[/?#]/)[0];
  if (platform === "instagram" || platform === "tiktok") {
    return v.replace(/^https?:\/\/(www\.)?(instagram|tiktok)\.com\/@?/i, "").replace(/^@/, "").split(/[/?#]/)[0];
  }
  if (platform === "bluesky") return v.replace(/^https?:\/\/bsky\.app\/profile\//i, "").replace(/^@/, "").split(/[/?#]/)[0];
  if (platform === "mastodon") return v.replace(/^@/, "");
  return v; // linkedin / facebook / youtube: adres URL albo identyfikator
}

/** Odczyt `handles` (JSON z bazy) — tylko znane platformy i niepuste napisy. */
export function parseHandles(raw: unknown): Partial<Record<SocialPlatform, string>> {
  const out: Partial<Record<SocialPlatform, string>> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (isSocialPlatform(k) && typeof v === "string") {
      const h = normalizeHandle(k, v);
      if (h) out[k] = h.slice(0, 300);
    }
  }
  return out;
}

/** Aktywne pozycje nasłuchu włączone dla platformy. */
export function watchesFor(ctx: { socialWatches?: MediaSocialWatch[] }, platform: SocialPlatform): MediaSocialWatch[] {
  return (ctx.socialWatches ?? []).filter((w) => w.platforms.includes(platform));
}

/** Etykieta pozycji zapisywana w `matchedPhrases` (filtr na /media): "#AIAct" albo wartość. */
export function watchLabel(w: { type: string; value: string }): string {
  return w.type === "hashtag" ? `#${w.value.replace(/^#/, "")}` : w.value;
}

/** Hashtag bez „#” (spacje i znaki specjalne usunięte). */
export function watchHashtag(w: Pick<MediaSocialWatch, "value">): string {
  return w.value.replace(/^#/, "").replace(/[^\p{L}\p{N}_]+/gu, "");
}

/** Czy pozycja wyszukuje treść (a nie tylko wpisy jednego konta). */
export function isSearchWatch(w: Pick<MediaSocialWatch, "type">): boolean {
  return w.type !== "account";
}

/** Konto pozycji na platformie (dla typu "account" bez wpisu w handles — sama wartość). */
export function watchHandle(w: MediaSocialWatch, platform: SocialPlatform): string | undefined {
  const h = w.handles[platform];
  if (h) return h;
  if (w.type === "account") {
    const h = normalizeHandle(platform, w.value);
    return h && !/\s/.test(h) ? h : undefined; // „Orlen konto” to nie nazwa konta
  }
  return undefined;
}

/** Tekst wyszukiwania: "#tag" dla hashtagu, dokładna fraza w cudzysłowie dla reszty (opcjonalnie). */
export function watchSearchText(w: MediaSocialWatch, quote = true): string {
  if (w.type === "hashtag") return `#${watchHashtag(w)}`;
  const v = w.value.replace(/"/g, "").trim();
  return quote && /\s/.test(v) ? `"${v}"` : v;
}

/** Metadane wzmianek znalezionych dzięki pozycji nasłuchu. */
export function watchMeta(w: MediaSocialWatch, opts: { ownPosts?: boolean } = {}) {
  return {
    domainSlugs: w.domainSlug ? [w.domainSlug] : [],
    matchedPhrases: [watchLabel(w)],
    // Wpisy własnego konta bez dziedziny przechodzą filtr słów kluczowych (jak dawniej kanały Telegram).
    requireRelevance: Boolean(opts.ownPosts && !w.domainSlug),
    alert: w.clientName !== null,
    region: "pl" as const,
  };
}

/** Limit wyników pozycji (1–100). */
export function watchLimit(w: Pick<MediaSocialWatch, "maxResults">, cap = 100): number {
  return Math.max(1, Math.min(cap, Math.floor(w.maxResults || 20)));
}

/**
 * Konta w formularzu panelu: "x:MZ_GOV_PL, linkedin:https://www.linkedin.com/company/…" (przecinki
 * lub nowe wiersze). Zwraca konta i listę błędów (nieznana platforma, brak dwukropka).
 */
export function parseHandlesText(text: string): { handles: Partial<Record<SocialPlatform, string>>; errors: string[] } {
  const handles: Partial<Record<SocialPlatform, string>> = {};
  const errors: string[] = [];
  for (const part of text.split(/[\n,;]+/).map((p) => p.trim()).filter(Boolean)) {
    const idx = part.indexOf(":");
    const key = idx > 0 ? part.slice(0, idx).trim().toLowerCase() : "";
    if (!isSocialPlatform(key)) {
      errors.push(`„${part.slice(0, 40)}” — oczekiwano „platforma:konto”, np. x:MZ_GOV_PL`);
      continue;
    }
    const h = normalizeHandle(key, part.slice(idx + 1));
    if (h) handles[key] = h.slice(0, 300);
  }
  return { handles, errors };
}

export function formatHandles(handles: Partial<Record<SocialPlatform, string>>): string {
  return SOCIAL_PLATFORMS.filter((p) => handles[p]).map((p) => `${p}:${handles[p]}`).join(", ");
}

/** Platformy płatne (wymagają klucza i są rozliczane za wynik/zapytanie). */
export const PAID_SOCIAL_PLATFORMS: SocialPlatform[] = ["x", "linkedin", "facebook", "instagram", "tiktok"];
