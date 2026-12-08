"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import clsx from "clsx";
import { Monitor, Moon, Sun } from "lucide-react";
import { THEME_KEY as KEY } from "./theme-script";

export type ThemePref = "light" | "dark" | "system";

function readPref(): ThemePref {
  try {
    const v = localStorage.getItem(KEY);
    return v === "light" || v === "dark" ? v : "system";
  } catch {
    return "system";
  }
}

function apply(pref: ThemePref) {
  const dark = pref === "dark" || (pref === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
}

const listeners = new Set<() => void>();
function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useThemePref() {
  const pref = useSyncExternalStore(subscribe, readPref, () => "system" as ThemePref);

  // Śledzenie zmian motywu systemu, gdy wybrano „Systemowy”.
  useEffect(() => {
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      if (readPref() === "system") apply("system");
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const setPref = useCallback((p: ThemePref) => {
    try {
      if (p === "system") localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, p);
    } catch {
      /* tryb prywatny — motyw działa do odświeżenia */
    }
    apply(p);
    listeners.forEach((l) => l());
  }, []);

  return [pref, setPref] as const;
}

const OPTIONS: { value: ThemePref; label: string; icon: typeof Sun }[] = [
  { value: "light", label: "Jasny", icon: Sun },
  { value: "dark", label: "Ciemny", icon: Moon },
  { value: "system", label: "Systemowy", icon: Monitor },
];

/** Przełącznik motywu: Jasny / Ciemny / Systemowy. */
export function ThemeSwitcher({ className }: { className?: string }) {
  const [pref, setPref] = useThemePref();
  return (
    <div
      role="radiogroup"
      aria-label="Motyw"
      className={clsx("grid grid-cols-3 gap-0.5 rounded-md border border-border bg-sunken p-0.5", className)}
    >
      {OPTIONS.map(({ value, label, icon: Icon }) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={pref === value}
          onClick={() => setPref(value)}
          className={clsx(
            "inline-flex h-8 items-center justify-center gap-1.5 rounded-[7px] px-2 text-xs font-medium transition-colors",
            pref === value ? "bg-surface text-foreground shadow-xs" : "text-muted hover:text-foreground",
          )}
        >
          <Icon size={14} aria-hidden="true" />
          {label}
        </button>
      ))}
    </div>
  );
}
