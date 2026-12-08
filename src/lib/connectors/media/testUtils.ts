/** Pomocnicze dla testów konektorów mediów (bez sieci). */
import { readFileSync } from "node:fs";
import path from "node:path";
import type { MediaContext } from "./config";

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
    now: new Date("2026-12-07T12:00:00Z"),
    env: {} as NodeJS.ProcessEnv,
    ...overrides,
  };
}
