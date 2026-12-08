"use client";

import { useActionState } from "react";
import { Plus } from "lucide-react";
import { createClient, type CreateClientState } from "@/app/panel-admina/klienci/actions";
import { Card } from "../ui/Card";
import { Field, FormMessage, Input } from "../ui/Input";
import { buttonClasses } from "../ui/Button";

const initialState: CreateClientState = {};

export function CreateClientForm() {
  const [state, formAction, pending] = useActionState(createClient, initialState);

  return (
    <Card>
      <h2 className="text-[0.9375rem] font-semibold text-foreground">Nowy klient</h2>
      <form action={formAction} className="mt-4 flex flex-wrap items-end gap-3">
        <Field label="Nazwa klienta" htmlFor="client-name" className="min-w-[200px] flex-1">
          <Input id="client-name" name="name" type="text" required />
        </Field>
        <button
          type="submit"
          disabled={pending}
          aria-busy={pending}
          className={buttonClasses({ variant: "primary" })}
        >
          <Plus size={16} aria-hidden="true" />
          {pending ? "Dodawanie…" : "Dodaj klienta"}
        </button>
      </form>
      {state.error && <FormMessage className="mt-3">{state.error}</FormMessage>}
    </Card>
  );
}
