import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { LoginForm } from "@/components/LoginForm";
import { Tagline, TrinityEndorsement, Wordmark } from "@/components/brand/Brand";
import { ChannelOrbit } from "@/components/brand/ChannelOrbit";
import { sanitizeNextPath } from "@/lib/safe-redirect";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Logowanie" };

type SearchParams = Promise<{ next?: string | string[] }>;

const SCOPE = ["Sejm i RCL", "Dziennik Ustaw i M.P.", "EUR-Lex", "Komisje sejmowe", "Media", "Social media"];

export default async function LoginPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const sp = await searchParams;
  const next = sanitizeNextPath(sp.next);

  const user = await getCurrentUser();
  if (user) redirect(next);

  return (
    <div className="relative grid min-h-dvh lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      {/* Panel marki */}
      <section className="relative hidden overflow-hidden border-r border-border bg-surface lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(55%_55%_at_60%_55%,var(--glow),transparent_70%)]"
        />
        <Wordmark size="md" className="relative" />
        <div className="relative mx-auto w-full max-w-[440px]">
          <ChannelOrbit />
        </div>
        <div className="relative max-w-md">
          <p className="font-brand text-[2rem] font-medium leading-[1.15] tracking-[-0.01em] text-foreground">
            Wszystko, co dzieje się w legislacji i debacie publicznej — w jednym miejscu.
          </p>
          <ul className="mt-5 flex flex-wrap gap-1.5">
            {SCOPE.map((s) => (
              <li key={s} className="rounded-full border border-border bg-surface px-2.5 py-1 text-xs font-medium text-secondary">
                {s}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Formularz */}
      <section className="flex flex-col px-4 py-8 sm:px-8 lg:px-12">
        <div className="flex flex-1 flex-col items-center justify-center">
          <div className="w-full max-w-sm">
            <div className="flex flex-col items-center text-center lg:hidden">
              <div className="w-56">
                <ChannelOrbit tile="sm" />
              </div>
              <Wordmark size="lg" className="mt-4" />
            </div>
            <div className="mt-6 text-center lg:mt-0 lg:text-left">
              <h1 className="text-xl font-semibold tracking-[-0.01em] text-foreground">Zaloguj się</h1>
              <Tagline className="mt-1 block text-sm" />
            </div>
            <div className="mt-6 rounded-xl border border-border bg-surface p-5 shadow-sm sm:p-6">
              <LoginForm next={next} />
            </div>
            <p className="mt-4 text-center text-xs leading-relaxed text-muted">
              Dostęp dla zespołu Trinity Trust i klientów z aktywnym kontem. Problem z logowaniem? Skontaktuj się z
              administratorem.
            </p>
          </div>
        </div>
        <div className="flex justify-center pt-8">
          <TrinityEndorsement size="md" />
        </div>
      </section>
    </div>
  );
}
