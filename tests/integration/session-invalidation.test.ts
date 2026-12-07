import { beforeEach, describe, expect, it } from "vitest";
import { hasTestDb, prisma, resetDb } from "./helpers";
import { createSessionToken } from "../../src/lib/session";
import { loadSessionUser } from "../../src/lib/session-user";
import {
  UserAdminError,
  changeUserRole,
  createUserAccount,
  revokeUserSessions,
  toggleUserActiveById,
} from "../../src/lib/users";

async function tokenFor(userId: string) {
  const u = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  return createSessionToken({ sub: u.id, email: u.email, name: u.name, role: u.role, sv: u.sessionVersion });
}

describe.skipIf(!hasTestDb)("unieważnianie sesji (konto wyłączone / usunięte / zmiana roli)", () => {
  let adminId: string;
  let agencyId: string;
  let clientId: string;

  beforeEach(async () => {
    await resetDb();
    const client = await prisma.client.create({ data: { name: "Klient", slug: "klient" } });
    clientId = client.id;
    adminId = (await createUserAccount({ email: "admin@test.pl", name: "Admin", role: "ADMIN", clientId: null })).id;
    agencyId = (await createUserAccount({ email: "agencja@test.pl", name: null, role: "AGENCY", clientId: null })).id;
  });

  it("ważny token aktywnego użytkownika daje dostęp (rola z bazy)", async () => {
    const user = await loadSessionUser(await tokenFor(agencyId));
    expect(user).toMatchObject({ sub: agencyId, role: "AGENCY", clientId: null });
  });

  it("wyłączenie konta natychmiast unieważnia istniejącą sesję — także po ponownym włączeniu", async () => {
    const token = await tokenFor(agencyId);
    await toggleUserActiveById(adminId, agencyId); // wyłącz
    expect(await loadSessionUser(token)).toBeNull();

    await toggleUserActiveById(adminId, agencyId); // włącz ponownie
    expect(await loadSessionUser(token)).toBeNull(); // stary token ma nieaktualną wersję
    expect(await loadSessionUser(await tokenFor(agencyId))).not.toBeNull();
  });

  it("zmiana roli unieważnia sesję", async () => {
    const token = await tokenFor(agencyId);
    await changeUserRole(adminId, agencyId, "CLIENT", clientId);
    expect(await loadSessionUser(token)).toBeNull();
    expect(await loadSessionUser(await tokenFor(agencyId))).toMatchObject({ role: "CLIENT", clientId });
  });

  it("usunięcie konta unieważnia sesję", async () => {
    const token = await tokenFor(agencyId);
    await prisma.user.delete({ where: { id: agencyId } });
    expect(await loadSessionUser(token)).toBeNull();
  });

  it("revokeUserSessions wylogowuje ze wszystkich urządzeń", async () => {
    const token = await tokenFor(agencyId);
    await revokeUserSessions(agencyId);
    expect(await loadSessionUser(token)).toBeNull();
  });

  it("wyłączenie klienta blokuje sesje jego użytkowników", async () => {
    const clientUser = await createUserAccount({ email: "k@test.pl", name: null, role: "CLIENT", clientId });
    const token = await tokenFor(clientUser.id);
    expect(await loadSessionUser(token)).not.toBeNull();
    await prisma.client.update({ where: { id: clientId }, data: { active: false } });
    expect(await loadSessionUser(token)).toBeNull();
  });

  it("token z rolą niezgodną z bazą jest odrzucany", async () => {
    const forged = await createSessionToken({ sub: agencyId, email: "agencja@test.pl", name: null, role: "ADMIN", sv: 0 });
    expect(await loadSessionUser(forged)).toBeNull();
  });

  it("chroni przed wyłączeniem siebie i ostatniego administratora", async () => {
    await expect(toggleUserActiveById(adminId, adminId)).rejects.toThrow(UserAdminError);
    await expect(changeUserRole(adminId, adminId, "AGENCY", null)).rejects.toThrow(/sobie/);

    const otherAdmin = await createUserAccount({ email: "admin2@test.pl", name: null, role: "ADMIN", clientId: null });
    await toggleUserActiveById(otherAdmin.id, adminId); // drugi admin wyłącza pierwszego — OK
    await expect(changeUserRole(adminId, otherAdmin.id, "AGENCY", null)).rejects.toThrow(/ostatniemu/);
  });

  it("tworzenie konta: hasło zgodne z polityką, hash bcrypt cost 12, wymagany klient dla roli CLIENT", async () => {
    const created = await createUserAccount({ email: "nowy@test.pl", name: null, role: "AGENCY", clientId: null });
    expect(created.password).toHaveLength(16);
    const saved = await prisma.user.findUniqueOrThrow({ where: { id: created.id } });
    expect(saved.passwordHash).toMatch(/^\$2[aby]\$12\$/);

    await expect(createUserAccount({ email: "k2@test.pl", name: null, role: "CLIENT", clientId: null })).rejects.toThrow(
      /wybierz klienta/,
    );
    await expect(createUserAccount({ email: "nowy@test.pl", name: null, role: "AGENCY", clientId: null })).rejects.toThrow(
      /już istnieje/,
    );
    await expect(
      createUserAccount({ email: "slabe@test.pl", name: null, role: "AGENCY", clientId: null, password: "krotkie" }),
    ).rejects.toThrow(/12 znaków/);
  });
});
