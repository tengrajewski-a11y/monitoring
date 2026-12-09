/**
 * Szacunek kosztu nasłuchu social media na przebieg importu (panel admina → Frazy).
 * Liczony tym samym planem uruchomień co konektor Apify (`planApifyRuns`) — z tymi samymi
 * limitami (APIFY_MAX_RUNS_PER_RUN, APIFY_MAX_USD_PER_RUN, APIFY_MAX_CHARGE_USD, APIFY_MAX_ITEMS)
 * i cennikiem aktorów zweryfikowanym 8.12.2026. To górna granica: płaci się za faktyczne wyniki.
 */
import { planApifyRuns, type ApifyPlatform } from "../connectors/media/apify";
import { envInt } from "../connectors/media/config";
import { SOCIAL_PLATFORM_LABEL, watchesFor, type MediaSocialWatch, type SocialPlatform } from "../connectors/media/social";

export type SocialCostEstimate = {
  paid: { platform: ApifyPlatform; label: string; runs: number; maxItems: number; usd: number; watches: number }[];
  totalUsd: number;
  skipped: string[];
  free: { platform: SocialPlatform; label: string; watches: number }[];
  /** Przebiegi importu na dobę (INGEST_INTERVAL_MINUTES; bez niego — 1, cron dzienny). */
  runsPerDay: number;
  perDayUsd: number;
  apifyConfigured: boolean;
};

export function estimateSocialCost(
  watches: MediaSocialWatch[],
  env: NodeJS.ProcessEnv = process.env,
  now = new Date(),
): SocialCostEstimate {
  const { plans, skipped } = planApifyRuns({ domains: [], phrases: [], socialWatches: watches, now, env });
  const paid: SocialCostEstimate["paid"] = [];
  for (const p of plans) {
    let row = paid.find((r) => r.platform === p.mode.platform);
    if (!row) {
      row = { platform: p.mode.platform, label: SOCIAL_PLATFORM_LABEL[p.mode.platform], runs: 0, maxItems: 0, usd: 0, watches: 0 };
      paid.push(row);
    }
    row.runs++;
    row.maxItems += p.maxItems;
    row.usd += p.estimateUsd;
  }
  for (const row of paid) {
    row.watches = new Set(plans.filter((p) => p.mode.platform === row.platform).flatMap((p) => p.watches.map((w) => w.id))).size;
  }
  const totalUsd = paid.reduce((s, r) => s + r.usd, 0);
  const interval = envInt("INGEST_INTERVAL_MINUTES", 0, env);
  const runsPerDay = interval > 0 ? Math.max(1, Math.floor(1440 / interval)) : 1;
  const free = (["bluesky", "mastodon", "telegram", "youtube"] as const)
    .map((platform) => ({ platform, label: SOCIAL_PLATFORM_LABEL[platform], watches: watchesFor({ socialWatches: watches }, platform).length }))
    .filter((f) => f.watches > 0);
  return {
    paid,
    totalUsd,
    skipped: skipped.map((s) => s.note),
    free,
    runsPerDay,
    perDayUsd: totalUsd * runsPerDay,
    apifyConfigured: Boolean(env.APIFY_TOKEN?.trim()),
  };
}
