import type { ButtonHTMLAttributes } from "react";
import clsx from "clsx";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "link";
export type ButtonSize = "sm" | "md" | "lg" | "icon" | "icon-sm";

const BASE =
  "inline-flex select-none items-center justify-center gap-2 whitespace-nowrap font-medium transition-[background-color,border-color,color,box-shadow] duration-150 ease-[var(--ease-out-soft)] disabled:pointer-events-none disabled:opacity-50 [&_svg]:shrink-0";

const VARIANT: Record<ButtonVariant, string> = {
  primary: "rounded-md bg-accent text-accent-contrast shadow-xs hover:bg-accent-strong",
  secondary:
    "rounded-md border border-border-strong/70 bg-surface text-foreground shadow-xs hover:border-border-strong hover:bg-sunken",
  ghost: "rounded-md text-secondary hover:bg-sunken hover:text-foreground",
  danger: "rounded-md border border-danger/25 bg-danger-soft text-danger hover:border-danger/50",
  link: "rounded-sm text-accent-text underline-offset-4 hover:underline",
};

const SIZE: Record<ButtonSize, string> = {
  sm: "h-8 px-3 text-[0.8125rem]",
  md: "h-10 px-4 text-sm",
  lg: "h-11 px-5 text-[0.9375rem]",
  icon: "h-10 w-10",
  "icon-sm": "h-8 w-8",
};

/** Klasy przycisku — do użycia także na `<Link>` i `<a>`. */
export function buttonClasses({
  variant = "secondary",
  size = "md",
  className,
}: { variant?: ButtonVariant; size?: ButtonSize; className?: string } = {}) {
  return clsx(BASE, VARIANT[variant], variant !== "link" && SIZE[size], className);
}

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
};

export function Button({ variant = "secondary", size = "md", className, type = "button", ...rest }: Props) {
  return <button type={type} className={buttonClasses({ variant, size, className })} {...rest} />;
}
