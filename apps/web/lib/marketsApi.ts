/**
 * Parsing of the funding API's market list and print history (06 §6.4) for the Markets screen
 * (plan/P6-live.md task 10). Only the fields shown are validated (engineering-rules §4: validate
 * external data at the boundary). Pure: used by lib/client/marketsApi.ts and the tests.
 */

import { z } from "zod";

const Dec = z.string().regex(/^-?(0|[1-9]\d*)$/);
const Mean = z.object({ value: Dec, prints: z.number().int() }).nullable();

const ApiMarket = z.object({
  symbol: z.string(),
  latest: z.object({ k: z.number().int(), raw: Dec, effective: Dec }).nullable(),
  mean24h: Mean,
  mean7d: Mean,
  mean30d: Mean,
  validExpiries: z.array(z.number().int()),
});
const Envelope = { stale: z.boolean(), indexerSlot: Dec, clusterSlot: Dec.nullable() };
const MarketsBody = z.object({ ...Envelope, data: z.array(ApiMarket) });
const PrintsBody = z.object({
  ...Envelope,
  data: z.object({
    prints: z.array(
      z.object({ k: z.number().int(), boundary: z.number().int(), raw: Dec, effective: Dec }),
    ),
  }),
});

export interface ApiMean {
  value: bigint;
  prints: number;
}
export interface ApiMarketView {
  symbol: string;
  latest: { k: number; raw: bigint; effective: bigint } | null;
  mean24h: ApiMean | null;
  mean7d: ApiMean | null;
  mean30d: ApiMean | null;
  validExpiries: number[];
}
export interface ApiPrint {
  k: number;
  boundary: number;
  raw: bigint;
  effective: bigint;
}

export type ApiState<T> =
  | { kind: "loading" }
  /** No answer, or an answer that did not validate: the screen says the API is unavailable. */
  | { kind: "error"; message: string }
  /** `stale`: the indexer is behind the cluster (06 §6.5 "indexer behind"). */
  | { kind: "ok"; data: T; stale: boolean };

const mean = (m: z.infer<typeof Mean>): ApiMean | null =>
  m ? { value: BigInt(m.value), prints: m.prints } : null;

export const parseMarkets = (j: unknown) => {
  const b = MarketsBody.parse(j);
  return {
    stale: b.stale,
    data: b.data.map((m): ApiMarketView => ({
      symbol: m.symbol,
      latest: m.latest
        ? { k: m.latest.k, raw: BigInt(m.latest.raw), effective: BigInt(m.latest.effective) }
        : null,
      mean24h: mean(m.mean24h),
      mean7d: mean(m.mean7d),
      mean30d: mean(m.mean30d),
      validExpiries: m.validExpiries,
    })),
  };
};

export const parsePrints = (j: unknown) => {
  const b = PrintsBody.parse(j);
  return {
    stale: b.stale,
    data: b.data.prints.map((p): ApiPrint => ({
      k: p.k,
      boundary: p.boundary,
      raw: BigInt(p.raw),
      effective: BigInt(p.effective),
    })),
  };
};
