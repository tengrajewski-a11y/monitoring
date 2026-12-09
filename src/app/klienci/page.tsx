import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BriefcaseBusiness } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { isStaffRole } from "@/lib/roles";
import { getClientsOverview, ownClientSlug } from "@/lib/clients/card";
import { pluralizePL } from "@/lib/labels";
import { Badge, DomainChip, EmptyState, LinkCard, PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Klienci" };

export default async function ClientsPage() {
  const user = await requireUser();
  // Klient ma jedną kartę — swoją.
  if (!isStaffRole(user.role)) {
    const slug = await ownClientSlug(user);
    if (slug) redirect(`/klienci/${slug}`);
  }
  const clients = await getClientsOverview(user);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Agencja"
        title="Karty klientów"
        description="Wszystko o kliencie w jednym miejscu: wzmianki o marce, jego branże i istotne zdarzenia legislacyjne, nadchodzące posiedzenia komisji, wpisy z dziennika, interesariusze i procesy."
      />
      {clients.length === 0 ? (
        <EmptyState
          icon={<BriefcaseBusiness size={18} aria-hidden="true" />}
          title="Brak klientów"
          description="Klientów dodaje administrator w Panelu admina (Klienci), a frazy marki — w zakładce Frazy."
        />
      ) : (
        <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {clients.map((c) => (
            <li key={c.id}>
              <LinkCard href={`/klienci/${c.slug}`} className="flex h-full flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-foreground">{c.name}</span>
                  {!c.active && <Badge tone="warning">Nieaktywny</Badge>}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {c.domains.map((d) => (
                    <DomainChip key={d.id} name={d.name} color={d.color} size="xs" />
                  ))}
                  {c.domains.length === 0 && <span className="text-xs text-muted">Brak przypisanych dziedzin</span>}
                </div>
                <p className="mt-auto text-[0.8125rem] text-muted">
                  {c.mentions} {pluralizePL(c.mentions, "wzmianka", "wzmianki", "wzmianek")} o marce ·{" "}
                  {c.phrases.length} {pluralizePL(c.phrases.length, "fraza", "frazy", "fraz")} ·{" "}
                  {c._count.journalEntries} {pluralizePL(c._count.journalEntries, "wpis", "wpisy", "wpisów")} ·{" "}
                  {c._count.trackedProcesses} {pluralizePL(c._count.trackedProcesses, "proces", "procesy", "procesów")}
                </p>
              </LinkCard>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
