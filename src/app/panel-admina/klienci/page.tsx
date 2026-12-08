import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { CreateClientForm } from "@/components/admin/CreateClientForm";
import { ClientCard } from "@/components/admin/ClientCard";
import { EmptyState } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function KlienciPage() {
  // Layout nie jest barierą bezpieczeństwa (nie renderuje się ponownie przy nawigacji) — sprawdzamy w stronie.
  await requireAdmin();

  const [clients, domains] = await Promise.all([
    prisma.client.findMany({
      orderBy: { name: "asc" },
      include: { domains: { select: { domainId: true } } },
    }),
    prisma.domain.findMany({ where: { active: true }, orderBy: { order: "asc" } }),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <CreateClientForm />

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {clients.map((client) => (
          <ClientCard
            key={client.id}
            client={{
              id: client.id,
              name: client.name,
              active: client.active,
              domainIds: client.domains.map((d) => d.domainId),
            }}
            domains={domains}
          />
        ))}
        {clients.length === 0 && (
          <EmptyState className="col-span-full" title="Brak klientów" description="Dodaj pierwszego klienta powyżej." />
        )}
      </div>
    </div>
  );
}
