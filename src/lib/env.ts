/**
 * Walidacja zmiennych środowiskowych (zod) z czytelnymi komunikatami po polsku.
 *
 * Wywoływana przy starcie serwera (`src/instrumentation.ts` → `assertEnv()`),
 * dzięki czemu brakująca/słaba konfiguracja zatrzymuje aplikację od razu,
 * a nie przy pierwszym logowaniu. Moduł jest „czysty” (bez importów Next.js),
 * więc da się go testować jednostkowo i używać w skryptach `tsx`.
 */
import { z } from "zod";

/** Minimalna długość AUTH_SECRET (HS256 — klucz powinien mieć ≥ 256 bitów entropii). */
export const AUTH_SECRET_MIN_LENGTH = 32;

/** Wartości przykładowe z `.env.example` / dokumentacji — nie mogą trafić na produkcję. */
const PLACEHOLDER_SECRETS = new Set([
  "zmien-mnie-na-losowy-ciag-znakow",
  "zmien-mnie",
  "changeme",
  "secret",
]);

/**
 * Sprawdza siłę AUTH_SECRET. Zwraca komunikat błędu po polsku albo null, gdy sekret jest OK.
 * Wspólne dla walidacji przy starcie i dla `session.ts` (fail-fast przy podpisywaniu tokenów).
 */
export function checkAuthSecret(secret: string | undefined): string | null {
  if (!secret || secret.trim() === "") {
    return (
      "Brak zmiennej środowiskowej AUTH_SECRET — jest wymagana do logowania. " +
      "Wygeneruj losowy ciąg (np. `openssl rand -base64 32`) i ustaw ją w .env / w panelu hostingu."
    );
  }
  if (PLACEHOLDER_SECRETS.has(secret.trim().toLowerCase())) {
    return (
      "AUTH_SECRET ma wartość przykładową z .env.example — ustaw własny losowy ciąg " +
      "(np. `openssl rand -base64 32`)."
    );
  }
  if (secret.length < AUTH_SECRET_MIN_LENGTH) {
    return (
      `AUTH_SECRET jest za krótki (${secret.length} znaków, wymagane min. ${AUTH_SECRET_MIN_LENGTH}). ` +
      "Wygeneruj nowy, np. `openssl rand -base64 32`."
    );
  }
  if (new Set(secret).size < 8) {
    return "AUTH_SECRET ma zbyt małą różnorodność znaków — użyj losowego ciągu (np. `openssl rand -base64 32`).";
  }
  return null;
}

const optionalSecret = (name: string) =>
  z
    .string()
    .optional()
    .transform((v) => (v && v.trim() !== "" ? v : undefined))
    .refine((v) => v === undefined || v.length >= 16, {
      message: `${name} musi mieć co najmniej 16 znaków (wygeneruj np. \`openssl rand -hex 24\`).`,
    });

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).optional(),

  DATABASE_URL: z
    .string({ error: "Brak zmiennej DATABASE_URL — connection string do bazy PostgreSQL." })
    .min(1, "Brak zmiennej DATABASE_URL — connection string do bazy PostgreSQL.")
    .refine((v) => /^postgres(ql)?:\/\//.test(v), {
      message:
        "DATABASE_URL musi być adresem PostgreSQL (postgresql://użytkownik:hasło@host:5432/baza).",
    }),

  AUTH_SECRET: z
    .string({ error: checkAuthSecret(undefined) ?? "Brak zmiennej AUTH_SECRET." })
    .superRefine((v, ctx) => {
      const problem = checkAuthSecret(v);
      if (problem) ctx.addIssue({ code: "custom", message: problem });
    }),

  /** Sekret dla wywołań POST /api/ingest z zewnętrznego crona (nagłówek x-ingest-secret). */
  INGEST_SECRET: optionalSecret("INGEST_SECRET"),
  /** Sekret Vercel Cron (Vercel wysyła `Authorization: Bearer <CRON_SECRET>`). */
  CRON_SECRET: optionalSecret("CRON_SECRET"),

  /** Co ile minut uruchamiać automatyczny import (VPS/desktop). Puste = wyłączone. */
  INGEST_INTERVAL_MINUTES: z
    .string()
    .optional()
    .transform((v) => (v && v.trim() !== "" ? v.trim() : undefined))
    .refine((v) => v === undefined || /^\d+$/.test(v), {
      message: "INGEST_INTERVAL_MINUTES musi być liczbą całkowitą minut (np. 60).",
    })
    .transform((v) => (v === undefined ? undefined : Number(v)))
    .refine((v) => v === undefined || (v >= 5 && v <= 7 * 24 * 60), {
      message: "INGEST_INTERVAL_MINUTES musi mieścić się w zakresie 5–10080 minut.",
    }),

  /** Flaga `Secure` ciasteczka sesji: auto (wg protokołu żądania), true, false. */
  COOKIE_SECURE: z
    .string()
    .optional()
    .transform((v) => (v && v.trim() !== "" ? v.trim().toLowerCase() : "auto"))
    .refine((v) => ["auto", "true", "false", "1", "0"].includes(v), {
      message: 'COOKIE_SECURE może mieć wartość "auto", "true" albo "false".',
    }),

  // --- Monitoring mediów (wszystkie opcjonalne; szczegóły: docs/media-sources.md) ---
  /** Sekret endpointu POST /api/media/import (nagłówek x-import-secret). Puste = endpoint wyłączony. */
  MEDIA_IMPORT_SECRET: optionalSecret("MEDIA_IMPORT_SECRET"),
  /** Klucz API Composio (composio.dev) — X, Facebook, LinkedIn, Serper News itd. */
  COMPOSIO_API_KEY: z.string().optional(),
  /** Twardy limit wywołań narzędzi Composio na jeden przebieg importu (domyślnie 8). */
  COMPOSIO_MAX_REQUESTS_PER_RUN: z
    .string()
    .optional()
    .refine((v) => v === undefined || v.trim() === "" || /^\d+$/.test(v.trim()), {
      message: "COMPOSIO_MAX_REQUESTS_PER_RUN musi być liczbą całkowitą ≥ 0 (np. 8).",
    }),
  /** Token API Apify (apify.com) — aktory FB/IG/LinkedIn/TikTok. */
  APIFY_TOKEN: z.string().optional(),
  /** Wyłącznik importu mediów w harmonogramie ("off"). */
  MEDIA_MONITORING: z
    .string()
    .optional()
    .refine((v) => v === undefined || ["", "on", "off"].includes(v.trim().toLowerCase()), {
      message: 'MEDIA_MONITORING może mieć wartość "on" albo "off".',
    }),

  OPENAI_API_KEY: z.string().optional(),
  OPENAI_TRANSCRIBE_MODEL: z.string().optional(),

  // ─── Wyszukiwanie kontekstowe (/szukaj) — wszystko opcjonalne ─────────────
  /** Dostawca osadzeń: local (domyślnie, CPU, bez klucza), openai (płatny, OPENAI_API_KEY), none (tylko FTS). */
  EMBEDDINGS_PROVIDER: z
    .string()
    .optional()
    .transform((v) => (v && v.trim() !== "" ? v.trim().toLowerCase() : undefined))
    .refine((v) => v === undefined || ["local", "openai", "none"].includes(v), {
      message: 'EMBEDDINGS_PROVIDER może mieć wartość "local", "openai" albo "none".',
    }),
  EMBEDDINGS_MODEL: z.string().optional(),
  EMBEDDINGS_DIMS: z
    .string()
    .optional()
    .refine((v) => !v || /^\d+$/.test(v.trim()), { message: "EMBEDDINGS_DIMS musi być liczbą całkowitą." }),
  EMBEDDINGS_DTYPE: z.string().optional(),
  EMBEDDINGS_CACHE_DIR: z.string().optional(),
  SEARCH_VECTOR_MAX_DISTANCE: z
    .string()
    .optional()
    .refine((v) => !v || (Number(v) > 0 && Number(v) <= 2), {
      message: "SEARCH_VECTOR_MAX_DISTANCE musi być liczbą z zakresu (0, 2] (odległość kosinusowa).",
    }),
  SEARCH_INDEX_AFTER_INGEST: z.string().optional(),
});

export type AppEnv = z.infer<typeof envSchema>;

export type EnvValidationResult =
  | { ok: true; env: AppEnv; warnings: string[] }
  | { ok: false; errors: string[]; warnings: string[] };

/** Waliduje podany zestaw zmiennych (domyślnie `process.env`). Nie rzuca wyjątków. */
export function validateEnv(source: Record<string, string | undefined> = process.env): EnvValidationResult {
  const warnings: string[] = [];
  const parsed = envSchema.safeParse(source);

  if (source.ADMIN_PASSWORD && source.ADMIN_PASSWORD.length < 12) {
    warnings.push(
      "ADMIN_PASSWORD (używane tylko przez `npm run db:seed`) ma mniej niż 12 znaków — ustaw dłuższe hasło.",
    );
  }

  if (!parsed.success) {
    const errors = parsed.error.issues.map((issue) => {
      const key = issue.path.join(".") || "(env)";
      return `${key}: ${issue.message}`;
    });
    return { ok: false, errors, warnings };
  }

  const env = parsed.data;
  if (env.EMBEDDINGS_PROVIDER === "openai" && !env.OPENAI_API_KEY) {
    warnings.push(
      "EMBEDDINGS_PROVIDER=openai bez OPENAI_API_KEY — wyszukiwanie semantyczne wyłączone (działa tylko pełnotekstowe). Ustaw EMBEDDINGS_PROVIDER=local, aby liczyć osadzenia lokalnie i bezpłatnie.",
    );
  }
  if (env.NODE_ENV === "production" && !env.INGEST_SECRET && !env.CRON_SECRET && !env.INGEST_INTERVAL_MINUTES) {
    warnings.push(
      "Nie ustawiono INGEST_INTERVAL_MINUTES ani INGEST_SECRET/CRON_SECRET — dane odświeżą się tylko ręcznie (przycisk „Odśwież dane”).",
    );
  }
  return { ok: true, env, warnings };
}

/** Formatuje błędy walidacji w jeden czytelny komunikat. */
export function formatEnvErrors(errors: string[]): string {
  return [
    "Nieprawidłowa konfiguracja środowiska (zmienne w .env / panelu hostingu):",
    ...errors.map((e) => `  • ${e}`),
    "Zobacz .env.example oraz README (sekcja „Zmienne środowiskowe”).",
  ].join("\n");
}

/**
 * Waliduje `process.env` i rzuca wyjątek z czytelnym komunikatem, jeśli konfiguracja jest błędna.
 * Ostrzeżenia wypisuje na konsolę.
 */
export function assertEnv(source: Record<string, string | undefined> = process.env): AppEnv {
  const result = validateEnv(source);
  for (const w of result.warnings) console.warn(`[env] Ostrzeżenie: ${w}`);
  if (!result.ok) {
    throw new Error(formatEnvErrors(result.errors));
  }
  return result.env;
}
