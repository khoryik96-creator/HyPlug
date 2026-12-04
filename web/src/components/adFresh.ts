// An ad that just changed (1.121.0), as the card shows it: the AI writing its
// blind version (the Blind tab says so), its blind version just written (the
// Blind tab and the card green, with an outline), or the ad just published
// (the card green, with its careers-page link). "Just" is five minutes, as
// for a CV imported from Outlook. The bell says the same (blind_ad,
// ad_published).
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { api, type Schemas, unwrap } from "../api/client";
import { jobAdsKey } from "../api/keys";
import { blindRewritesKey } from "./BlindRewrite";

export const FRESH_MS = 5 * 60_000;

type Rewrite = Schemas["BlindRewrite"];

/** Whether a moment is within the five minutes before now; one after now (it happened since the card's clock last
 * ticked) counts too: it has only just happened. */
export const fresh = (at: string | null | undefined, now: number) => !!at && now - Date.parse(at) < FRESH_MS;

/** What the card shows of an ad that just changed. */
export function adFreshness(ad: Pick<Schemas["JobAd"], "status" | "publishedAt">, latest: Rewrite | undefined, now: number) {
  return {
    blinding: latest?.status === "queued",
    blindFresh: latest?.status === "done" && fresh(latest.finishedAt, now),
    publishedFresh: ad.status === "published" && fresh(ad.publishedAt, now),
  };
}

/** The ad's latest AI rewrite, followed while it is being written (even with the card folded), and the time, ticking. */
export function useAdFreshness(ad: Schemas["JobAd"]) {
  const client = useQueryClient();
  const runs = useQuery({
    queryKey: blindRewritesKey(ad.id),
    queryFn: async () => unwrap(await api.GET("/v1/job-ads/{adId}/blind-rewrites", { params: { path: { adId: ad.id } } })).items,
    refetchInterval: (q) => (q.state.data?.some((r) => r.status === "queued") ? 3000 : false),
  });
  const latest = runs.data?.[0];
  // Written while the card is shown: the ad's blind text changed with it.
  const was = useRef(latest?.status);
  useEffect(() => {
    if (was.current === "queued" && latest && latest.status !== "queued") void client.invalidateQueries({ queryKey: jobAdsKey(ad.jobId) });
    was.current = latest?.status;
  }, [latest, ad.jobId, client]);
  const [now, setNow] = useState(() => Date.now());
  const state = adFreshness(ad, latest, now);
  // The clock ticks while something is fresh (the green goes after five minutes) or being written.
  const ticking = state.blindFresh || state.publishedFresh || state.blinding;
  useEffect(() => {
    if (!ticking) return undefined;
    const t = setInterval(() => { setNow(Date.now()); }, 15_000);
    return () => { clearInterval(t); };
  }, [ticking]);
  return state;
}
