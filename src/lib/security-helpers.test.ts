import { describe, expect, it, vi } from "vitest";
import { getClientIp, isHttpsRequest, resolveCookieSecure } from "./request-meta";
import { bearerToken, safeEqualSecret } from "./secrets";
import { checkPasswordPolicy, generatePassword } from "./password";
import { sniffAudioContainer, validateAudioUpload } from "./audio-upload";
import { parseItemSearchParams } from "./search-params";
import { parseIntervalMinutes } from "./scheduler";

// scheduler.ts importuje warstwę importu → bazę; w testach jednostkowych bez połączenia.
vi.mock("./db", () => ({ prisma: {} }));

const h = (entries: Record<string, string>) => new Headers(entries);

describe("request-meta", () => {
  it("getClientIp: X-Real-IP > X-Forwarded-For > unknown", () => {
    expect(getClientIp(h({ "x-real-ip": "1.2.3.4", "x-forwarded-for": "9.9.9.9" }))).toBe("1.2.3.4");
    expect(getClientIp(h({ "x-forwarded-for": "5.6.7.8, 10.0.0.1" }))).toBe("5.6.7.8");
    expect(getClientIp(h({}))).toBe("unknown");
  });

  it("isHttpsRequest rozpoznaje HTTPS za proxy i po nagłówku Origin", () => {
    expect(isHttpsRequest(h({ "x-forwarded-proto": "https" }))).toBe(true);
    expect(isHttpsRequest(h({ "x-forwarded-proto": "http", origin: "https://x" }))).toBe(false);
    expect(isHttpsRequest(h({ origin: "https://monitoring.example" }))).toBe(true);
    expect(isHttpsRequest(h({ origin: "http://127.0.0.1:3103" }))).toBe(false);
  });

  it("resolveCookieSecure: COOKIE_SECURE wymusza, auto zależy od protokołu", () => {
    const desktop = h({ origin: "http://127.0.0.1:3103" });
    expect(resolveCookieSecure(desktop, "auto")).toBe(false);
    expect(resolveCookieSecure(desktop, undefined)).toBe(false);
    expect(resolveCookieSecure(desktop, "true")).toBe(true);
    expect(resolveCookieSecure(h({ "x-forwarded-proto": "https" }), "false")).toBe(false);
    expect(resolveCookieSecure(h({ "x-forwarded-proto": "https" }), "auto")).toBe(true);
  });
});

describe("secrets", () => {
  it("safeEqualSecret porównuje w stałym czasie i odrzuca puste wartości", () => {
    expect(safeEqualSecret("abc-123", "abc-123")).toBe(true);
    expect(safeEqualSecret("abc-124", "abc-123")).toBe(false);
    expect(safeEqualSecret("abc", "abc-123-dłuższy")).toBe(false);
    expect(safeEqualSecret("", "")).toBe(false);
    expect(safeEqualSecret(null, "x")).toBe(false);
    expect(safeEqualSecret("x", undefined)).toBe(false);
  });

  it("bearerToken wyciąga token z nagłówka Authorization", () => {
    expect(bearerToken("Bearer abc")).toBe("abc");
    expect(bearerToken("bearer   abc ")).toBe("abc");
    expect(bearerToken("Basic abc")).toBeNull();
    expect(bearerToken(null)).toBeNull();
  });
});

describe("polityka haseł", () => {
  it("wymaga min. 12 znaków, maks. 72 bajtów i różnorodności", () => {
    expect(checkPasswordPolicy("krotkie")).toMatch(/co najmniej 12/);
    expect(checkPasswordPolicy("aaaaaaaaaaaaaaaa")).toMatch(/monotonne/);
    expect(checkPasswordPolicy("ż".repeat(40))).toMatch(/72 bajty/);
    expect(checkPasswordPolicy("Poprawne-Haslo-2026")).toBeNull();
  });

  it("generatePassword tworzy hasła zgodne z polityką", () => {
    for (let i = 0; i < 20; i++) {
      const pwd = generatePassword();
      expect(pwd).toHaveLength(16);
      expect(pwd).toMatch(/^[A-Za-z0-9]+$/);
      expect(checkPasswordPolicy(pwd)).toBeNull();
    }
  });
});

describe("walidacja uploadu audio", () => {
  const mp3 = new Uint8Array([0x49, 0x44, 0x33, 0x04, 0, 0, 0, 0]);
  const wav = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x41, 0x56, 0x45]);
  const m4a = new Uint8Array([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41]);
  const pdf = new TextEncoder().encode("%PDF-1.7");

  it("rozpoznaje popularne kontenery", () => {
    expect(sniffAudioContainer(mp3)).toBe("mp3");
    expect(sniffAudioContainer(wav)).toBe("wav");
    expect(sniffAudioContainer(m4a)).toBe("mp4");
    expect(sniffAudioContainer(new Uint8Array([0x4f, 0x67, 0x67, 0x53]))).toBe("ogg");
    expect(sniffAudioContainer(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3]))).toBe("webm");
    expect(sniffAudioContainer(pdf)).toBeNull();
  });

  it("akceptuje poprawne nagranie", () => {
    expect(validateAudioUpload({ name: "Posiedzenie.MP3", type: "audio/mpeg", size: 1000 }, mp3)).toEqual({
      ok: true,
      extension: "mp3",
    });
    expect(validateAudioUpload({ name: "a.m4a", type: "", size: 1000 }, m4a).ok).toBe(true);
  });

  it("odrzuca zły rozmiar, rozszerzenie, MIME i zawartość", () => {
    expect(validateAudioUpload({ name: "a.mp3", type: "audio/mpeg", size: 0 }, mp3).ok).toBe(false);
    expect(validateAudioUpload({ name: "a.mp3", type: "audio/mpeg", size: 26 * 1024 * 1024 }, mp3)).toMatchObject({
      ok: false,
      error: expect.stringMatching(/za duży/),
    });
    expect(validateAudioUpload({ name: "a.exe", type: "audio/mpeg", size: 10 }, mp3)).toMatchObject({
      ok: false,
      error: expect.stringMatching(/Nieobsługiwany format/),
    });
    expect(validateAudioUpload({ name: "a.mp3", type: "text/html", size: 10 }, mp3)).toMatchObject({
      ok: false,
      error: expect.stringMatching(/typ pliku/),
    });
    expect(validateAudioUpload({ name: "a.mp3", type: "audio/mpeg", size: 10 }, pdf)).toMatchObject({
      ok: false,
      error: expect.stringMatching(/nierozpoznana/),
    });
  });
});

describe("parametry URL /monitoring", () => {
  it("ignoruje niepoprawne enumy i przycina długie wartości", () => {
    expect(parseItemSearchParams({ zrodlo: "DROP TABLE", status: "W_TOKU", q: "x".repeat(500) })).toEqual({
      domainSlug: undefined,
      source: undefined,
      status: "W_TOKU",
      q: "x".repeat(200),
    });
    expect(parseItemSearchParams({ zrodlo: ["SEJM", "RCL"], dziedzina: "energetyka-i-klimat" })).toMatchObject({
      source: "SEJM",
      domainSlug: "energetyka-i-klimat",
    });
  });
});

describe("harmonogram importu", () => {
  it("parseIntervalMinutes akceptuje 5–10080 minut", () => {
    expect(parseIntervalMinutes(undefined)).toBeNull();
    expect(parseIntervalMinutes("")).toBeNull();
    expect(parseIntervalMinutes("4")).toBeNull();
    expect(parseIntervalMinutes("abc")).toBeNull();
    expect(parseIntervalMinutes("60")).toBe(60);
    expect(parseIntervalMinutes("10081")).toBeNull();
  });
});
