"use client";

import { signedPct, simpleAnnual } from "@funding/feed-client";
import { setQuery } from "@/components/markets/controls";
import type { CgLeg, PairsBody } from "@/lib/spread/cg";
import { duration, hhmm } from "@/lib/time";
import styles from "./Spread.module.css";

export const ASSETS = ["SOL", "BTC", "ETH", "HYPE"] as const;

export const annual = (wad: bigint) => `${signedPct(simpleAnnual(wad), 2)}%`;

/** What a leg's figure is, in words: "hour in progress" or "last settled hour". */
export const kindLabel = (l: CgLeg) =>
  l.rateKind === "settled" ? "last settled hour" : "hour in progress";

export const intervalLabel = (m: number) => (m % 60 === 0 ? `${m / 60} h` : `${m} min`);

export function AssetPicker({
  asset,
  onPick,
  data,
}: {
  asset: string;
  onPick: (a: string) => void;
  data: PairsBody | null;
}) {
  return (
    <div className={styles.picker} role="group" aria-label="Asset">
      {ASSETS.map((a) => {
        const n = data?.assets.find((x) => x.symbol === a)?.legs.length ?? null;
        return (
          <button
            key={a}
            type="button"
            className={styles.pick}
            aria-pressed={a === asset}
            onClick={() => {
              onPick(a);
              setQuery({ market: a });
            }}
          >
            <b>{a}</b>
            <span>{n === null ? "…" : `${n} venues`}</span>
          </button>
        );
      })}
    </div>
  );
}

/** "CoinGecko snapshot 19:40 UTC, 4 min ago" and whether it is stale. */
export function Snapshot({ data, now }: { data: PairsBody; now: number }) {
  const c = data.coingecko;
  if (!c.ok || c.snapshotAt === null) {
    return (
      <span className={styles.dim}>
        CoinGecko not read yet{c.staleReason ? ` (${c.staleReason})` : ""}
      </span>
    );
  }
  return (
    <span className={styles.dim}>
      CoinGecko snapshot {hhmm(c.snapshotAt)} UTC, {duration(now - c.snapshotAt)} ago
      {c.stale ? " · stale" : ""}
    </span>
  );
}

/** Shown wherever a spread is shown. */
export function SpreadSignLabel() {
  return (
    <p className={styles.dim}>
      Spread = venue A − venue B, per hour. Positive: A&rsquo;s funding is higher. On every venue
      here a positive rate means longs pay shorts.
    </p>
  );
}
