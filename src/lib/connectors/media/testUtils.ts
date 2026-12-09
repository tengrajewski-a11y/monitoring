/** Pomocnicze dla testów konektorów mediów (bez sieci). */
import { readFileSync } from "node:fs";
import path from "node:path";
import type { MediaContext } from "./config";
import type { MediaSocialWatch } from "./social";

export function fixture(name: string): string {
  return readFileSync(path.join(__dirname, "__fixtures__", name), "utf8");
}

export function jsonFixture<T = unknown>(name: string): T {
  return JSON.parse(fixture(name)) as T;
}

export function testContext(overrides: Partial<MediaContext> = {}): MediaContext {
  return {
    domains: [
      { slug: "energetyka-i-klimat", name: "Energetyka i klimat", keywords: ["energi", "OZE", "klimat"], euKeywords: ["energy"] },
      { slug: "zdrowie-i-farmacja", name: "Zdrowie i farmacja", keywords: ["zdrowi", "NFZ", "lek"], euKeywords: ["health"] },
    ],
    phrases: [
      { id: "p1", phrase: "Ministerstwo Zdrowia", domainSlug: "zdrowie-i-farmacja", clientName: null, region: "pl" },
      { id: "p2", phrase: "AI Act", domainSlug: null, clientName: "Klient A", region: "all" },
    ],
    socialWatches: testSocialWatches(),
    now: new Date("2026-12-07T12:00:00Z"),
    env: {} as NodeJS.ProcessEnv,
    ...overrides,
  };
}

/** Przykładowa konfiguracja nasłuchu social (różne typy i platformy). */
export function testSocialWatches(): MediaSocialWatch[] {
  return [
    { id: "w1", type: "institution", value: "Ministerstwo Zdrowia", handles: { x: "MZ_GOV_PL", linkedin: "https://www.linkedin.com/company/ministerstwo-zdrowia/" }, platforms: ["x", "linkedin", "facebook", "bluesky"], domainSlug: "zdrowie-i-farmacja", clientName: null, maxResults: 20 },
    { id: "w2", type: "hashtag", value: "AIAct", handles: {}, platforms: ["x", "linkedin", "instagram", "tiktok", "mastodon", "bluesky"], domainSlug: null, clientName: null, maxResults: 30 },
    { id: "w3", type: "person", value: "Jan Kowalski", handles: { x: "jkowalski", linkedin: "https://www.linkedin.com/in/jan-kowalski/" }, platforms: ["x", "linkedin"], domainSlug: null, clientName: "Klient A", maxResults: 10 },
    { id: "w4", type: "account", value: "Orlen", handles: { facebook: "https://www.facebook.com/orlen", instagram: "orlen_official", tiktok: "orlen", x: "PKN_ORLEN" }, platforms: ["facebook", "instagram", "tiktok", "x"], domainSlug: "energetyka-i-klimat", clientName: null, maxResults: 15 },
    { id: "w5", type: "account", value: "Zaufana Trzecia Strona", handles: { telegram: "zaufanatrzeciastrona" }, platforms: ["telegram"], domainSlug: "cyfryzacja-i-telekomunikacja", clientName: null, maxResults: 20 },
    { id: "w6", type: "phrase", value: "e-papierosy", handles: {}, platforms: ["facebook", "youtube"], domainSlug: "tyton", clientName: null, maxResults: 20 },
  ];
}
