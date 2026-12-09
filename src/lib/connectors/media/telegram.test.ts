import { describe, expect, it } from "vitest";
import { parseTelegramChannelHtml, parseTelegramChannels, telegramConnector } from "./telegram";
import { fixture, testContext } from "./testUtils";

const env = (v: Record<string, string>) => v as unknown as NodeJS.ProcessEnv;

describe("Telegram (t.me/s)", () => {
  it("parsuje wiadomości kanału: id, url, autor, data, wyświetlenia", () => {
    const items = parseTelegramChannelHtml(fixture("telegram-channel.html"), { channel: "durov", all: true });
    expect(items.length).toBe(3);
    const first = items[0];
    expect(first.externalId).toBe("telegram:durov/578");
    expect(first.url).toBe("https://t.me/durov/578");
    expect(first.sourceType).toBe("SOCIAL");
    expect(first.platform).toBe("telegram");
    expect(first.publishedAt).toBeInstanceOf(Date);
    expect(first.metrics?.views).toBeGreaterThan(1000);
    expect(first.requireRelevance).toBe(false);
  });

  it("kanały z nasłuchu social (tylko pozycje z platformą Telegram)", () => {
    const ctx = testContext();
    expect(parseTelegramChannels(env({}), ctx)).toEqual([
      { channel: "zaufanatrzeciastrona", domainSlug: "cyfryzacja-i-telekomunikacja", all: true, label: "Zaufana Trzecia Strona", alert: false },
    ]);
    expect(parseTelegramChannels(env({}), { socialWatches: [] })).toEqual([]);
  });

  it("konfiguracja kanałów: nadpisanie zmienną, wyłączenie, walidacja nazw", () => {
    expect(parseTelegramChannels(env({ TELEGRAM_CHANNELS: "off" }))).toEqual([]);
    expect(
      parseTelegramChannels(env({ TELEGRAM_CHANNELS: "@kanal_a, https://t.me/s/kanalB:zdrowie-i-farmacja, kanalC:*, x!" })),
    ).toEqual([
      { channel: "kanal_a", all: false },
      { channel: "kanalB", domainSlug: "zdrowie-i-farmacja", all: true },
      { channel: "kanalC", all: true },
    ]);
    expect(telegramConnector.checkConfig(env({ TELEGRAM_CHANNELS: "-" }))).toBeNull();
  });
});
