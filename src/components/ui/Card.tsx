import type { CSSProperties, HTMLAttributes, ReactNode } from "react";
import Link from "next/link";
import clsx from "clsx";

type Padding = "none" | "sm" | "md" | "lg";

const PAD: Record<Padding, string> = {
  none: "",
  sm: "p-3 sm:p-4",
  md: "p-4 sm:p-5",
  lg: "p-5 sm:p-7",
};

export const cardClasses = (padding: Padding = "md", interactive = false, className?: string) =>
  clsx(
    "rounded-lg border border-border bg-surface shadow-xs",
    PAD[padding],
    interactive &&
      "transition-[border-color,box-shadow,transform] duration-150 hover:border-border-strong hover:shadow-sm",
    className,
  );

type CardProps = HTMLAttributes<HTMLDivElement> & {
  padding?: Padding;
  as?: "div" | "section" | "article";
};

export function Card({ padding = "md", as: Tag = "div", className, ...rest }: CardProps) {
  return <Tag className={cardClasses(padding, false, className)} {...rest} />;
}

/** Cała karta jako link (z widocznym fokusem i hoverem). */
export function LinkCard({
  href,
  padding = "md",
  className,
  style,
  children,
  ...rest
}: {
  href: string;
  padding?: Padding;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
  "aria-label"?: string;
}) {
  return (
    <Link href={href} className={clsx(cardClasses(padding, true, className), "group block")} style={style} {...rest}>
      {children}
    </Link>
  );
}

export function CardTitle({ className, ...rest }: HTMLAttributes<HTMLHeadingElement>) {
  return <h3 className={clsx("text-[0.9375rem] font-semibold leading-snug text-foreground", className)} {...rest} />;
}
