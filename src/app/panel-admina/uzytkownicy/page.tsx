import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { CreateUserForm } from "@/components/admin/CreateUserForm";
import { UserRow } from "@/components/admin/UserRow";
import { Section, Table, Th } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function UzytkownicyPage() {
  // Layout nie jest barierą bezpieczeństwa (nie renderuje się ponownie przy nawigacji) — sprawdzamy w stronie.
  await requireAdmin();

  const [users, clients] = await Promise.all([
    prisma.user.findMany({
      orderBy: { createdAt: "asc" },
      select: { id: true, email: true, name: true, role: true, clientId: true, active: true },
    }),
    prisma.client.findMany({ orderBy: { name: "asc" } }),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <CreateUserForm clients={clients} />

      <Section title={`Wszyscy użytkownicy (${users.length})`}>
        <Table>
          <thead>
            <tr>
              <Th>Użytkownik</Th>
              <Th>Rola</Th>
              <Th className="text-right">Status</Th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <UserRow
                key={u.id}
                user={{
                  id: u.id,
                  email: u.email,
                  name: u.name,
                  role: u.role,
                  clientId: u.clientId,
                  active: u.active,
                }}
                clients={clients}
              />
            ))}
          </tbody>
        </Table>
      </Section>
    </div>
  );
}
