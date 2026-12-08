"use server";

import { cookies, headers } from "next/headers";
import { refresh } from "next/cache";
import { requireUser } from "@/lib/auth";
import { getDomains } from "@/lib/queries";
import { DOMAIN_FILTER_COOKIE, DOMAIN_FILTER_MAX_AGE, parseDomainCookie } from "@/lib/domain-filter";
import { resolveCookieSecure } from "@/lib/request-meta";

/**
 * Zapisuje globalny filtr branż (lista slugów) w ciasteczku i odświeża bieżący
 * widok. Dane wejściowe są niezaufane: akceptujemy tylko slugi dziedzin
 * widocznych dla zalogowanego użytkownika. Pusta lista lub wszystkie
 * dziedziny = brak filtra (ciasteczko usuwane).
 */
export async function setDomainFilter(slugs: unknown): Promise<{ ok: boolean; slugs: string[] }> {
  const user = await requireUser();
  const list = Array.isArray(slugs) ? slugs.filter((s): s is string => typeof s === "string").slice(0, 50) : [];
  const visible = new Set((await getDomains(user)).map((d) => d.slug));
  const clean = parseDomainCookie(list.join(",")).filter((s) => visible.has(s));

  const store = await cookies();
  if (clean.length === 0 || clean.length >= visible.size) {
    store.delete(DOMAIN_FILTER_COOKIE);
  } else {
    store.set(DOMAIN_FILTER_COOKIE, clean.join(","), {
      path: "/",
      maxAge: DOMAIN_FILTER_MAX_AGE,
      sameSite: "lax",
      httpOnly: true,
      secure: resolveCookieSecure(await headers()),
    });
  }
  refresh();
  return { ok: true, slugs: clean.length >= visible.size ? [] : clean };
}
