/**
 * Rejestr kanałów (źródeł) monitoringu — jedno miejsce z etykietą, grupą
 * i kolorem każdego kanału. Ikony: `src/components/ui/ChannelIcon.tsx`.
 *
 * Kolor kanału służy wyłącznie do znaczników (ikona, kropka, konstelacja);
 * tekst zawsze w tokenach tekstu (zob. docs/design/omnitoring-design.md).
 */

export type ChannelId =
  | "SEJM"
  | "RCL"
  | "DZU"
  | "MP"
  | "EUR_LEX"
  | "KOMISJE"
  | "POSIEDZENIA"
  | "MEDIA"
  | "X"
  | "FACEBOOK"
  | "LINKEDIN"
  | "TELEGRAM"
  | "YOUTUBE"
  | "MASTODON"
  | "BLUESKY";

export type ChannelGroup = "legislacja" | "parlament" | "media" | "social";

export type Channel = {
  id: ChannelId;
  label: string;
  /** Krótka etykieta do chipów i konstelacji na telefonie. */
  short: string;
  group: ChannelGroup;
  color: string;
  description: string;
};

export const CHANNELS: Record<ChannelId, Channel> = {
  SEJM: { id: "SEJM", label: "Sejm RP", short: "Sejm", group: "legislacja", color: "#C2283B", description: "Procesy legislacyjne i druki sejmowe" },
  RCL: { id: "RCL", label: "Rządowe Centrum Legislacji", short: "RCL", group: "legislacja", color: "#2563EB", description: "Projekty rządowe" },
  DZU: { id: "DZU", label: "Dziennik Ustaw", short: "Dz.U.", group: "legislacja", color: "#5E4B8B", description: "Akty opublikowane" },
  MP: { id: "MP", label: "Monitor Polski", short: "M.P.", group: "legislacja", color: "#9A6A2F", description: "Uchwały, zarządzenia, obwieszczenia" },
  EUR_LEX: { id: "EUR_LEX", label: "EUR-Lex", short: "EUR-Lex", group: "legislacja", color: "#1D4ED8", description: "Prawo Unii Europejskiej" },
  KOMISJE: { id: "KOMISJE", label: "Komisje sejmowe", short: "Komisje", group: "parlament", color: "#EA580C", description: "Posiedzenia i porządki obrad" },
  POSIEDZENIA: { id: "POSIEDZENIA", label: "Posiedzenia Sejmu", short: "Posiedzenia", group: "parlament", color: "#BE185D", description: "Stenogramy z sali plenarnej" },
  MEDIA: { id: "MEDIA", label: "Media", short: "Media", group: "media", color: "#0F766E", description: "Google News, PAP, RSS PL i UE" },
  X: { id: "X", label: "X (Twitter)", short: "X", group: "social", color: "#111827", description: "Posty i wzmianki" },
  FACEBOOK: { id: "FACEBOOK", label: "Facebook", short: "Facebook", group: "social", color: "#0866FF", description: "Strony i posty publiczne" },
  LINKEDIN: { id: "LINKEDIN", label: "LinkedIn", short: "LinkedIn", group: "social", color: "#0A66C2", description: "Posty liderów opinii" },
  TELEGRAM: { id: "TELEGRAM", label: "Telegram", short: "Telegram", group: "social", color: "#0EA5E9", description: "Kanały publiczne" },
  YOUTUBE: { id: "YOUTUBE", label: "YouTube", short: "YouTube", group: "social", color: "#E11D48", description: "Wideo i transmisje" },
  MASTODON: { id: "MASTODON", label: "Mastodon", short: "Mastodon", group: "social", color: "#6364FF", description: "Fediwersum" },
  BLUESKY: { id: "BLUESKY", label: "Bluesky", short: "Bluesky", group: "social", color: "#1185FE", description: "Posty i wzmianki" },
};

export const CHANNEL_ORDER: ChannelId[] = [
  "SEJM",
  "RCL",
  "DZU",
  "MP",
  "EUR_LEX",
  "KOMISJE",
  "POSIEDZENIA",
  "MEDIA",
  "X",
  "FACEBOOK",
  "LINKEDIN",
  "TELEGRAM",
  "YOUTUBE",
  "MASTODON",
  "BLUESKY",
];

export const CHANNEL_GROUP_LABEL: Record<ChannelGroup, string> = {
  legislacja: "Legislacja",
  parlament: "Parlament",
  media: "Media",
  social: "Social media",
};

/** Kolor grupy kanałów — nagłówki w wariancie „Pełny kolor”. */
export const CHANNEL_GROUP_COLOR: Record<ChannelGroup, string> = {
  legislacja: "#1E3A64",
  parlament: "#B3263A",
  media: "#0F766E",
  social: "#2B5DAA",
};

/** Strona aplikacji z pozycjami danego kanału (pulpit: pasek zasięgu źródeł). */
export function channelHref(id: ChannelId): string {
  switch (id) {
    case "SEJM":
    case "RCL":
    case "EUR_LEX":
      return `/monitoring?zrodlo=${id}`;
    case "DZU":
    case "MP":
      return "/monitoring?zrodlo=SEJM";
    case "KOMISJE":
      return "/komisje";
    case "POSIEDZENIA":
      return "/sejm";
    case "MEDIA":
      return "/media?typ=MEDIA";
    default:
      return `/media?typ=SOCIAL&platforma=${id.toLowerCase()}`;
  }
}

const SOURCE_ALIASES: Record<string, ChannelId> = {
  SEJM: "SEJM",
  RCL: "RCL",
  EUR_LEX: "EUR_LEX",
  EURLEX: "EUR_LEX",
  MEDIA: "MEDIA",
  DZU: "DZU",
  DZIENNIK_USTAW: "DZU",
  MP: "MP",
  MONITOR_POLSKI: "MP",
  KOMISJE: "KOMISJE",
  COMMITTEE: "KOMISJE",
  POSIEDZENIA: "POSIEDZENIA",
  PLENARY: "POSIEDZENIA",
  X: "X",
  TWITTER: "X",
  FACEBOOK: "FACEBOOK",
  LINKEDIN: "LINKEDIN",
  TELEGRAM: "TELEGRAM",
  YOUTUBE: "YOUTUBE",
  MASTODON: "MASTODON",
  BLUESKY: "BLUESKY",
};

/**
 * Mapuje wartość `SourceType` z bazy (lub nazwę źródła dodaną przez inne
 * moduły) na kanał. Nieznane źródła → null (UI pokaże neutralny znacznik).
 */
export function channelForSource(source: string | null | undefined): Channel | null {
  if (!source) return null;
  const id = SOURCE_ALIASES[source.toUpperCase()];
  return id ? CHANNELS[id] : null;
}
