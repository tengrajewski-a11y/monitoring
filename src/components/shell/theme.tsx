"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import clsx from "clsx";
import { Monitor, Moon, Palette, Sun, SwatchBook } from "lucide-react";
import { PALETTE_KEY, THEME_KEY as KEY } from "./theme-script";

export type ThemePref = "light" | "dark" | "system";
/** „Stonowany” (domyślny) albo „Pełny kolor”. */
export type PalettePref = "calm" | "full";

function readPref(): ThemePref {
  try {
    const v = localStorage.getItem(KEY);
    return v === "light" || v === "dark" ? v : "system";
  } catch {
    return "system";
  }
}

function readPalette(): PalettePref {
  try {
    return localStorage.getItem(PALETTE_KEY) === "full" ? "full" : "calm";
  } catch {
    return "calm";
  }
}

function apply(pref: ThemePref) {
  const dark = pref === "dark" || (pref === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
}

function applyPalette(p: PalettePref) {
  if (p === "full") document.documentElement.setAttribute("data-palette", "full");
  else document.documentElement.removeAttribute("data-palette");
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

export function usePalettePref() {
  const palette = useSyncExternalStore(subscribe, readPalette, () => "calm" as PalettePref);
  const setPalette = useCallback((p: PalettePref) => {
    try {
      if (p === "calm") localStorage.removeItem(PALETTE_KEY);
      else localStorage.setItem(PALETTE_KEY, p);
    } catch {
      /* tryb prywatny — wariant działa do odświeżenia */
    }
    applyPalette(p);
    listeners.forEach((l) => l());
  }, []);
  return [palette, setPalette] as const;
}

const OPTIONS: { value: ThemePref; label: string; icon: typeof Sun }[] = [
  { value: "light", label: "Jasny", icon: Sun },
  { value: "dark", label: "Ciemny", icon: Moon },
  { value: "system", label: "Systemowy", icon: Monitor },
];

const PALETTES: { value: PalettePref; label: string; icon: typeof Sun }[] = [
  { value: "calm", label: "Stonowany", icon: SwatchBook },
  { value: "full", label: "Pełny kolor", icon: Palette },
];

function segmentClasses(active: boolean) {
  return clsx(
    "inline-flex h-8 items-center justify-center gap-1.5 rounded-[7px] px-2 text-xs font-medium transition-colors",
    active ? "bg-surface text-foreground shadow-xs" : "text-muted hover:text-foreground",
  );
}

/** Przełącznik motywu: Jasny / Ciemny / Systemowy + wariant Stonowany / Pełny kolor. */
export function ThemeSwitcher({ className }: { className?: string }) {
  const [pref, setPref] = useThemePref();
  const [palette, setPalette] = usePalettePref();
  return (
    <div className={clsx("flex flex-col gap-1.5", className)}>
      <div role="radiogroup" aria-label="Motyw" className="grid grid-cols-3 gap-0.5 rounded-md border border-border bg-sunken p-0.5">
        {OPTIONS.map(({ value, label, icon: Icon }) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={pref === value}
            onClick={() => setPref(value)}
            className={segmentClasses(pref === value)}
          >
            <Icon size={14} aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>
      <div role="radiogroup" aria-label="Kolorystyka" className="grid grid-cols-2 gap-0.5 rounded-md border border-border bg-sunken p-0.5">
        {PALETTES.map(({ value, label, icon: Icon }) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={palette === value}
            onClick={() => setPalette(value)}
            className={segmentClasses(palette === value)}
          >
            <Icon size={14} aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
