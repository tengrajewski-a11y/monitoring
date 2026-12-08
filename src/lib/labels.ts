import type { ItemStatus, SourceType, ItemKind } from "../generated/prisma/client";

export const STATUS_LABEL: Record<ItemStatus, string> = {
  NOWY: "Nowy",
  W_TOKU: "W toku",
  PRZYJETY: "Przyjęty",
  ODRZUCONY: "Odrzucony",
  OPUBLIKOWANY: "Opublikowany",
  WYCOFANY: "Wycofany",
  NIEZNANY: "Nieznany",
};

export const SOURCE_LABEL: Record<SourceType, string> = {
  SEJM: "Sejm RP",
  RCL: "RCL",
  EUR_LEX: "EUR-Lex",
  MEDIA: "Media",
  SOCIAL: "Social media",
};

export const COMMITTEE_TYPE_LABEL: Record<string, string> = {
  STANDING: "Stała",
  EXTRAORDINARY: "Nadzwyczajna",
  INVESTIGATIVE: "Śledcza",
};

/** Polska odmiana rzeczownika po liczebniku, np. pluralizePL(3, "posiedzenie", "posiedzenia", "posiedzeń"). */
export function pluralizePL(n: number, one: string, few: string, many: string): string {
  if (n === 1) return one;
  const lastDigit = n % 10;
  const lastTwo = n % 100;
  if (lastDigit >= 2 && lastDigit <= 4 && !(lastTwo >= 12 && lastTwo <= 14)) return few;
  return many;
}

export const KIND_LABEL: Record<ItemKind, string> = {
  USTAWA: "Ustawa",
  ROZPORZADZENIE: "Rozporządzenie",
  PROJEKT: "Projekt",
  AKT_MP: "Akt (Monitor Polski)",
  DYREKTYWA_UE: "Dyrektywa UE",
  ROZPORZADZENIE_UE: "Rozporządzenie UE",
  KOMUNIKAT_UE: "Komunikat UE",
  WNIOSEK_UE: "Wniosek UE",
  ARTYKUL_MEDIALNY: "Artykuł",
  WPIS_SOCIAL: "Wpis w social media",
  INNE: "Inne",
};

// --- Monitoring mediów -------------------------------------------------------

/** Etykiety platform (MonitoringItem.platform / IngestionLog.platform). */
export const PLATFORM_LABEL: Record<string, string> = {
  "google-news": "Google News",
  rss: "Media PL (RSS)",
  "rss-eu": "Media UE (RSS)",
  govpl: "gov.pl",
  "serper-news": "Google News (Serper)",
  telegram: "Telegram",
  mastodon: "Mastodon",
  bluesky: "Bluesky",
  youtube: "YouTube",
  x: "X / Twitter",
  facebook: "Facebook",
  linkedin: "LinkedIn",
  instagram: "Instagram",
  tiktok: "TikTok",
  import: "Import",
};

/** Grupa platformy: "rss:rp" -> "rss", "govpl:klimat" -> "govpl", "composio:x" -> "x". */
export function platformGroup(platform: string | null | undefined): string {
  if (!platform) return "";
  const [head, rest] = platform.split(":", 2);
  if ((head === "composio" || head === "apify") && rest) return rest;
  return head;
}

export function platformLabel(platform: string | null | undefined): string {
  if (!platform) return "—";
  if (PLATFORM_LABEL[platform]) return PLATFORM_LABEL[platform];
  if (platform.startsWith("composio:")) return `${platformLabel(platform.slice(9))} (Composio)`;
  if (platform.startsWith("apify:")) return `${platformLabel(platform.slice(6))} (Apify)`;
  if (platform.startsWith("import:")) return `Import: ${platform.slice(7)}`;
  return PLATFORM_LABEL[platformGroup(platform)] ?? platform;
}

/** Zasięg frazy obserwowanej (WatchPhrase.region). */
export const PHRASE_REGION_LABEL: Record<string, string> = {
  pl: "Media polskie",
  eu: "Media UE (EN)",
  all: "Polskie i UE",
};

export const METRIC_LABEL: Record<string, string> = {
  likes: "polubienia",
  reactions: "reakcje",
  shares: "udostępnienia",
  comments: "komentarze",
  replies: "odpowiedzi",
  quotes: "cytaty",
  views: "wyświetlenia",
  bookmarks: "zakładki",
};

/** "12 polubień · 3 udostępnienia" (bez zer i pól nieliczbowych). */
export function formatMetrics(metrics: unknown): string {
  if (!metrics || typeof metrics !== "object" || Array.isArray(metrics)) return "";
  return Object.entries(metrics as Record<string, unknown>)
    .filter(([, v]) => typeof v === "number" && Number.isFinite(v) && v > 0)
    .map(([k, v]) => `${METRIC_LABEL[k] ?? k}: ${(v as number).toLocaleString("pl-PL")}`)
    .join(" · ");
}
