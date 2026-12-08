import type {
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from "react";
import clsx from "clsx";
import { ChevronDown } from "lucide-react";

export const controlClasses =
  "w-full rounded-md border border-border-strong/80 bg-surface text-sm text-foreground shadow-xs transition-[border-color,box-shadow] duration-150 placeholder:text-subtle hover:border-border-strong focus:border-accent focus:outline-none focus-visible:outline-none focus:ring-[3px] focus:ring-accent/20 disabled:opacity-60 aria-[invalid=true]:border-danger";

export function Input({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={clsx(controlClasses, "h-10 px-3", className)} {...rest} />;
}

export function Textarea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={clsx(controlClasses, "px-3 py-2 leading-relaxed", className)} {...rest} />;
}

export function Select({
  className,
  wrapperClassName,
  size = "md",
  children,
  ...rest
}: Omit<SelectHTMLAttributes<HTMLSelectElement>, "size"> & {
  wrapperClassName?: string;
  size?: "sm" | "md";
}) {
  return (
    <span className={clsx("relative inline-flex", wrapperClassName)}>
      <select
        className={clsx(
          controlClasses,
          "appearance-none pr-9",
          size === "sm" ? "h-8 pl-2.5 text-[0.8125rem]" : "h-10 pl-3",
          className,
        )}
        {...rest}
      >
        {children}
      </select>
      <ChevronDown
        size={16}
        aria-hidden="true"
        className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-muted"
      />
    </span>
  );
}

/** Etykieta + kontrolka + podpowiedź/błąd. */
export function Field({
  label,
  htmlFor,
  hint,
  error,
  className,
  children,
}: {
  label: ReactNode;
  htmlFor?: string;
  hint?: ReactNode;
  error?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={clsx("flex flex-col gap-1.5", className)}>
      <label htmlFor={htmlFor} className="text-[0.8125rem] font-medium text-secondary">
        {label}
      </label>
      {children}
      {error ? (
        <p className="text-xs text-danger">{error}</p>
      ) : hint ? (
        <p className="text-xs text-muted">{hint}</p>
      ) : null}
    </div>
  );
}

export function Checkbox({ label, className, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode }) {
  return (
    <label
      className={clsx(
        "inline-flex min-h-8 cursor-pointer items-center gap-2 rounded-md text-sm text-foreground",
        className,
      )}
    >
      <input type="checkbox" className="h-4 w-4 rounded border-border-strong accent-[var(--accent)]" {...rest} />
      {label}
    </label>
  );
}

/** Komunikat formularza (błąd / sukces / info). */
export function FormMessage({
  tone = "danger",
  children,
  className,
}: {
  tone?: "danger" | "success" | "info";
  children: ReactNode;
  className?: string;
}) {
  return (
    <p
      role={tone === "danger" ? "alert" : "status"}
      className={clsx(
        "rounded-md border px-3 py-2 text-sm",
        tone === "danger" && "border-danger/25 bg-danger-soft text-danger",
        tone === "success" && "border-success/25 bg-success-soft text-success",
        tone === "info" && "border-accent/20 bg-accent-soft text-accent-text",
        className,
      )}
    >
      {children}
    </p>
  );
}
