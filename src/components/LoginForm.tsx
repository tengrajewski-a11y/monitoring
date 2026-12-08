"use client";

import { useActionState } from "react";
import { ArrowRight } from "lucide-react";
import { login, type LoginState } from "@/app/login/actions";
import { Field, FormMessage, Input } from "./ui/Input";
import { buttonClasses } from "./ui/Button";

const initialState: LoginState = {};

export function LoginForm({ next }: { next: string }) {
  const [state, formAction, pending] = useActionState(login, initialState);

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <input type="hidden" name="next" value={next} />

      <Field label="E-mail" htmlFor="email">
        <Input
          id="email"
          name="email"
          type="email"
          required
          autoComplete="email"
          inputMode="email"
          placeholder="imie.nazwisko@firma.pl"
          aria-invalid={state.error ? true : undefined}
          className="h-11"
        />
      </Field>

      <Field label="Hasło" htmlFor="password">
        <Input
          id="password"
          name="password"
          type="password"
          required
          autoComplete="current-password"
          aria-invalid={state.error ? true : undefined}
          className="h-11"
        />
      </Field>

      {state.error && <FormMessage>{state.error}</FormMessage>}

      <button
        type="submit"
        disabled={pending}
        aria-busy={pending}
        className={buttonClasses({ variant: "primary", size: "lg", className: "mt-1 w-full" })}
      >
        {pending ? "Logowanie…" : "Zaloguj się"}
        {!pending && <ArrowRight size={16} aria-hidden="true" />}
      </button>
    </form>
  );
}
