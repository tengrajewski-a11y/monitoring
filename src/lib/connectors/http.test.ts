import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchJson, looksLikeFirewallPage } from "./http";

const REJECTED =
  "<html><head><title>Request Rejected</title></head><body>The requested URL was rejected. Please consult with your administrator.</body></html>";

afterEach(() => vi.unstubAllGlobals());

describe("fetchJson — strona zapory", () => {
  it("rozpoznaje stronę „Request Rejected”", () => {
    expect(looksLikeFirewallPage(REJECTED)).toBe(true);
    expect(looksLikeFirewallPage('{"ok":true}')).toBe(false);
  });

  it("ponawia po stronie zapory i zwraca JSON z kolejnej próby", async () => {
    const responses = [REJECTED, '[{"id":1}]'];
    vi.stubGlobal("fetch", vi.fn(async () => new Response(responses.shift(), { status: 200 })));
    await expect(fetchJson<{ id: number }[]>("https://example.test/x", { firewallBackoffMs: [1] })).resolves.toEqual([{ id: 1 }]);
  });

  it("po wyczerpaniu ponowień rzuca czytelny błąd", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(REJECTED, { status: 200 })));
    await expect(fetchJson("https://example.test/x", { firewallBackoffMs: [1] })).rejects.toThrow(/Zapora źródła/);
  });
});
