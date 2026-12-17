import { LIVE_APP } from "@funding/feed-client";
import { Notice } from "./Notice";

/**
 * Public edition: shown where a view needs the private pricing model (packages/feed-client
 * PRIVATE.md). Links to the same view on the live site, where the model runs.
 */
export function PrivateModelNotice({ path }: { path: string }) {
  return (
    <Notice title="This view uses our private pricing model.">
      The public repository does not include it.{" "}
      <a href={`${LIVE_APP}${path}`} target="_blank" rel="noopener noreferrer">
        See it live →
      </a>
    </Notice>
  );
}
