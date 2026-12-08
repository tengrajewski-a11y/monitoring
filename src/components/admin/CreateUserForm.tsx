"use client";

import { useActionState, useState } from "react";
import { CircleCheck, UserPlus } from "lucide-react";
import { createUser, type CreateUserState } from "@/app/panel-admina/uzytkownicy/actions";
import { Card } from "../ui/Card";
import { Field, FormMessage, Input, Select } from "../ui/Input";
import { buttonClasses } from "../ui/Button";

const initialState: CreateUserState = {};

type ClientOption = { id: string; name: string };

export function CreateUserForm({ clients }: { clients: ClientOption[] }) {
  const [state, formAction, pending] = useActionState(createUser, initialState);
  const [role, setRole] = useState("AGENCY");

  return (
    <Card>
      <h2 className="text-[0.9375rem] font-semibold text-foreground">Nowy użytkownik</h2>

      {state.success ? (
        <div role="status" className="mt-4 rounded-lg border border-success/25 bg-success-soft p-4 text-sm">
          <p className="inline-flex items-center gap-2 font-semibold text-success">
            <CircleCheck size={16} aria-hidden="true" />
            Konto utworzone
          </p>
          <dl className="mt-2 grid gap-1 text-foreground">
            <div>
              <dt className="inline text-muted">E-mail: </dt>
              <dd className="inline font-medium">{state.success.email}</dd>
            </div>
            <div>
              <dt className="inline text-muted">Hasło startowe: </dt>
              <dd className="inline select-all rounded bg-surface px-1.5 py-0.5 font-mono">{state.success.password}</dd>
            </div>
          </dl>
          <p className="mt-2 text-xs text-secondary">
            Przekaż to hasło użytkownikowi teraz — nie da się go już później podejrzeć (jest zahashowane w bazie).
          </p>
        </div>
      ) : (
        <form action={formAction} className="mt-4 flex flex-col gap-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="E-mail" htmlFor="new-email">
              <Input id="new-email" name="email" type="email" required autoComplete="off" />
            </Field>
            <Field label="Imię i nazwisko (opcjonalnie)" htmlFor="new-name">
              <Input id="new-name" name="name" type="text" autoComplete="off" />
            </Field>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Rola" htmlFor="new-role">
              <Select
                id="new-role"
                name="role"
                value={role}
                onChange={(e) => setRole(e.target.value)}
                wrapperClassName="w-full"
              >
                <option value="AGENCY">Zespół agencji</option>
                <option value="ADMIN">Administrator</option>
                <option value="CLIENT">Klient</option>
              </Select>
            </Field>
            {role === "CLIENT" && (
              <Field label="Klient" htmlFor="new-client">
                <Select id="new-client" name="clientId" wrapperClassName="w-full">
                  <option value="">— wybierz —</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
          </div>

          {state.error && <FormMessage>{state.error}</FormMessage>}

          <button
            type="submit"
            disabled={pending}
            aria-busy={pending}
            className={buttonClasses({ variant: "primary", className: "self-start" })}
          >
            <UserPlus size={16} aria-hidden="true" />
            {pending ? "Tworzenie…" : "Utwórz użytkownika"}
          </button>
        </form>
      )}
    </Card>
  );
}
