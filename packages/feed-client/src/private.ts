/**
 * Public edition. The pricing model behind `indicative.ts`, `ticket.ts` and `hedge.ts` is private
 * (see ../PRIVATE.md). Every function of those files that prices throws this error; the views
 * that call them catch it and show where the model runs live.
 */

export const LIVE_APP = "https://perpfunding.trade";

export class PrivateModelError extends Error {
  /** The same view on the live site, where the model runs. */
  readonly live: string;
  constructor(path = "/app/curve") {
    super(`Pricing model is private. Live: ${LIVE_APP}${path}`);
    this.name = "PrivateModelError";
    this.live = `${LIVE_APP}${path}`;
  }
}

export const isPrivateModel = (e: unknown): e is PrivateModelError =>
  e instanceof PrivateModelError;
