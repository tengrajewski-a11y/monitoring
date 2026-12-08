import type { CSSProperties, ReactNode } from "react";
import Link from "next/link";
import clsx from "clsx";

/**
 * Sparkline — ręczne SVG (bez bibliotek). Linia w odcieniu wyciszonym,
 * ostatni punkt w akcencie, hover na każdym punkcie pokazuje wartość (<title>).
 */
export function Sparkline({
  values,
  labels,
  width = 120,
  height = 36,
  className,
  unit = "",
}: {
  values: number[];
  labels?: string[];
  width?: number;
  height?: number;
  className?: string;
  unit?: string;
}) {
  if (values.length < 2) return null;
  const pad = 5;
  const max = Math.max(...values, 1);
  const step = (width - pad * 2) / (values.length - 1);
  const pts = values.map((v, i) => [pad + i * step, height - pad - (v / max) * (height - pad * 2)] as const);
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");
  const area = `${line}L${pts[pts.length - 1][0].toFixed(1)} ${height - pad}L${pad} ${height - pad}Z`;
  const [lx, ly] = pts[pts.length - 1];
  const summary = `Trend: ${values.join(", ")}${unit}`;
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className={clsx("shrink-0", className)}
      role="img"
      aria-label={summary}
    >
      <path d={area} className="spark-area" />
      <path
        d={line}
        fill="none"
        className="spark-line"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx={lx} cy={ly} r="3.25" className="spark-dot" stroke="var(--surface)" strokeWidth="1.5" />
      {/* Strefy hover (w granicach SVG — nic nie wystaje poza kafel). */}
      {pts.map(([x], i) => {
        const x0 = Math.max(0, x - step / 2);
        const x1 = Math.min(width, x + step / 2);
        return (
          <rect key={i} x={x0} y={0} width={x1 - x0} height={height} fill="transparent">
            <title>{`${labels?.[i] ?? `#${i + 1}`}: ${values[i]}${unit}`}</title>
          </rect>
        );
      })}
    </svg>
  );
}

/** Kafel KPI: etykieta, wartość, podpis/zmiana, sparkline. */
export function StatTile({
  label,
  value,
  hint,
  icon,
  trend,
  trendLabels,
  href,
  color,
  className,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: ReactNode;
  trend?: number[];
  trendLabels?: string[];
  href?: string;
  /** Kolor serii (wariant „Pełny kolor”: tło kafla, ikona i sparkline). */
  color?: string;
  className?: string;
}) {
  const body = (
    <>
      <div className="flex items-center justify-between gap-2">
        <p className="text-[0.8125rem] font-medium text-muted">{label}</p>
        {icon && <span className="stat-icon text-subtle">{icon}</span>}
      </div>
      <div className="mt-2 flex min-w-0 flex-wrap items-end justify-between gap-x-3 gap-y-2">
        <p className="tnum text-[1.75rem] font-semibold leading-none tracking-[-0.02em] text-foreground">
          {value}
        </p>
        {trend && <Sparkline values={trend} labels={trendLabels} width={96} height={32} />}
      </div>
      {hint && <p className="mt-2 text-xs text-muted">{hint}</p>}
    </>
  );
  const classes = clsx(
    "stat-tint block rounded-lg border border-border bg-surface p-4 shadow-xs",
    href && "transition-[border-color,box-shadow] duration-150 hover:border-border-strong hover:shadow-sm",
    className,
  );
  const style = color ? ({ "--s": color } as CSSProperties) : undefined;
  return href ? (
    <Link href={href} className={classes} style={style}>
      {body}
    </Link>
  ) : (
    <div className={classes} style={style}>
      {body}
    </div>
  );
}

/** Cienki pasek segmentowy (udziały), 8 px, 2 px przerwy. */
export function SegmentBar({
  parts,
  label,
  className,
}: {
  parts: { label: string; value: number; color: string }[];
  label: string;
  className?: string;
}) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  if (total === 0) return <div className={clsx("h-2 rounded-full bg-sunken", className)} />;
  return (
    <div
      role="img"
      aria-label={`${label}: ${parts.map((p) => `${p.label} ${p.value}`).join(", ")}`}
      className={clsx("flex h-2 gap-0.5 overflow-hidden rounded-full", className)}
    >
      {parts
        .filter((p) => p.value > 0)
        .map((p) => (
          <span
            key={p.label}
            title={`${p.label}: ${p.value}`}
            className="dm-dot h-full first:rounded-l-full last:rounded-r-full"
            style={{ width: `${(p.value / total) * 100}%`, ["--d" as string]: p.color }}
          />
        ))}
    </div>
  );
}
