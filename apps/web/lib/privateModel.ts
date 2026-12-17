import { isPrivateModel } from "@funding/feed-client";

/**
 * Public edition: runs a call into the pricing model and returns `null` when the model is
 * private (the stubs throw `PrivateModelError`). Any other error is thrown again.
 */
export function orPrivate<T>(f: () => T): T | null {
  try {
    return f();
  } catch (e) {
    if (isPrivateModel(e)) return null;
    throw e;
  }
}
