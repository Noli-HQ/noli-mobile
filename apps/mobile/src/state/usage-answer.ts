import type { UsageModelFilter } from "@noli/contracts/usage";
import * as Equal from "effect/Equal";
import type * as AsyncResult from "effect/reactivity/AsyncResult";

/** A live stream can stay waiting after a successful emission. Accept that
 * value, including while reconnecting, but never a failure's previousSuccess.
 * It can predate a permission denial even if the latest failure is offline. */
export function usageAnswer<T>(result: AsyncResult.AsyncResult<T, unknown>): T | null {
  return result._tag === "Success" ? result.value : null;
}

/** Compare the requested filters. The server sorts and deduplicates selectors
 * and can omit an empty exclusion in the returned summary. */
export function previousTranscript<T>(
  prior:
    | { readonly summary: T | null; readonly requestedFilter?: UsageModelFilter | undefined }
    | undefined,
  requestedFilter: UsageModelFilter | undefined,
): T | null {
  return prior && Equal.equals(prior.requestedFilter, requestedFilter) ? prior.summary : null;
}

/** A persisted query can replay a denied answer as Success while offline.
 * Require a settled live read first. Once this window has a confirmed report,
 * allow incremental updates during a live refresh. A failure resets the gate. */
export function transcriptAnswer<T>(
  result: AsyncResult.AsyncResult<T, unknown>,
  live: boolean,
  previous: T | null,
): T | null {
  const value = usageAnswer(result);
  return (live && (!result.waiting || previous !== null)) || value === previous ? value : null;
}
