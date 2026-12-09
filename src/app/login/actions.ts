"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { createSessionToken, SESSION_COOKIE, SESSION_COOKIE_MAX_AGE } from "@/lib/session";
import { sanitizeNextPath } from "@/lib/safe-redirect";
import { formatRetryAfter, loginThrottle } from "@/lib/login-throttle";
import { getClientIp, resolveCookieSecure } from "@/lib/request-meta";
import { BCRYPT_COST, burnPasswordCheck, hashPassword, verifyPassword } from "@/lib/password";

export type LoginState = { error?: string };

const GENERIC_ERROR = "Nieprawidłowy e-mail lub hasło.";

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().min(1).max(254),
  password: z.string().min(1).max(1024),
  next: z.string().max(2048).optional(),
});

export async function login(_prevState: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = loginSchema.safeParse({
    email: formData.get("email") ?? "",
    password: formData.get("password") ?? "",
    next: typeof formData.get("next") === "string" ? formData.get("next") : undefined,
  });
  if (!parsed.success) {
    return { error: "Podaj adres e-mail i hasło." };
  }
  const { email, password } = parsed.data;
  const next = sanitizeNextPath(parsed.data.next);

  const headerStore = await headers();
  const ip = getClientIp(headerStore);

  const throttle = loginThrottle.check(ip, email);
  if (!throttle.allowed) {
    return {
      error: `Zbyt wiele nieudanych prób logowania. Spróbuj ponownie za ${formatRetryAfter(throttle.retryAfterMs)}.`,
    };
  }

  const user = await prisma.user.findUnique({
    where: { email },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      active: true,
      passwordHash: true,
      sessionVersion: true,
      clientId: true,
      client: { select: { active: true, slug: true } },
    },
  });

  // Dla nieistniejących i wyłączonych kont wykonujemy porównanie z atrapą hasha,
  // żeby czas odpowiedzi nie zdradzał, czy konto istnieje.
  const valid = user ? await verifyPassword(password, user.passwordHash) : (await burnPasswordCheck(password), false);
  const clientOk = !user || user.role !== "CLIENT" || Boolean(user.clientId && user.client?.active);

  if (!user || !valid || !user.active || !clientOk) {
    loginThrottle.recordFailure(ip, email);
    return { error: GENERIC_ERROR };
  }

  loginThrottle.recordSuccess(ip, email);

  // Stare hashe (niższy koszt bcrypt) przeliczamy przy udanym logowaniu.
  const upgradeHash = bcrypt.getRounds(user.passwordHash) < BCRYPT_COST;
  await prisma.user.update({
    where: { id: user.id },
    data: {
      lastLoginAt: new Date(),
      ...(upgradeHash ? { passwordHash: await hashPassword(password) } : {}),
    },
  });

  const token = await createSessionToken({
    sub: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    sv: user.sessionVersion,
  });

  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: resolveCookieSecure(headerStore),
    sameSite: "lax",
    maxAge: SESSION_COOKIE_MAX_AGE,
    path: "/",
  });

  // Klient bez wskazanej strony docelowej ląduje na swojej karcie klienta.
  if (user.role === "CLIENT" && next === "/" && user.client?.slug) redirect(`/klienci/${user.client.slug}`);
  redirect(next);
}

export async function logout() {
  const store = await cookies();
  store.delete(SESSION_COOKIE);
  redirect("/login");
}
