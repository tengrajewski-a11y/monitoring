"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { changeUserRole, createUserAccount, toggleUserActiveById, UserAdminError } from "@/lib/users";

const idSchema = z.string().trim().min(1).max(64);
const roleSchema = z.enum(["AGENCY", "ADMIN", "CLIENT"], { error: "Nieprawidłowa rola." });
const optionalId = z
  .string()
  .trim()
  .max(64)
  .optional()
  .transform((v) => (v ? v : null));

const createUserSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, "Podaj adres e-mail.")
    .max(254, "Adres e-mail jest za długi.")
    .pipe(z.email({ error: "Podaj poprawny adres e-mail." })),
  name: z
    .string()
    .trim()
    .max(120, "Imię i nazwisko może mieć maks. 120 znaków.")
    .optional()
    .transform((v) => (v ? v : null)),
  role: roleSchema,
  clientId: optionalId,
});

const updateRoleSchema = z.object({ id: idSchema, role: roleSchema, clientId: optionalId });

function str(value: FormDataEntryValue | null): string | undefined {
  return typeof value === "string" ? value : undefined;
}

export type CreateUserState = {
  error?: string;
  success?: { email: string; password: string };
};

export async function createUser(
  _prevState: CreateUserState,
  formData: FormData,
): Promise<CreateUserState> {
  await requireAdmin();

  const parsed = createUserSchema.safeParse({
    email: str(formData.get("email")) ?? "",
    name: str(formData.get("name")),
    role: str(formData.get("role")) ?? "AGENCY",
    clientId: str(formData.get("clientId")),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Nieprawidłowe dane." };

  try {
    const created = await createUserAccount(parsed.data);
    revalidatePath("/panel-admina/uzytkownicy");
    return { success: { email: created.email, password: created.password } };
  } catch (err) {
    if (err instanceof UserAdminError) return { error: err.message };
    if (typeof err === "object" && err && "code" in err && err.code === "P2002") {
      return { error: "Użytkownik z tym adresem e-mail już istnieje." };
    }
    throw err;
  }
}

export async function toggleUserActive(formData: FormData) {
  const admin = await requireAdmin();
  const id = idSchema.parse(str(formData.get("id")));
  await toggleUserActiveById(admin.sub, id);
  revalidatePath("/panel-admina/uzytkownicy");
}

export async function updateUserRole(formData: FormData) {
  const admin = await requireAdmin();
  const { id, role, clientId } = updateRoleSchema.parse({
    id: str(formData.get("id")),
    role: str(formData.get("role")),
    clientId: str(formData.get("clientId")),
  });
  await changeUserRole(admin.sub, id, role, clientId);
  revalidatePath("/panel-admina/uzytkownicy");
}
