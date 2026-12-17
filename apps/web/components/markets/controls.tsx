"use client";

import { RateFigure } from "@/components/ui/RateFigure";
import type { MarketConfig } from "@/config/markets";
import { useFunding } from "@/lib/client/funding";
import { Annual } from "./Annual";
import styles from "./Markets.module.css";

/** A row of buttons, one per market, with Phoenix's last print per hour under each symbol. */
export function MarketPicker({
  markets,
  value,
  onChange,
  label,
}: {
  markets: readonly MarketConfig[];
  value: string;
  onChange: (symbol: string) => void;
  label: string;
}) {
  const { snapshot } = useFunding();
  return (
    <div className={styles.picker} role="group" aria-label={label}>
      {markets.map((m) => {
        const d = snapshot.markets.find((x) => x.symbol === m.symbol);
        return (
          <button
            key={m.symbol}
            type="button"
            className={styles.pick}
            aria-pressed={m.symbol === value}
            onClick={() => onChange(m.symbol)}
          >
            <span className={styles.pickSymbol}>{m.symbol}</span>
            {d?.ok ? (
              <>
                <span className={styles.pickRate}>
                  <RateFigure wad={BigInt(d.last.wad)} />
                  /h
                </span>
                <Annual wad={BigInt(d.last.wad)} className={styles.pickRate} />
              </>
            ) : (
              <span className={styles.pickRate}>no data</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export type RangeKey = "24h" | "7d" | "30d";
export const RANGES: { key: RangeKey; label: string; hours: number }[] = [
  { key: "24h", label: "24 h", hours: 24 },
  { key: "7d", label: "7 d", hours: 168 },
  { key: "30d", label: "30 d", hours: 720 },
];

/** Segmented 24 h / 7 d / 30 d control. */
export function RangeTabs({
  value,
  onChange,
}: {
  value: RangeKey;
  onChange: (r: RangeKey) => void;
}) {
  return (
    <div className={styles.segmented} role="group" aria-label="Range">
      {RANGES.map((r) => (
        <button
          key={r.key}
          type="button"
          aria-pressed={r.key === value}
          onClick={() => onChange(r.key)}
        >
          {r.label}
        </button>
      ))}
    </div>
  );
}

/** Replace the query string without a navigation or a server round trip. */
export function setQuery(params: Record<string, string>) {
  const url = new URL(window.location.href);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  window.history.replaceState(null, "", url);
}
