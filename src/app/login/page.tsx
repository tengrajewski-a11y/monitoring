import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { LoginForm } from "@/components/LoginForm";
import { Tagline, TrinityEndorsement, Wordmark } from "@/components/brand/Brand";
import { ChannelIcon } from "@/components/ui/ChannelIcon";
import { CHANNELS, CHANNEL_GROUP_LABEL, CHANNEL_ORDER, type ChannelGroup } from "@/lib/channels";
import { sanitizeNextPath } from "@/lib/safe-redirect";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Logowanie" };

type SearchParams = Promise<{ next?: string | string[] }>;

const GROUPS = Object.keys(CHANNEL_GROUP_LABEL) as ChannelGroup[];

/** Spis źródeł — jak w nocie metodologicznej raportu (zamiast „orbity”). */
function SourceIndex() {
  return (
    <dl className="grid grid-cols-2 gap-x-8 gap-y-5">
      {GROUPS.map((g) => (
        <div key={g} className="min-w-0">
          <dt className="border-b border-border pb-1.5 text-[0.6875rem] font-semibold uppercase tracking-[0.1em] text-muted">
            {CHANNEL_GROUP_LABEL[g]}
          </dt>
          <dd className="mt-2">
            <ul className="flex flex-col gap-1.5">
              {CHANNEL_ORDER.filter((id) => CHANNELS[id].group === g)
                .slice(0, g === "social" ? 4 : undefined)
                .map((id) => (
                  <li key={id} className="flex items-center gap-2 text-[0.8125rem] text-secondary">
                    <ChannelIcon channel={id} size="xs" />
                    <span className="truncate">{CHANNELS[id].label}</span>
                  </li>
                ))}
              {g === "social" && <li className="pl-7 text-xs text-muted">i kolejne platformy</li>}
            </ul>
          </dd>
        </div>
      ))}
    </dl>
  );
}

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
      {/* Panel produktu: marka, obietnica, spis źródeł, rekomendacja Trinity Trust */}
      <section className="relative hidden overflow-hidden border-r border-border bg-surface lg:flex lg:flex-col lg:justify-between lg:gap-10 lg:p-12 xl:p-14">
        <span aria-hidden="true" className="absolute inset-y-0 left-0 w-1 bg-brass" />
        <div className="flex items-center justify-between gap-6">
          <Wordmark size="md" />
          <span className="text-[0.6875rem] font-semibold uppercase tracking-[0.12em] text-muted">Public affairs · Legal intelligence</span>
        </div>

        <div className="max-w-xl">
          <p className="font-brand text-[2.375rem] font-medium leading-[1.12] tracking-[-0.015em] text-foreground text-balance">
            Legislacja, parlament i debata publiczna — w jednym, uporządkowanym przeglądzie.
          </p>
          <p className="mt-4 max-w-lg text-[0.9375rem] leading-relaxed text-secondary text-pretty">
            Projekty ustaw i rozporządzeń, prace komisji, akty prawa UE oraz media — przypisane do branż Twoich klientów i
            śledzone od pierwszego czytania do publikacji.
          </p>
          <div className="mt-8 rounded-lg border border-border bg-background/60 p-5">
            <SourceIndex />
          </div>
        </div>

        <div className="flex items-end justify-between gap-6 border-t border-border pt-6">
          <TrinityEndorsement size="md" label="Produkt" />
          <Tagline className="text-xs" />
        </div>
      </section>

      {/* Formularz */}
      <section className="flex flex-col px-4 py-8 sm:px-8 lg:px-12">
        <div className="flex flex-1 flex-col items-center justify-center">
          <div className="w-full max-w-sm">
            <div className="flex flex-col items-center text-center lg:hidden">
              <Wordmark size="lg" />
              <Tagline className="mt-2 block text-sm" />
            </div>
            <div className="mt-8 text-center lg:mt-0 lg:text-left">
              <h1 className="font-brand text-[1.75rem] font-medium leading-tight tracking-[-0.01em] text-foreground">
                Zaloguj się
              </h1>
              <p className="mt-1 text-sm text-muted">Monitoring dla zespołu i klientów Trinity Trust.</p>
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
        <div className="flex flex-col items-center gap-3 pt-8 lg:hidden">
          <TrinityEndorsement size="md" label="Produkt" />
        </div>
      </section>
    </div>
  );
}
