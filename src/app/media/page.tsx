import type { Metadata } from "next";
import { Newspaper } from "lucide-react";
import { CHANNELS, type ChannelId } from "@/lib/channels";
import { ChannelIcon, EmptyState, PageHeader, Section } from "@/components/ui";

export const metadata: Metadata = { title: "Media" };

const PLANNED: ChannelId[] = ["MEDIA", "X", "FACEBOOK", "LINKEDIN", "TELEGRAM", "YOUTUBE", "MASTODON", "BLUESKY"];

export default function MediaPage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Media"
        title="Monitoring mediów"
        description="Prasa, portale branżowe i media społecznościowe — z tym samym podziałem na dziedziny i klientów co monitoring legislacyjny."
      />

      <EmptyState
        icon={<Newspaper size={18} aria-hidden="true" />}
        title="Moduł mediów jest w przygotowaniu"
        description="Źródło danych „Media” istnieje już w modelu danych. Wzmianki pojawią się tutaj i na pulpicie, gdy tylko zostaną podłączone kanały poniżej."
      />

      <Section title="Planowane kanały" description="Każdy kanał trafi do wspólnej osi „Co się zmieniło”.">
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {PLANNED.map((id) => (
            <li key={id} className="flex items-center gap-3 rounded-lg border border-border bg-surface p-3 shadow-xs">
              <ChannelIcon channel={id} size="lg" />
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground">{CHANNELS[id].label}</p>
                <p className="truncate text-xs text-muted">{CHANNELS[id].description}</p>
              </div>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}
