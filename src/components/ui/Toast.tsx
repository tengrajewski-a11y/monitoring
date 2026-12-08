"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import clsx from "clsx";
import { CircleAlert, CircleCheck, Info, X } from "lucide-react";

/**
 * Toast-lite: jeden komunikat naraz, region `aria-live`, auto-ukrywanie po
 * 5 s (błędy zostają do zamknięcia). `useToast().show("…", "success")`.
 */
type Tone = "info" | "success" | "danger";
type ToastState = { id: number; message: string; tone: Tone } | null;

const ToastContext = createContext<{ show: (message: string, tone?: Tone) => void }>({
  show: () => {},
});

export function useToast() {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastState>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const show = useCallback((message: string, tone: Tone = "info") => {
    if (timer.current) clearTimeout(timer.current);
    setToast({ id: Date.now(), message, tone });
  }, []);

  useEffect(() => {
    if (!toast || toast.tone === "danger") return;
    timer.current = setTimeout(() => setToast(null), 5000);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [toast]);

  const Icon = toast?.tone === "success" ? CircleCheck : toast?.tone === "danger" ? CircleAlert : Info;

  return (
    <ToastContext.Provider value={{ show }}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-[60] flex justify-center px-4 lg:bottom-6 lg:justify-end lg:px-6"
      >
        {toast && (
          <div
            key={toast.id}
            role={toast.tone === "danger" ? "alert" : "status"}
            className="pointer-events-auto flex w-full max-w-sm animate-toast-in items-start gap-3 rounded-lg border border-border bg-raised p-3.5 shadow-lg"
          >
            <Icon
              size={18}
              aria-hidden="true"
              className={clsx(
                "mt-px shrink-0",
                toast.tone === "success" && "text-success",
                toast.tone === "danger" && "text-danger",
                toast.tone === "info" && "text-accent-text",
              )}
            />
            <p className="flex-1 text-sm text-foreground">{toast.message}</p>
            <button
              type="button"
              onClick={() => setToast(null)}
              aria-label="Zamknij powiadomienie"
              className="-m-1 rounded-md p-1 text-muted hover:bg-sunken hover:text-foreground"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    </ToastContext.Provider>
  );
}
