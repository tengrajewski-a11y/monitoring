import * as cheerio from "cheerio";
import type { MediaItem } from "../../types";
import { envList, maxAgeDays, type MediaContext } from "./config";
import { watchHandle, watchLabel, watchesFor } from "./social";
import { errorMessage, fetchText, mapLimit, summarizeErrors } from "./http";
import { htmlToText, parseCompactNumber, titleFromText, truncate } from "./text";
import { isFresh, skipped, type MediaConnector } from "./types";

/**
 * Telegram — publiczny podgląd kanałów `https://t.me/s/<kanał>` (bez API i bez konta).
 * Strona pokazuje ~20 ostatnich wiadomości. Kanały pochodzą z konfiguracji nasłuchu social
 * (`SocialWatch` z platformą „telegram”; konto w handles.telegram albo wartość pozycji typu
 * „konto”). Zmienna TELEGRAM_CHANNELS — jeśli ustawiona — ZASTĘPUJE tę listę ("-"/"off" wyłącza):
 *   "kanal"            — tylko wpisy pasujące do słów kluczowych dziedzin / fraz,
 *   "kanal:<dziedzina>" — wszystkie wpisy, oznaczone tą dziedziną (slug),
 *   "kanal:*"          — wszystkie wpisy, dziedziny wg słów kluczowych.
 * Kanał bez publicznego podglądu (przekierowanie na t.me/<kanał>) zgłaszany jest jako błąd.
 */

export type TelegramChannelConfig = {
  channel: string;
  domainSlug?: string;
  all: boolean;
  /** Etykieta pozycji nasłuchu (matchedPhrases) i czy tworzyć alerty. */
  label?: string;
  alert?: boolean;
};

const CHANNEL_RE = /^[A-Za-z0-9_]{4,64}$/;

export function parseTelegramChannels(env: NodeJS.ProcessEnv, ctx?: Pick<MediaContext, "socialWatches">): TelegramChannelConfig[] {
  const fromEnv = envList("TELEGRAM_CHANNELS", env);
  if (fromEnv.length === 1 && ["-", "off", "0"].includes(fromEnv[0].toLowerCase())) return [];
  if (fromEnv.length > 0) {
    return fromEnv
      .map((entry): TelegramChannelConfig | null => {
        const bare = entry.trim().replace(/^https?:\/\/t\.me\/(s\/)?/i, "").replace(/^@/, "");
        const [channel, opt] = bare.split(":").map((s) => s.trim());
        if (!CHANNEL_RE.test(channel)) return null;
        if (!opt) return { channel, all: false };
        if (opt === "*") return { channel, all: true };
        return { channel, domainSlug: opt, all: true };
      })
      .filter((c): c is TelegramChannelConfig => c !== null);
  }
  const seen = new Set<string>();
  return watchesFor(ctx ?? {}, "telegram").flatMap((w): TelegramChannelConfig[] => {
    const channel = watchHandle(w, "telegram");
    if (!channel || !CHANNEL_RE.test(channel) || seen.has(channel.toLowerCase())) return [];
    seen.add(channel.toLowerCase());
    return [{
      channel,
      domainSlug: w.domainSlug ?? undefined,
      all: Boolean(w.domainSlug),
      label: watchLabel(w),
      alert: w.clientName !== null,
    }];
  });
}

export function parseTelegramChannelHtml(html: string, cfg: TelegramChannelConfig): MediaItem[] {
  const $ = cheerio.load(html);
  const channelTitle = $('meta[property="og:title"]').attr("content")?.trim();
  const items: MediaItem[] = [];

  $(".tgme_widget_message[data-post]").each((_, el) => {
    const post = $(el).attr("data-post");
    if (!post) return;
    const textEl = $(el).find(".tgme_widget_message_text").first();
    const text = htmlToText(textEl.html() ?? "");
    if (!text) return; // np. same zdjęcia bez podpisu
    const datetime = $(el).find(".tgme_widget_message_date time").attr("datetime");
    const views = parseCompactNumber($(el).find(".tgme_widget_message_views").first().text());
    const owner = $(el).find(".tgme_widget_message_owner_name").first().text().trim() || channelTitle;
    items.push({
      platform: "telegram",
      sourceType: "SOCIAL",
      externalId: `telegram:${post}`,
      url: `https://t.me/${post}`,
      title: titleFromText(text),
      summary: truncate(text, 1000),
      author: owner,
      publisher: `t.me/${cfg.channel}`,
      publishedAt: datetime ? new Date(datetime) : undefined,
      metrics: views !== undefined ? { views } : undefined,
      domainSlugs: cfg.domainSlug ? [cfg.domainSlug] : [],
      matchedPhrases: cfg.label ? [cfg.label] : undefined,
      alert: cfg.alert ?? false,
      region: "pl",
      requireRelevance: !cfg.all,
      raw: { post },
    });
  });
  return items;
}

export const telegramConnector: MediaConnector = {
  id: "telegram",
  label: "Telegram (publiczne kanały t.me/s)",
  sourceType: "SOCIAL",
  checkConfig: () => null,
  async run(ctx) {
    const channels = parseTelegramChannels(ctx.env, ctx);
    if (channels.length === 0) return skipped("Brak kanałów w nasłuchu social (platforma Telegram) ani TELEGRAM_CHANNELS");
    const errors: string[] = [];
    const batches = await mapLimit(channels, 2, async (cfg) => {
      try {
        const res = await fetchText(`https://t.me/s/${cfg.channel}`, {
          headers: { Accept: "text/html" },
          redirect: "manual",
        });
        if (res.status >= 300) throw new Error("kanał nie ma publicznego podglądu (przekierowanie)");
        return parseTelegramChannelHtml(res.text, cfg);
      } catch (err) {
        errors.push(`${cfg.channel}: ${errorMessage(err)}`);
        return [];
      }
    });
    const maxAge = maxAgeDays(ctx.env);
    return {
      items: batches.flat().filter((i) => isFresh(i.publishedAt, ctx.now, maxAge)),
      isFallback: false,
      errorMessage: summarizeErrors(errors),
    };
  },
};
