// A form Bola fills in opens with what is saved since the reading was handed
// over, never an older copy: a colleague's save meanwhile is what it starts
// from. Read again at once, and while that fails every few seconds (never in
// a loop as fast as the server answers).
import { useEffect } from "react";

export const SAVED_AGAIN_MS = 5000;

type Saved = { dataUpdatedAt: number; errorUpdatedAt: number; isFetching: boolean; refetch: () => Promise<unknown> };

/** Whether what is shown was read at or after `at` (0: nothing waits for it). */
export function useSavedSince(at: number, { dataUpdatedAt, errorUpdatedAt, isFetching, refetch }: Saved): boolean {
  const stale = dataUpdatedAt < at, failed = errorUpdatedAt >= at;
  useEffect(() => {
    if (!stale || isFetching) return undefined;
    if (!failed) { void refetch(); return undefined; }
    const again = setTimeout(() => { void refetch(); }, SAVED_AGAIN_MS);
    return () => { clearTimeout(again); };
  }, [stale, failed, isFetching, refetch]);
  return !stale && !isFetching;
}
