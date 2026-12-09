"use client";

import { startTransition, useActionState, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { FormMessage, buttonClasses } from "@/components/ui";
import type { FormState } from "@/lib/journal/form-state";

const INITIAL: FormState = { ok: false };

/**
 * Formularz wywołujący Server Action bez automatycznego czyszczenia pól przy
 * błędzie (wklejona treść nie ginie). Po sukcesie: komunikat, opcjonalne
 * przejście pod `state.href` (`navigate`) albo wyczyszczenie formularza
 * (`resetOnSuccess` — pola i komponenty-dzieci są montowane od nowa).
 */
export function ActionForm({
  action,
  children,
  submitLabel,
  pendingLabel = "Zapisywanie…",
  resetOnSuccess = false,
  navigate = false,
  className,
  footer,
  submitClassName,
  encType,
}: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  children: ReactNode;
  submitLabel: ReactNode;
  pendingLabel?: string;
  resetOnSuccess?: boolean;
  /** Po sukcesie przejdź pod `state.href`. */
  navigate?: boolean;
  className?: string;
  footer?: ReactNode;
  submitClassName?: string;
  encType?: "multipart/form-data";
}) {
  const [state, dispatch, pending] = useActionState(action, INITIAL);
  const [formKey, setFormKey] = useState<number>(0);
  const navigated = useRef<number | undefined>(undefined);
  const router = useRouter();

  // Nowy sukces → nowy klucz formularza (wyczyszczenie pól); ustawiane w trakcie renderu, bez efektu.
  if (resetOnSuccess && !navigate && state.ok && state.nonce !== undefined && state.nonce !== formKey) {
    setFormKey(state.nonce);
  }

  useEffect(() => {
    if (!navigate || !state.ok || !state.href || state.nonce === undefined || navigated.current === state.nonce) return;
    navigated.current = state.nonce;
    router.push(state.href);
  }, [state, navigate, router]);

  return (
    <form
      key={formKey}
      className={className}
      encType={encType}
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => dispatch(data));
      }}
    >
      {children}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          aria-busy={pending}
          className={buttonClasses({ variant: "primary", className: clsx("min-w-36", submitClassName) })}
        >
          {pending ? pendingLabel : submitLabel}
        </button>
        {footer}
      </div>
      {state.message && (
        <FormMessage tone={state.ok ? "success" : "danger"} className="mt-3">
          <span>
            {state.message}
            {state.ok && state.href && !navigate && (
              <>
                {" "}
                <Link href={state.href} className="font-medium underline">
                  Zobacz
                </Link>
              </>
            )}
          </span>
        </FormMessage>
      )}
    </form>
  );
}
