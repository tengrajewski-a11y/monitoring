import { describe, expect, it } from "vitest";
import { LoginThrottle, computeDelayMs, formatRetryAfter } from "./login-throttle";

function setup() {
  let now = 1_000_000;
  const throttle = new LoginThrottle({ now: () => now });
  return {
    throttle,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

describe("computeDelayMs", () => {
  const rule = { freeAttempts: 5, baseDelayMs: 1_000, maxDelayMs: 15 * 60_000 };
  it("rośnie wykładniczo po progu i ma górny limit", () => {
    expect(computeDelayMs(4, rule)).toBe(0);
    expect(computeDelayMs(5, rule)).toBe(1_000);
    expect(computeDelayMs(6, rule)).toBe(2_000);
    expect(computeDelayMs(7, rule)).toBe(4_000);
    expect(computeDelayMs(100, rule)).toBe(15 * 60_000);
  });
});

describe("LoginThrottle", () => {
  it("pozwala na kilka pomyłek, potem blokuje z rosnącym opóźnieniem", () => {
    const { throttle, advance } = setup();
    for (let i = 0; i < 4; i++) {
      expect(throttle.check("1.1.1.1", "a@b.pl").allowed).toBe(true);
      throttle.recordFailure("1.1.1.1", "a@b.pl");
    }
    expect(throttle.check("1.1.1.1", "a@b.pl").allowed).toBe(true);
    throttle.recordFailure("1.1.1.1", "a@b.pl"); // 5. porażka → 1 s
    const first = throttle.check("1.1.1.1", "a@b.pl");
    expect(first).toEqual({ allowed: false, retryAfterMs: 1_000 });

    advance(1_000);
    expect(throttle.check("1.1.1.1", "a@b.pl").allowed).toBe(true);
    throttle.recordFailure("1.1.1.1", "a@b.pl"); // 6. porażka → 2 s
    expect(throttle.check("1.1.1.1", "a@b.pl")).toEqual({ allowed: false, retryAfterMs: 2_000 });
  });

  it("nie rozróżnia wielkości liter w e-mailu i nie blokuje innych par IP+e-mail", () => {
    const { throttle } = setup();
    for (let i = 0; i < 5; i++) throttle.recordFailure("1.1.1.1", "Admin@Firma.pl");
    expect(throttle.check("1.1.1.1", "admin@firma.pl").allowed).toBe(false);
    expect(throttle.check("2.2.2.2", "admin@firma.pl").allowed).toBe(true);
    expect(throttle.check("1.1.1.1", "inny@firma.pl").allowed).toBe(true);
  });

  it("blokuje konto atakowane z wielu adresów IP (klucz e-mail)", () => {
    const { throttle } = setup();
    for (let i = 0; i < 20; i++) throttle.recordFailure(`10.0.0.${i}`, "ofiara@firma.pl");
    expect(throttle.check("10.0.0.250", "ofiara@firma.pl").allowed).toBe(false);
  });

  it("blokuje IP próbujące wielu kont (password spraying)", () => {
    const { throttle } = setup();
    for (let i = 0; i < 50; i++) throttle.recordFailure("6.6.6.6", `user${i}@firma.pl`);
    expect(throttle.check("6.6.6.6", "nowy@firma.pl").allowed).toBe(false);
  });

  it("udane logowanie zeruje licznik", () => {
    const { throttle } = setup();
    for (let i = 0; i < 4; i++) throttle.recordFailure("1.1.1.1", "a@b.pl");
    throttle.recordSuccess("1.1.1.1", "a@b.pl");
    throttle.recordFailure("1.1.1.1", "a@b.pl");
    expect(throttle.check("1.1.1.1", "a@b.pl").allowed).toBe(true);
  });

  it("zapomina stare porażki po czasie resetu", () => {
    const { throttle, advance } = setup();
    for (let i = 0; i < 5; i++) throttle.recordFailure("1.1.1.1", "a@b.pl");
    advance(61 * 60_000);
    throttle.recordFailure("1.1.1.1", "a@b.pl");
    expect(throttle.check("1.1.1.1", "a@b.pl").allowed).toBe(true);
  });

  it("ogranicza liczbę wpisów w pamięci", () => {
    let now = 0;
    const throttle = new LoginThrottle({ now: () => now, maxEntries: 100 });
    for (let i = 0; i < 1_000; i++) {
      now += 1;
      throttle.recordFailure(`ip${i}`, `u${i}@x.pl`);
    }
    expect(throttle.size()).toBeLessThanOrEqual(100);
  });
});

describe("formatRetryAfter", () => {
  it("formatuje sekundy i minuty", () => {
    expect(formatRetryAfter(500)).toBe("1 s");
    expect(formatRetryAfter(30_000)).toBe("30 s");
    expect(formatRetryAfter(90_000)).toBe("2 min");
  });
});
