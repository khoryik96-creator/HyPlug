// A reading Bola makes of a client's benefits or terms: asked for every
// second until it is done or failed, and given up after fifteen minutes (a
// long file is read in parts, each up to minutes).
import { type QueryKey, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";

export const READING_PATIENCE_MS = 15 * 60_000;

/** reading: undefined until the first answer; waiting: not read yet; gaveUp: it was waited for long enough. onBusy is told whether Bola is still at it. */
export function useReading<T extends { status: "reading" | "done" | "failed" }>(queryKey: QueryKey, queryFn: () => Promise<T>, onBusy?: (busy: boolean) => void) {
  const [late, setLate] = useState(false);
  useEffect(() => { const t = setTimeout(() => { setLate(true); }, READING_PATIENCE_MS); return () => { clearTimeout(t); }; }, []);
  const { data, error } = useQuery({
    queryKey, queryFn,
    refetchInterval: (q) => (q.state.data?.status === "reading" && !late ? 1000 : false),
  });
  const waiting = !data || data.status === "reading";
  const busy = waiting && !late && !error;
  useEffect(() => { onBusy?.(busy); }, [onBusy, busy]);
  return { reading: data, error, waiting, gaveUp: waiting && late };
}
