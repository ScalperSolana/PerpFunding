"use client";

import { useState } from "react";
import { HOLD_DELAY_S, type Gate } from "@/lib/marketGate";

/**
 * 06 §6.5 "Held Close and Withdraw": while the gate is "held" the action waits for the print;
 * after the hold delay (60 s on the cluster's clock) the app may offer the worst case.
 */
export function useHold(gate: Gate, now: bigint): { held: boolean; offer: boolean } {
  const [since, setSince] = useState<bigint | null>(null);
  const held = gate === "held";
  // Track the first moment of this hold during render (no effect needed): reset when released.
  if (held && since === null) setSince(now);
  if (!held && since !== null) setSince(null);
  return { held, offer: held && since !== null && now - since >= BigInt(HOLD_DELAY_S) };
}
