// Where a job's ad is on its way to the careers page (1.307.0, the steps on
// top of it): written, blinded by the AI, live. Followed while the AI writes,
// so the screen changes as it happens. "Just" is five minutes, as for a CV
// imported from Outlook; the bell says the same (blind_ad, ad_published).
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { api, ApiError, type JobOrder, type Schemas, unwrap } from "../../api/client";
import { jobAdsKey } from "../../api/keys";
import { onCareersPage } from "../JobFilePicker";

export type Ad = Schemas["JobAd"];
export type Rewrite = Schemas["BlindRewrite"];
export type Version = Schemas["JobAdVersion"];
/** What of an ad is on screen: one of its versions, or both side by side. */
export type Shown = Version | "both";

export const blindRewritesKey = (adId: string) => ["blind-rewrites", adId] as const;

export const FRESH_MS = 5 * 60_000;
/** How far ahead of the browser's clock the server's may be and a moment still count (the clocks are never quite the same). */
export const SKEW_MS = 60_000;

/** Whether a moment is within the five minutes before now (or up to a minute after it: the server's clock may be ahead). */
export const fresh = (at: string | null | undefined, now: number) => {
  if (!at) return false;
  const since = now - Date.parse(at);
  return since > -SKEW_MS && since < FRESH_MS;
};

/** What the steps say of the ad, from its latest rewrite by the AI (if any). */
export function adStage(ad: Ad, latest: Rewrite | undefined, now: number) {
  const draft = ad.status === "draft";
  return {
    /** The AI is writing its blind version. */
    blinding: latest?.status === "queued",
    /** Written, it goes on the careers page by itself. */
    byItself: latest?.status === "queued" && latest.publish && draft && ad.publishBlind,
    blindFresh: latest?.status === "done" && fresh(latest.finishedAt, now),
    /** Why the AI wrote nothing; no longer once its blind ad was changed since. */
    failed: latest?.status === "failed" && !(ad.blindEdited && Date.parse(ad.updatedAt) > Date.parse(latest.finishedAt ?? latest.createdAt)),
    /** Why it did not go up by itself, though it was to. */
    keptOff: draft && latest?.status === "done" ? latest.publishProblem : null,
    live: onCareersPage(ad),
    liveFresh: ad.status === "published" && fresh(ad.publishedAt, now),
  };
}

/** The ad's latest rewrite by the AI and what the steps say, followed while it is being written. */
export function useAdStage(ad: Ad, jobStatus: JobOrder["status"]) {
  const client = useQueryClient();
  const runs = useQuery({
    // Read again once the ad or its job's status changed: what kept it off the careers page may be put right.
    queryKey: [...blindRewritesKey(ad.id), ad.version, jobStatus], placeholderData: keepPreviousData,
    queryFn: async () => unwrap(await api.GET("/v1/job-ads/{adId}/blind-rewrites", { params: { path: { adId: ad.id } } })).items,
    refetchInterval: (q) => (q.state.data?.some((r) => r.status === "queued") ? 3000 : false),
  });
  const latest = runs.data?.[0];
  // Written while it is shown: the ad's blind text, and whether it is live, changed with it.
  const was = useRef(latest?.status);
  useEffect(() => {
    if (was.current === "queued" && latest && latest.status !== "queued") void client.invalidateQueries({ queryKey: jobAdsKey(ad.jobId) });
    was.current = latest?.status;
  }, [latest, ad.jobId, client]);
  // The clock ticks while the ad is shown, so "just now" comes as it happens and goes after five minutes.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => { setNow(Date.now()); }, 15_000);
    return () => { clearInterval(t); };
  }, []);
  return { latest, read: runs.data !== undefined, error: runs.error, stage: adStage(ad, latest, now) };
}

const WRITTEN = ["title", "location", "country", "workType", "workArrangement", "salaryText", "description", "closesOn", "clientDescription"] as const;
/** Whether an ad changed only by the AI's doing: its blind version came in, and with it the draft went up by itself. */
const onlyByTheAI = (was: Ad, now: Ad) => WRITTEN.every((field) => now[field] === was[field])
  && (now.status === was.status || (was.status === "draft" && now.status === "published"));

/** Saves a change of an ad. One refused only because the AI finished its blind version meanwhile is sent again; making the blind version again never is, for a colleague may have edited it. */
export async function saveAd(was: Ad, change: Omit<Schemas["JobAdUpdate"], "version">): Promise<Ad> {
  const ad = { params: { path: { adId: was.id } } };
  const send = async (version: number) => unwrap(await api.PATCH("/v1/job-ads/{adId}", { ...ad, body: { version, ...change } }));
  try {
    return await send(was.version);
  } catch (e) {
    if (!(e instanceof ApiError) || e.code !== "CONFLICT_STALE_VERSION") throw e;
    const now = unwrap(await api.GET("/v1/job-ads/{adId}", ad));
    if (change.remakeBlind || !onlyByTheAI(was, now)) throw e;
    return await send(now.version);
  }
}

/** Which of a job's ads is on screen (the one a link names, else the newest) and which version of each. */
export function useShownAd(list: Ad[], linkedAd: string) {
  const [picked, setPicked] = useState(linkedAd);
  const [views, setViews] = useState<Record<string, Shown>>({});
  const ad = list.find((a) => a.id === picked) ?? list[0];
  return {
    ad,
    pick: setPicked,
    /** The version picked, else the one the careers page shows. */
    shown: ad ? views[ad.id] ?? (ad.publishBlind ? "blind" : "original") : "blind",
    show: (id: string, view: Shown) => { setViews((v) => ({ ...v, [id]: view })); },
  };
}
