import type { CSSProperties } from "react";
import clsx from "clsx";

export type ChoiceOption = { value: string; label: string; color?: string };

/**
 * Pola wyboru jako „pigułki” (checkbox / radio) — bez JS, wygodne na telefonie.
 * Stan zaznaczenia rysowany przez CSS (`has-[:checked]`), fokus z klawiatury widoczny.
 */
export function ChoiceChips({
  name,
  options,
  defaultValues = [],
  type = "checkbox",
  legend,
  className,
}: {
  name: string;
  options: ChoiceOption[];
  defaultValues?: readonly string[];
  type?: "checkbox" | "radio";
  legend: string;
  className?: string;
}) {
  if (options.length === 0) return null;
  return (
    <fieldset className={clsx("min-w-0", className)}>
      <legend className="mb-1.5 text-[0.8125rem] font-medium text-secondary">{legend}</legend>
      <div className="flex flex-wrap gap-1.5">
        {options.map((o) => (
          <label
            key={o.value}
            className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-surface px-3 text-[0.8125rem] font-medium text-secondary transition-colors hover:border-border-strong hover:text-foreground has-[:checked]:border-accent/40 has-[:checked]:bg-accent-soft has-[:checked]:text-accent-text has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-accent/30"
          >
            <input
              type={type}
              name={name}
              value={o.value}
              defaultChecked={defaultValues.includes(o.value)}
              className="sr-only"
            />
            {o.color && (
              <span
                aria-hidden="true"
                className="dm-dot h-2 w-2 rounded-full"
                style={{ "--d": o.color } as CSSProperties}
              />
            )}
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
