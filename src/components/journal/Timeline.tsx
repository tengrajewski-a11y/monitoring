import { Fragment, type ReactNode } from "react";
import Link from "next/link";
import clsx from "clsx";
import type { MilestoneStatus } from "@/generated/prisma/enums";
import { Badge } from "@/components/ui";
import { MILESTONE_STATUS_LABEL, MILESTONE_STATUS_TONE } from "@/lib/journal/labels";

const dayFmt = new Intl.DateTimeFormat("pl-PL", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Europe/Warsaw",
});

export function formatDay(d: Date | null | undefined): string {
  return d ? dayFmt.format(d) : "—";
}

export type TimelineMilestone = {
  id: string;
  title: string;
  description?: string | null;
  plannedDate: Date | null;
  actualDate: Date | null;
  status: MilestoneStatus;
  process?: { id: string; title: string; region?: string };
  item?: { id: string; title: string } | null;
};

/**
 * Oś czasu kamieni milowych: data faktyczna (albo planowana), status,
 * znacznik „dziś” między przeszłymi a przyszłymi.
 */
export function MilestoneTimeline({
  milestones,
  now = new Date(),
  renderActions,
}: {
  milestones: TimelineMilestone[];
  now?: Date;
  renderActions?: (m: TimelineMilestone) => ReactNode;
}) {
  const sorted = [...milestones].sort(
    (a, b) =>
      ((a.actualDate ?? a.plannedDate)?.getTime() ?? Infinity) -
      ((b.actualDate ?? b.plannedDate)?.getTime() ?? Infinity),
  );
  const todayIndex = sorted.findIndex((m) => ((m.actualDate ?? m.plannedDate)?.getTime() ?? Infinity) >= now.getTime());
  return (
    <ol className="relative ml-2 border-l border-border pl-5">
      {sorted.map((m, i) => {
        const date = m.actualDate ?? m.plannedDate;
        const past = date ? date.getTime() < now.getTime() : false;
        return (
          <Fragment key={m.id}>
            {i === todayIndex && (
              <li className="relative pb-5 text-xs font-semibold uppercase tracking-wide text-accent-text">
                <span className="absolute -left-[26px] mt-0.5 h-2.5 w-2.5 rounded-full bg-accent" aria-hidden="true" />
                Dziś
              </li>
            )}
            <li className="relative pb-5 last:pb-0">
              <span
                aria-hidden="true"
                className={clsx(
                  "absolute -left-[26px] mt-1.5 h-2.5 w-2.5 rounded-full border-2",
                  m.status === "ZREALIZOWANY"
                    ? "border-success bg-success"
                    : past
                      ? "border-warning bg-surface"
                      : "border-border-strong bg-surface",
                )}
              />
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                <time className="tnum font-medium text-secondary" dateTime={date?.toISOString()}>
                  {formatDay(date)}
                </time>
                {m.actualDate && m.plannedDate && m.actualDate.getTime() !== m.plannedDate.getTime() && (
                  <span>(plan: {formatDay(m.plannedDate)})</span>
                )}
                <Badge tone={MILESTONE_STATUS_TONE[m.status]} className="h-5 text-[0.6875rem]">
                  {MILESTONE_STATUS_LABEL[m.status]}
                </Badge>
                {m.process?.region && <span>{m.process.region}</span>}
              </div>
              <p className="mt-1 text-sm font-medium text-foreground">{m.title}</p>
              {m.process && (
                <Link href={`/procesy/${m.process.id}`} className="text-[0.8125rem] text-accent-text hover:underline">
                  {m.process.title}
                </Link>
              )}
              {m.description && <p className="mt-0.5 text-[0.8125rem] text-muted">{m.description}</p>}
              {m.item && (
                <Link
                  href={`/monitoring/${m.item.id}`}
                  className="block text-[0.8125rem] text-accent-text hover:underline"
                >
                  {m.item.title}
                </Link>
              )}
              {renderActions?.(m)}
            </li>
          </Fragment>
        );
      })}
    </ol>
  );
}
