"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";

const idSchema = z.string().trim().min(1).max(64);

function str(value: FormDataEntryValue | null): string | undefined {
  return typeof value === "string" ? value : undefined;
}

const updateDomainSchema = z.object({
  id: idSchema,
  name: z.string().trim().min(1).max(100),
  description: z
    .string()
    .trim()
    .max(1000)
    .optional()
    .transform((v) => (v ? v : null)),
  // Kolor trafia do atrybutu style — dopuszczamy wyłącznie #RRGGBB (brak wstrzykiwania CSS).
  color: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional()
    .transform((v) => v ?? "#111111"),
});

export async function updateDomain(formData: FormData) {
  await requireAdmin();

  const parsed = updateDomainSchema.safeParse({
    id: str(formData.get("id")),
    name: str(formData.get("name")) ?? "",
    description: str(formData.get("description")),
    color: str(formData.get("color")),
  });
  if (!parsed.success) return;
  const { id, name, description, color } = parsed.data;

  const exists = await prisma.domain.findUnique({ where: { id }, select: { id: true } });
  if (!exists) return;

  await prisma.domain.update({
    where: { id },
    data: { name, description, color },
  });
  revalidatePath("/panel-admina/dziedziny");
  revalidatePath("/dziedziny");
}

export async function toggleDomainActive(formData: FormData) {
  await requireAdmin();
  const id = idSchema.parse(str(formData.get("id")));
  const domain = await prisma.domain.findUnique({ where: { id } });
  if (!domain) return;
  await prisma.domain.update({ where: { id }, data: { active: !domain.active } });
  revalidatePath("/panel-admina/dziedziny");
  revalidatePath("/dziedziny");
}
