import type { CSSProperties } from "react";
import { CHANNELS } from "@/lib/channels";
import type { ChannelStat } from "@/lib/overview";
import { SYMBOL_RING } from "@/components/brand/Brand";
import { ChannelIcon } from "@/components/ui/ChannelIcon";

const W = 640;
const H = 340;
const CX = W / 2;
const CY = H / 2;
const RX = 200;
const RY = 128;
const CORE = 38;

const nf = new Intl.NumberFormat("pl-PL");

/**
 * Konstelacja kanałów: wszystkie kanały zbiegają się w jednym rdzeniu
 * („One Intelligence”). Liczby na żywo z bazy. Ruch tylko w CSS (przepływ
 * wzdłuż linii, pulsowanie węzłów) — wyłączany przez prefers-reduced-motion.
 * Kanały bez danych są wyciszone (moduły w przygotowaniu).
 */
export function Constellation({ channels, total }: { channels: ChannelStat[]; total: number }) {
  const n = channels.length;
  const nodes = channels.map((c, i) => {
    const a = -Math.PI / 2 + (i / n) * Math.PI * 2;
    const x = CX + RX * Math.cos(a);
    const y = CY + RY * Math.sin(a);
    // Koniec linii na krawędzi rdzenia, punkt kontrolny lekko odsunięty (łuk).
    const ex = CX + (CORE + 6) * Math.cos(a);
    const ey = CY + (CORE + 6) * Math.sin(a);
    const mx = (x + ex) / 2 - Math.sin(a) * 14;
    const my = (y + ey) / 2 + Math.cos(a) * 14;
    const cos = Math.cos(a);
    const anchor: "start" | "end" | "middle" = cos > 0.2 ? "start" : cos < -0.2 ? "end" : "middle";
    const lx = x + (anchor === "start" ? 11 : anchor === "end" ? -11 : 0);
    const ly = anchor === "middle" ? y + (Math.sin(a) > 0 ? 22 : -14) : y + 4;
    return { ...c, ch: CHANNELS[c.id], x, y, d: `M${x.toFixed(1)} ${y.toFixed(1)}Q${mx.toFixed(1)} ${my.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`, anchor, lx, ly, i };
  });

  const active = nodes.filter((nd) => nd.count > 0);
  const label = `Kanały monitoringu: ${nodes
    .map((nd) => `${nd.ch.label} ${nd.count > 0 ? nf.format(nd.count) : "w przygotowaniu"}`)
    .join(", ")}.`;

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={label}>
        <defs>
          <radialGradient id="omni-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.16" />
            <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
          </radialGradient>
        </defs>
        <ellipse cx={CX} cy={CY} rx={RX} ry={RY} fill="none" stroke="var(--border)" strokeDasharray="2 6" />
        <ellipse cx={CX} cy={CY} rx={RX * 0.58} ry={RY * 0.58} fill="none" stroke="var(--border)" strokeOpacity="0.7" />
        <circle cx={CX} cy={CY} r={RY} fill="url(#omni-glow)" />

        {nodes.map((nd) => (
          <g key={nd.id} className="ch-ink" style={{ "--c": nd.ch.color } as CSSProperties}>
            <path
              d={nd.d}
              fill="none"
              stroke="currentColor"
              strokeOpacity={nd.count > 0 ? 0.22 : 0.1}
              strokeWidth="1.25"
            />
            {nd.count > 0 && (
              <path
                d={nd.d}
                fill="none"
                stroke="currentColor"
                strokeOpacity="0.75"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeDasharray="1.5 12.5"
                className="omni-flow"
                style={{ animationDelay: `${-(nd.i * 0.37) % 2.8}s` }}
              />
            )}
          </g>
        ))}

        {/* Rdzeń — symbol Omnitoring */}
        <circle cx={CX} cy={CY} r={CORE + 14} fill="var(--accent)" className="omni-core" />
        <circle cx={CX} cy={CY} r={CORE} fill="var(--surface)" stroke="var(--border)" />
        <g transform={`translate(${CX - 22} ${CY - 22}) scale(${44 / 64})`}>
          <path d={SYMBOL_RING} fill="none" stroke="var(--foreground)" strokeWidth="6.5" strokeLinecap="round" />
          <circle cx="32" cy="32" r="8" fill="var(--accent)" />
        </g>

        {nodes.map((nd) => (
          <g key={`n-${nd.id}`} className="ch-ink" style={{ "--c": nd.ch.color } as CSSProperties}>
            {nd.count > 0 ? (
              <>
                <circle
                  cx={nd.x}
                  cy={nd.y}
                  r="7"
                  fill="currentColor"
                  className="omni-pulse"
                  style={{ animationDelay: `${-(nd.i * 0.9) % 7}s` }}
                />
                <circle cx={nd.x} cy={nd.y} r="5.5" fill="currentColor" stroke="var(--surface)" strokeWidth="2" />
              </>
            ) : (
              <circle
                cx={nd.x}
                cy={nd.y}
                r="4"
                fill="var(--surface)"
                stroke="var(--border-strong)"
                strokeWidth="1.5"
                strokeDasharray="2 2"
              />
            )}
            <text
              x={nd.lx}
              y={nd.ly}
              textAnchor={nd.anchor}
              className="max-sm:hidden"
              fontSize="11.5"
              fontWeight="500"
              fill={nd.count > 0 ? "var(--secondary)" : "var(--subtle)"}
            >
              {nd.ch.short}
              {nd.count > 0 && (
                <tspan fill="var(--muted)" fontWeight="400" className="tnum">
                  {` ${nf.format(nd.count)}`}
                </tspan>
              )}
            </text>
          </g>
        ))}

        <text x={CX} y={CY + CORE + 30} textAnchor="middle" fontSize="11" fontWeight="600" fill="var(--secondary)" className="tnum">
          {nf.format(total)} sygnałów
        </text>
      </svg>

      {/* Telefon: etykiety jako lista chipów pod grafiką */}
      <ul className="mt-1 flex flex-wrap justify-center gap-1.5 sm:hidden" aria-hidden="true">
        {active.map((nd) => (
          <li
            key={nd.id}
            className="inline-flex h-6 items-center gap-1.5 rounded-md border border-border bg-surface pl-0.5 pr-2 text-xs font-medium text-secondary"
          >
            <ChannelIcon channel={nd.id} size="xs" />
            {nd.ch.short}
            <span className="tnum text-muted">{nf.format(nd.count)}</span>
          </li>
        ))}
        <li className="inline-flex h-6 items-center rounded-md border border-dashed border-border px-2 text-xs text-muted">
          +{nodes.length - active.length} w przygotowaniu
        </li>
      </ul>
    </div>
  );
}
