/**
 * Ochrona logowania przed brute-force: licznik nieudanych prób z wykładniczo
 * rosnącą blokadą.
 *
 * Klucze:
 *  - IP + e-mail — główny limit (po kilku błędach blokada 2^n s, maks. 15 min),
 *  - sam e-mail — wyższy próg; chroni konto, gdy atakujący rotuje adresy IP
 *    (lub podszywa się pod nagłówki X-Forwarded-For),
 *  - samo IP — wyższy próg; utrudnia „password spraying” po wielu kontach.
 *
 * OGRANICZENIA: stan trzymany jest w pamięci procesu — wystarcza dla jednej
 * instancji (VPS z PM2 `instances: 1`, aplikacja desktopowa). Przy wielu
 * instancjach / serverless (Vercel) każda instancja liczy osobno, a restart
 * zeruje liczniki — wtedy należy przenieść stan do Redis/Postgresa albo
 * dodać limit na poziomie WAF/Nginx (`limit_req`).
 */

export type ThrottleRule = {
  /** Liczba nieudanych prób bez opóźnienia. */
  freeAttempts: number;
  /** Bazowe opóźnienie (ms) po przekroczeniu progu — rośnie ×2 z każdą kolejną porażką. */
  baseDelayMs: number;
  /** Maksymalna blokada (ms). */
  maxDelayMs: number;
};

export type ThrottleOptions = {
  ipEmail?: ThrottleRule;
  email?: ThrottleRule;
  ip?: ThrottleRule;
  /** Po tylu ms bez porażek licznik jest zapominany. */
  resetAfterMs?: number;
  /** Limit liczby wpisów (ochrona pamięci). */
  maxEntries?: number;
  now?: () => number;
};

type Entry = { failures: number; lastFailure: number; blockedUntil: number };

export type ThrottleCheck = { allowed: true } | { allowed: false; retryAfterMs: number };

const DEFAULTS = {
  ipEmail: { freeAttempts: 5, baseDelayMs: 1_000, maxDelayMs: 15 * 60_000 },
  email: { freeAttempts: 20, baseDelayMs: 5_000, maxDelayMs: 15 * 60_000 },
  ip: { freeAttempts: 50, baseDelayMs: 5_000, maxDelayMs: 15 * 60_000 },
  resetAfterMs: 60 * 60_000,
  maxEntries: 10_000,
} satisfies Required<Omit<ThrottleOptions, "now">>;

export function computeDelayMs(failures: number, rule: ThrottleRule): number {
  if (failures < rule.freeAttempts) return 0;
  const exponent = Math.min(failures - rule.freeAttempts, 30);
  return Math.min(rule.baseDelayMs * 2 ** exponent, rule.maxDelayMs);
}

export class LoginThrottle {
  private readonly entries = new Map<string, Entry>();
  private readonly opts: Required<Omit<ThrottleOptions, "now">>;
  private readonly now: () => number;

  constructor(options: ThrottleOptions = {}) {
    const { now, ...rest } = options;
    this.opts = { ...DEFAULTS, ...rest };
    this.now = now ?? Date.now;
  }

  private keys(ip: string, email: string): Array<[string, ThrottleRule]> {
    const e = email.trim().toLowerCase();
    return [
      [`ie:${ip}|${e}`, this.opts.ipEmail],
      [`e:${e}`, this.opts.email],
      [`i:${ip}`, this.opts.ip],
    ];
  }

  private get(key: string): Entry | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    const t = this.now();
    if (t - entry.lastFailure > this.opts.resetAfterMs && t >= entry.blockedUntil) {
      this.entries.delete(key);
      return undefined;
    }
    return entry;
  }

  /** Czy wolno teraz spróbować zalogować się danym e-mailem z danego IP. */
  check(ip: string, email: string): ThrottleCheck {
    const t = this.now();
    let retryAfterMs = 0;
    for (const [key] of this.keys(ip, email)) {
      const entry = this.get(key);
      if (entry && entry.blockedUntil > t) retryAfterMs = Math.max(retryAfterMs, entry.blockedUntil - t);
    }
    return retryAfterMs > 0 ? { allowed: false, retryAfterMs } : { allowed: true };
  }

  /** Rejestruje nieudaną próbę (także dla nieistniejących kont — żeby nie zdradzać ich istnienia). */
  recordFailure(ip: string, email: string): void {
    const t = this.now();
    for (const [key, rule] of this.keys(ip, email)) {
      const entry = this.get(key) ?? { failures: 0, lastFailure: t, blockedUntil: 0 };
      entry.failures += 1;
      entry.lastFailure = t;
      const delay = computeDelayMs(entry.failures, rule);
      entry.blockedUntil = delay > 0 ? t + delay : 0;
      this.entries.delete(key); // przenieś na koniec (kolejność wstawiania = LRU)
      this.entries.set(key, entry);
    }
    this.evictIfNeeded();
  }

  /** Po udanym logowaniu zeruje licznik dla pary IP+e-mail oraz dla e-maila. */
  recordSuccess(ip: string, email: string): void {
    const [ipEmail, emailOnly] = this.keys(ip, email);
    this.entries.delete(ipEmail[0]);
    this.entries.delete(emailOnly[0]);
  }

  size(): number {
    return this.entries.size;
  }

  private evictIfNeeded(): void {
    while (this.entries.size > this.opts.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }
}

/** Formatuje czas blokady po polsku (np. „30 s”, „2 min”). */
export function formatRetryAfter(ms: number): string {
  const seconds = Math.max(1, Math.ceil(ms / 1000));
  if (seconds < 60) return `${seconds} s`;
  return `${Math.ceil(seconds / 60)} min`;
}

const globalForThrottle = globalThis as unknown as { loginThrottle?: LoginThrottle };

/** Wspólna instancja dla procesu serwera. */
export const loginThrottle: LoginThrottle = globalForThrottle.loginThrottle ?? new LoginThrottle();
globalForThrottle.loginThrottle = loginThrottle;
