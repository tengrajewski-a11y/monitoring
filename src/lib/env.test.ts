import { describe, expect, it } from "vitest";
import { assertEnv, checkAuthSecret, validateEnv } from "./env";

const VALID = {
  DATABASE_URL: "postgresql://u:p@localhost:5432/db",
  AUTH_SECRET: "x7Kq9vLm2Pz8Rt4Wn6Yb1Cd3Fg5Hj0Ks",
};

describe("checkAuthSecret", () => {
  it("akceptuje długi losowy sekret", () => {
    expect(checkAuthSecret(VALID.AUTH_SECRET)).toBeNull();
  });
  it("odrzuca brak, wartość przykładową, krótki i monotonny sekret", () => {
    expect(checkAuthSecret(undefined)).toMatch(/Brak zmiennej/);
    expect(checkAuthSecret("zmien-mnie-na-losowy-ciag-znakow")).toMatch(/przykładową/);
    expect(checkAuthSecret("krotki")).toMatch(/za krótki/);
    expect(checkAuthSecret("a".repeat(40))).toMatch(/różnorodność/);
  });
});

describe("validateEnv", () => {
  it("przechodzi dla minimalnej poprawnej konfiguracji i ustawia wartości domyślne", () => {
    const result = validateEnv(VALID);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.env.COOKIE_SECURE).toBe("auto");
      expect(result.env.INGEST_INTERVAL_MINUTES).toBeUndefined();
    }
  });

  it("zgłasza czytelne polskie błędy dla brakujących zmiennych", () => {
    const result = validateEnv({});
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.join("\n")).toMatch(/DATABASE_URL: Brak zmiennej DATABASE_URL/);
      expect(result.errors.join("\n")).toMatch(/AUTH_SECRET: Brak zmiennej środowiskowej AUTH_SECRET/);
    }
  });

  it("waliduje format DATABASE_URL, sekrety, interwał i COOKIE_SECURE", () => {
    const result = validateEnv({
      DATABASE_URL: "mysql://localhost/db",
      AUTH_SECRET: VALID.AUTH_SECRET,
      INGEST_SECRET: "krotki",
      INGEST_INTERVAL_MINUTES: "1",
      COOKIE_SECURE: "maybe",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const text = result.errors.join("\n");
      expect(text).toMatch(/DATABASE_URL: .*PostgreSQL/);
      expect(text).toMatch(/INGEST_SECRET musi mieć co najmniej 16 znaków/);
      expect(text).toMatch(/INGEST_INTERVAL_MINUTES musi mieścić się/);
      expect(text).toMatch(/COOKIE_SECURE/);
    }
  });

  it("parsuje INGEST_INTERVAL_MINUTES na liczbę i ignoruje puste wartości opcjonalne", () => {
    const result = validateEnv({ ...VALID, INGEST_INTERVAL_MINUTES: " 60 ", INGEST_SECRET: "", CRON_SECRET: "" });
    expect(result.ok && result.env.INGEST_INTERVAL_MINUTES).toBe(60);
    expect(result.ok && result.env.INGEST_SECRET).toBeUndefined();
  });

  it("ostrzega o krótkim ADMIN_PASSWORD i braku automatycznego importu na produkcji", () => {
    const result = validateEnv({ ...VALID, NODE_ENV: "production", ADMIN_PASSWORD: "123" });
    expect(result.warnings.join("\n")).toMatch(/ADMIN_PASSWORD/);
    expect(result.warnings.join("\n")).toMatch(/INGEST_INTERVAL_MINUTES/);
  });

  it("assertEnv rzuca wyjątek z listą problemów", () => {
    expect(() => assertEnv({ DATABASE_URL: "" })).toThrow(/Nieprawidłowa konfiguracja środowiska/);
    expect(assertEnv(VALID).DATABASE_URL).toBe(VALID.DATABASE_URL);
  });
});
