"use client";

import { useId, useMemo, useState } from "react";
import { X } from "lucide-react";
import { controlClasses } from "@/components/ui";

export type RefOption = { id: string; label: string };

/**
 * Wybór wielu rekordów z długiej listy (posłowie, interesariusze, procesy):
 * pole z podpowiedziami (datalist) + usuwalne „pigułki”. Wybrane id trafiają
 * do formularza jako ukryte pola `name`. `single` — najwyżej jeden wybór.
 */
export function RefPicker({
  name,
  label,
  options,
  defaultIds = [],
  placeholder = "Zacznij pisać…",
  single = false,
}: {
  name: string;
  label: string;
  options: RefOption[];
  defaultIds?: string[];
  placeholder?: string;
  single?: boolean;
}) {
  const inputId = useId();
  const listId = `${inputId}-list`;
  const [selected, setSelected] = useState<string[]>(() => defaultIds.filter((id) => options.some((o) => o.id === id)));
  const [text, setText] = useState("");

  // Etykiety muszą być unikalne, żeby wpisany tekst jednoznacznie wskazywał rekord.
  const { byLabel, labelOf } = useMemo(() => {
    const byLabel = new Map<string, string>();
    const labelOf = new Map<string, string>();
    for (const o of options) {
      let label = o.label;
      for (let n = 2; byLabel.has(label); n++) label = `${o.label} #${n}`;
      byLabel.set(label, o.id);
      labelOf.set(o.id, label);
    }
    return { byLabel, labelOf };
  }, [options]);

  const add = (value: string) => {
    const id = byLabel.get(value.trim());
    if (!id) return false;
    setSelected((cur) => (single ? [id] : cur.includes(id) ? cur : [...cur, id]));
    setText("");
    return true;
  };

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={inputId} className="text-[0.8125rem] font-medium text-secondary">
        {label}
      </label>
      {selected.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label={`Wybrane: ${label}`}>
          {selected.map((id) => (
            <li
              key={id}
              className="inline-flex h-8 items-center gap-1 rounded-full border border-accent/30 bg-accent-soft pl-3 pr-1 text-[0.8125rem] font-medium text-accent-text"
            >
              <input type="hidden" name={name} value={id} />
              <span className="max-w-[16rem] truncate">{labelOf.get(id) ?? id}</span>
              <button
                type="button"
                onClick={() => setSelected((cur) => cur.filter((x) => x !== id))}
                aria-label={`Usuń: ${labelOf.get(id) ?? id}`}
                className="inline-flex h-6 w-6 items-center justify-center rounded-full hover:bg-accent/15"
              >
                <X size={13} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {(!single || selected.length === 0) && (
        <input
          id={inputId}
          list={listId}
          value={text}
          placeholder={placeholder}
          autoComplete="off"
          onChange={(e) => {
            if (!add(e.target.value)) setText(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add(text);
            }
          }}
          className={`${controlClasses} h-10 px-3`}
        />
      )}
      <datalist id={listId}>
        {[...byLabel.keys()].map((l) => (
          <option key={l} value={l} />
        ))}
      </datalist>
    </div>
  );
}
