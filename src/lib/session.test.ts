import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SignJWT } from "jose";
import { createSessionToken, verifySessionToken } from "./session";

const SECRET = "unit-test-secret-0123456789abcdefghijklmnop";
const claims = { sub: "user_1", email: "a@b.pl", name: "Ala", role: "AGENCY" as const, sv: 3 };

function b64url(obj: unknown): string {
  return Buffer.from(JSON.stringify(obj)).toString("base64url");
}

describe("token sesji (JWT)", () => {
  beforeEach(() => {
    vi.stubEnv("AUTH_SECRET", SECRET);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it("zachowuje dane w obie strony (roundtrip)", async () => {
    const token = await createSessionToken(claims);
    await expect(verifySessionToken(token)).resolves.toEqual(claims);
  });

  it("odrzuca token po upływie ważności", async () => {
    const token = await createSessionToken(claims, { expiresInSeconds: 60 });
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 61_000);
    await expect(verifySessionToken(token)).resolves.toBeNull();
  });

  it("odrzuca token ze zmienioną treścią (np. podniesioną rolą)", async () => {
    const token = await createSessionToken(claims);
    const [header, , signature] = token.split(".");
    const forged = `${header}.${b64url({ ...claims, role: "ADMIN", exp: 9_999_999_999 })}.${signature}`;
    await expect(verifySessionToken(forged)).resolves.toBeNull();
  });

  it("odrzuca token podpisany innym sekretem", async () => {
    const token = await new SignJWT({ email: "a@b.pl", role: "ADMIN", sv: 0 })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject("user_1")
      .setExpirationTime("1h")
      .sign(new TextEncoder().encode("inny-sekret-0123456789abcdefghijklmnopqr"));
    await expect(verifySessionToken(token)).resolves.toBeNull();
  });

  it('odrzuca token z alg "none"', async () => {
    const unsigned = `${b64url({ alg: "none", typ: "JWT" })}.${b64url({ ...claims, exp: 9_999_999_999 })}.`;
    await expect(verifySessionToken(unsigned)).resolves.toBeNull();
  });

  it("odrzuca token z nieznaną rolą i śmieci", async () => {
    const token = await new SignJWT({ email: "a@b.pl", role: "SUPERUSER" })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject("user_1")
      .setExpirationTime("1h")
      .sign(new TextEncoder().encode(SECRET));
    await expect(verifySessionToken(token)).resolves.toBeNull();
    await expect(verifySessionToken("abc.def.ghi")).resolves.toBeNull();
    await expect(verifySessionToken("")).resolves.toBeNull();
  });

  it("brak claimu sv w starszych tokenach traktuje jako wersję 0", async () => {
    const token = await new SignJWT({ email: "a@b.pl", name: null, role: "AGENCY" })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject("user_1")
      .setExpirationTime("1h")
      .sign(new TextEncoder().encode(SECRET));
    await expect(verifySessionToken(token)).resolves.toMatchObject({ sub: "user_1", sv: 0 });
  });

  it("nie podpisuje tokenu przy słabym lub brakującym AUTH_SECRET", async () => {
    vi.stubEnv("AUTH_SECRET", "za-krotki");
    await expect(createSessionToken(claims)).rejects.toThrow(/AUTH_SECRET/);
    vi.stubEnv("AUTH_SECRET", "");
    await expect(createSessionToken(claims)).rejects.toThrow(/AUTH_SECRET/);
  });
});
