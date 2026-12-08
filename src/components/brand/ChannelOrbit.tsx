import clsx from "clsx";
import { CHANNEL_ORDER, CHANNELS } from "@/lib/channels";
import { ChannelIcon } from "@/components/ui/ChannelIcon";
import { SYMBOL_RING } from "./Brand";

/**
 * Dekoracyjny motyw kanałów (ekran logowania): kafelki wszystkich kanałów na
 * orbicie wokół symbolu. Skaluje się z kontenerem (kwadrat), bez danych.
 */
export function ChannelOrbit({ className, tile = "md" }: { className?: string; tile?: "sm" | "md" }) {
  const n = CHANNEL_ORDER.length;
  return (
    <div className={clsx("relative aspect-square w-full", className)} aria-hidden="true">
      <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full">
        <circle cx="50" cy="50" r="41" fill="none" stroke="var(--border)" strokeWidth="0.3" strokeDasharray="0.6 1.6" />
        <circle cx="50" cy="50" r="27" fill="none" stroke="var(--border)" strokeWidth="0.3" />
        {CHANNEL_ORDER.map((id, i) => {
          const a = -Math.PI / 2 + (i / n) * Math.PI * 2;
          return (
            <line
              key={id}
              x1={50 + 41 * Math.cos(a)}
              y1={50 + 41 * Math.sin(a)}
              x2={50 + 13 * Math.cos(a)}
              y2={50 + 13 * Math.sin(a)}
              stroke="var(--accent)"
              strokeOpacity="0.28"
              strokeWidth="0.3"
              strokeDasharray="0.5 1.5"
              className="omni-flow"
              style={{ animationDelay: `${-i * 0.31}s` }}
            />
          );
        })}
        <circle cx="50" cy="50" r="17" fill="var(--accent)" className="omni-core" />
        <circle cx="50" cy="50" r="12" fill="var(--surface)" stroke="var(--border)" strokeWidth="0.3" />
        <g transform="translate(42 42) scale(0.25)">
          <path d={SYMBOL_RING} fill="none" stroke="var(--foreground)" strokeWidth="6.5" strokeLinecap="round" />
          <circle cx="32" cy="32" r="8" fill="var(--accent)" />
        </g>
      </svg>
      {CHANNEL_ORDER.map((id, i) => {
        const a = -Math.PI / 2 + (i / n) * Math.PI * 2;
        return (
          <span
            key={id}
            title={CHANNELS[id].label}
            className={clsx(
              "absolute -translate-x-1/2 -translate-y-1/2 bg-surface shadow-sm ring-1 ring-border",
              tile === "sm" ? "rounded-[7px] p-px" : "rounded-[9px] p-0.5",
            )}
            style={{ left: `${50 + 41 * Math.cos(a)}%`, top: `${50 + 41 * Math.sin(a)}%` }}
          >
            <ChannelIcon channel={id} size={tile === "sm" ? "sm" : "md"} />
          </span>
        );
      })}
    </div>
  );
}
