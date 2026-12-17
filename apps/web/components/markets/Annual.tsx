import { pct, signedPct, simpleAnnual } from "@funding/feed-client";

/**
 * The simple annual equivalent of an hourly rate (× 8,760, not compounded), shown beside it.
 * Signed like the rate; `magnitude` drops the sign, for a bound or spread shown after "±".
 */
export function Annual({
  wad,
  className,
  magnitude = false,
}: {
  wad: bigint;
  className?: string | undefined;
  magnitude?: boolean;
}) {
  const annual = simpleAnnual(wad);
  return (
    <span className={className}>
      <span className="num">{magnitude ? pct(annual, 2) : signedPct(annual, 2)}%</span> simple
      annual
    </span>
  );
}
