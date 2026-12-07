/**
 * Polityka haseł i hashowanie (bcrypt).
 */
import bcrypt from "bcryptjs";
import crypto from "node:crypto";

/** Koszt bcrypt (2^12 rund ≈ 200–300 ms na typowym VPS). */
export const BCRYPT_COST = 12;
export const PASSWORD_MIN_LENGTH = 12;
/** bcrypt uwzględnia tylko pierwsze 72 bajty — dłuższe hasła odrzucamy, by nie dawać złudzenia siły. */
export const PASSWORD_MAX_BYTES = 72;

/** Zwraca komunikat błędu (po polsku) albo null, gdy hasło spełnia politykę. */
export function checkPasswordPolicy(password: string): string | null {
  if (password.length < PASSWORD_MIN_LENGTH) {
    return `Hasło musi mieć co najmniej ${PASSWORD_MIN_LENGTH} znaków.`;
  }
  if (Buffer.byteLength(password, "utf8") > PASSWORD_MAX_BYTES) {
    return `Hasło może mieć maksymalnie ${PASSWORD_MAX_BYTES} bajty (ok. 70 znaków).`;
  }
  if (new Set(password).size < 5) {
    return "Hasło jest zbyt monotonne — użyj bardziej zróżnicowanych znaków.";
  }
  return null;
}

/** Losowe hasło startowe (16 znaków base64url ≈ 96 bitów entropii). */
export function generatePassword(length = 16): string {
  let out = "";
  while (out.length < length) {
    out += crypto.randomBytes(length).toString("base64url").replace(/[-_]/g, "");
  }
  return out.slice(0, length);
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_COST);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

let dummyHashPromise: Promise<string> | null = null;

/**
 * Porównanie z „atrapą” hasha dla nieistniejących/wyłączonych kont — czas
 * odpowiedzi jest wtedy taki sam jak dla istniejącego konta (brak wycieku
 * informacji o tym, czy e-mail jest zarejestrowany).
 */
export async function burnPasswordCheck(password: string): Promise<void> {
  dummyHashPromise ??= bcrypt.hash(crypto.randomBytes(16).toString("hex"), BCRYPT_COST);
  await bcrypt.compare(password, await dummyHashPromise);
}
