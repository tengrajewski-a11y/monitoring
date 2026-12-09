import { Fragment } from "react";
import clsx from "clsx";
import { parseMarkdownLite, type Inline } from "@/lib/journal/text";

function InlineNodes({ nodes }: { nodes: Inline[] }) {
  return (
    <>
      {nodes.map((n, i) => {
        if (n.type === "bold") return <strong key={i} className="font-semibold text-foreground">{n.text}</strong>;
        if (n.type === "italic") return <em key={i}>{n.text}</em>;
        if (n.type === "link") {
          return (
            <a
              key={i}
              href={n.href}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="break-all text-accent-text underline underline-offset-2"
            >
              {n.text}
            </a>
          );
        }
        return <Fragment key={i}>{n.text}</Fragment>;
      })}
    </>
  );
}

/** Treść wpisu w „markdown-lite” — renderowana jako węzły React (bez HTML z danych). */
export function RichText({ text, className }: { text: string; className?: string }) {
  const blocks = parseMarkdownLite(text);
  return (
    <div className={clsx("flex flex-col gap-3 text-[0.9375rem] leading-relaxed text-secondary", className)}>
      {blocks.map((b, i) => {
        if (b.type === "h") {
          return (
            <h3 key={i} className="text-[0.9375rem] font-semibold text-foreground">
              <InlineNodes nodes={b.content} />
            </h3>
          );
        }
        if (b.type === "ul") {
          return (
            <ul key={i} className="ml-5 list-disc space-y-1">
              {b.items.map((item, j) => (
                <li key={j}>
                  <InlineNodes nodes={item} />
                </li>
              ))}
            </ul>
          );
        }
        return (
          <p key={i} className="break-words">
            {b.lines.map((line, j) => (
              <Fragment key={j}>
                {j > 0 && <br />}
                <InlineNodes nodes={line} />
              </Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
}
