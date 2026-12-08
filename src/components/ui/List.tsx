import type { HTMLAttributes, ReactNode, TdHTMLAttributes, ThHTMLAttributes } from "react";
import Link from "next/link";
import clsx from "clsx";

/** Lista w karcie z separatorami — podstawowy wzorzec dla list pozycji. */
export function List({ className, ...rest }: HTMLAttributes<HTMLUListElement>) {
  return (
    <ul
      className={clsx(
        "divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface shadow-xs",
        className,
      )}
      {...rest}
    />
  );
}

/** Wiersz listy; z `href` cały wiersz jest linkiem. */
export function ListRow({
  href,
  className,
  children,
}: {
  href?: string;
  className?: string;
  children: ReactNode;
}) {
  const classes = clsx("flex gap-3 px-4 py-3.5 sm:px-5", className);
  return (
    <li>
      {href ? (
        <Link
          href={href}
          className={clsx(
            classes,
            "group rounded-none transition-colors duration-150 hover:bg-sunken/70 focus-visible:rounded-md focus-visible:outline-offset-[-2px]",
          )}
        >
          {children}
        </Link>
      ) : (
        <div className={classes}>{children}</div>
      )}
    </li>
  );
}

/** Tabela — na telefonie przewijana w kontenerze (strona nie przewija się poziomo). */
export function Table({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={clsx("relative overflow-x-auto rounded-lg border border-border bg-surface shadow-xs", className)}>
      <table className="w-full border-collapse text-left text-sm">{children}</table>
    </div>
  );
}

export function Th({ className, ...rest }: ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      scope="col"
      className={clsx(
        "border-b border-border bg-sunken/60 px-4 py-2.5 text-xs font-medium text-muted first:pl-5 last:pr-5",
        className,
      )}
      {...rest}
    />
  );
}

export function Td({ className, ...rest }: TdHTMLAttributes<HTMLTableCellElement>) {
  return <td className={clsx("px-4 py-3 align-middle first:pl-5 last:pr-5", className)} {...rest} />;
}

export function Tr({ className, ...rest }: HTMLAttributes<HTMLTableRowElement>) {
  return <tr className={clsx("border-b border-border last:border-0", className)} {...rest} />;
}
