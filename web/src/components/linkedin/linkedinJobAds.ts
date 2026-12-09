// Save this job ad, in the LinkedIn companion's side panel (companion
// 1.17.0, HyPlug 1.159.0): the recruiter clicks it on a LinkedIn job ad, the
// companion reads that ad and hands it here, and this page saves it to Job
// leads with the recruiter's own sign-in (POST /v1/job-leads/capture: from
// LinkedIn, its description as the ad's text). One ad is one lead, so an ad
// saved before is "Already in Leads" (it gets what it lacked). The answer
// links to the lead (#/leads?lead=<id> opens its panel).
import type { QueryClient } from "@tanstack/react-query";

import { api, type Schemas, unwrap } from "../../api/client";
import type { JobAdAsk } from "../../companion";
import { jobLeadsKey } from "../LeadRow";
import { link } from "../whatsapp/whatsappImports";

export const NOT_ALLOWED = "Your role cannot save leads in HyPlug.";

/** The answer: saved (created) or there already (existing), with the lead's page; or why not. */
export type JobAdAnswer = { status: "created" | "existing"; url: string; companyName: string; title: string } | { error: string };

/** The ad as the capture takes it: only its own fields (the company's LinkedIn page is not kept on a lead). */
export function captureOf(ad: JobAdAsk["ad"]): Schemas["JobLeadCapture"] {
  const cut = (v: string | undefined, n: number) => (v?.trim() ? v.trim().slice(0, n) : undefined);
  return {
    url: ad.url.slice(0, 1000), companyName: ad.companyName.trim().slice(0, 200), title: ad.title.trim().slice(0, 200),
    location: cut(ad.location, 200), postedAt: ad.postedAt && !Number.isNaN(Date.parse(ad.postedAt)) ? ad.postedAt : undefined,
    adText: cut(ad.adText, 40000),
  };
}

export const leadLink = (id: string) => link(`#/leads?lead=${encodeURIComponent(id)}`);

/** Saves the ad the side panel read, and says what became of it. */
export async function answerJobAd(client: QueryClient, ask: JobAdAsk): Promise<JobAdAnswer> {
  const me = unwrap(await api.GET("/v1/me"));
  if (!me.permissions.includes("leads:manage")) return { error: NOT_ALLOWED };
  const res = await api.POST("/v1/job-leads/capture", { body: captureOf(ask.ad) });
  const lead = unwrap(res);
  void client.invalidateQueries({ queryKey: jobLeadsKey });
  return { status: res.response.status === 201 ? "created" : "existing", url: leadLink(lead.id), companyName: lead.companyName, title: lead.title };
}
