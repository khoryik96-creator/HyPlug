// Read ad, on a lead from LinkedIn with no text saved (1.159.0): the
// companion reads the ad where the recruiter has it open in a LinkedIn tab
// (it opens nothing) and HyPlug keeps its description as the ad's text
// (POST /v1/job-leads/capture, which fills in the lead saved already).
import { useMutation } from "@tanstack/react-query";

import { api, type Schemas, unwrap } from "../api/client";
import { companionAtLeast, companionCall, useCompanion } from "../companion";
import { JOBS_COMPANION } from "./linkedin/linkedinJobSearch";

interface Read { url: string; company: string; role: string; location: string; date_posted: string; description: string }

/** The plain address of a LinkedIn job ad (as the companion names it), or null. */
export const linkedinJob = (url: string | null) => {
  const m = url ? /^https:\/\/www\.linkedin\.com\/jobs\/view\/([0-9]{1,24})\/?$/.exec(url) : null;
  return m ? `https://www.linkedin.com/jobs/view/${m[1] ?? ""}` : null;
};

/** onRead: the ad's text was kept (the panel reads the lead again). */
export function LeadReadAd({ lead, onRead }: { lead: Schemas["JobLead"]; onRead: () => Promise<void> }) {
  const companion = useCompanion();
  const job = linkedinJob(lead.url);
  const read = useMutation({
    mutationFn: async () => {
      const ad = await companionCall<Read>("jobAdRead", { url: job }, 30_000);
      if (!ad.description.trim()) throw new Error("The ad has not loaded on LinkedIn yet. Wait for it to show in its tab, then Read ad again.");
      return unwrap(await api.POST("/v1/job-leads/capture", { body: { url: `${ad.url}/`, companyName: lead.companyName, title: lead.title, adText: ad.description } }));
    },
    onSuccess: onRead,
  });
  if (!job || companion.ready !== true) return null;
  if (!companionAtLeast(companion.version, JOBS_COMPANION)) return <p className="muted small">Update the companion to {JOBS_COMPANION} to read LinkedIn jobs.</p>;
  return (
    <div className="lead-read-ad">
      <p className="muted small">Open the ad on LinkedIn (Open the ad ↗), then Read ad to keep its text here.</p>
      <button type="button" className="doc-btn" disabled={read.isPending} onClick={() => { read.mutate(); }}>{read.isPending ? "Reading…" : "Read ad"}</button>
      {read.error && <p className="error small" role="alert">{read.error.message}</p>}
    </div>
  );
}
