"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";

const idSchema = z.string().trim().min(1).max(64);

function str(value: FormDataEntryValue | null): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 60);
}

export type CreateClientState = { error?: string };

const createClientSchema = z.object({
  name: z.string().trim().min(1, "Podaj nazwę klienta.").max(200, "Nazwa klienta może mieć maks. 200 znaków."),
});

export async function createClient(
  _prevState: CreateClientState,
  formData: FormData,
): Promise<CreateClientState> {
  await requireAdmin();

  const parsed = createClientSchema.safeParse({ name: str(formData.get("name")) ?? "" });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Nieprawidłowe dane." };
  const { name } = parsed.data;

  const baseSlug = slugify(name) || "klient";
  let slug = baseSlug;
  let i = 1;
  while (await prisma.client.findUnique({ where: { slug } })) {
    slug = `${baseSlug}-${++i}`;
  }

  await prisma.client.create({ data: { name, slug } });
  revalidatePath("/panel-admina/klienci");
  return {};
}

export async function toggleClientActive(formData: FormData) {
  await requireAdmin();
  const id = idSchema.parse(str(formData.get("id")));
  const client = await prisma.client.findUnique({ where: { id } });
  if (!client) return;
  // Wyłączenie klienta blokuje logowanie i sesje jego użytkowników (sprawdzane w getCurrentUser).
  await prisma.client.update({ where: { id }, data: { active: !client.active } });
  revalidatePath("/panel-admina/klienci");
}

export async function updateClientDomains(formData: FormData) {
  await requireAdmin();
  const clientId = idSchema.parse(str(formData.get("clientId")));
  const requested = z
    .array(idSchema)
    .max(200)
    .parse(formData.getAll("domainIds").map((v) => (typeof v === "string" ? v : "")));

  const client = await prisma.client.findUnique({ where: { id: clientId }, select: { id: true } });
  if (!client) return;
  // Tylko istniejące dziedziny (zapobiega błędom FK i wstrzykiwaniu dowolnych identyfikatorów).
  const domains = await prisma.domain.findMany({
    where: { id: { in: [...new Set(requested)] } },
    select: { id: true },
  });

  await prisma.$transaction([
    prisma.clientDomain.deleteMany({ where: { clientId } }),
    prisma.clientDomain.createMany({
      data: domains.map((d) => ({ clientId, domainId: d.id })),
    }),
  ]);
  revalidatePath("/panel-admina/klienci");
}
