// What the tests of a job's ads share: a made-up job, its ad, a rewrite by the AI and a stand-in for what the panel reads.
import { vi } from "vitest";

import { api, type JobOrder, type Schemas } from "../../api/client";
import { ok, RECRUITER, testFieldSettings, testMe } from "../../test-utils";
import type { Ad, Rewrite } from "./adState";

export const JOB: JobOrder = {
  id: "jo_01jbz6w0m0k8q9x2r3s4t5v6w7", version: 2, companyId: "comp_01jbz6w0m0k8q9x2r3s4t5v6w7", companyName: "Northwind Trading Sdn Bhd",
  contactId: null, contactName: null, title: "Finance Manager", status: "open", location: "Shah Alam",
  workType: "full_time", workArrangement: "hybrid", openings: 1, description: "Run the close.", country: "MY", intakeDate: "2026-11-01",
  restrictedFields: ["salary"], ownerId: null, ownerName: null, createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z",
};

/** A draft with its text and its blind version. */
export const AD: Ad = {
  id: "ad_01jbz6w0m0k8q9x2r3s4t5v6w7", version: 3, jobId: JOB.id, title: "Finance Manager at Northwind", location: "Northwind hub, Shah Alam", country: "MY",
  workType: "full_time", workArrangement: null, salaryText: "RM 9,000", description: "Northwind is growing.\n\nWhat you will do:\n- Run the close at Northwind",
  closesOn: null, status: "draft", publishedAt: null, createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z",
  blindTitle: "Finance Manager", blindDescription: "A trading group is growing.\n\nTech stack: SAP FICO, Excel\n\nWhat you will do:\n- Run the close",
  blindLocation: "Shah Alam", blindSalaryText: "RM 9,000", clientDescription: null, blindEdited: false, blindOutdated: false, publishBlind: true,
};
export const LIVE: Ad = { ...AD, status: "published", publishedAt: "2026-11-02T00:00:00Z" };
/** With the AI's blind text, as the server keeps it once a rewrite is done. */
export const byAI = (ad: Ad): Ad => ({ ...ad, blindEdited: true, updatedAt: "2026-11-02T00:01:00Z" });

/** A rewrite by the AI, done long ago unless told otherwise. */
export const rewrite = (over: Partial<Rewrite> = {}): Rewrite => ({
  id: "jbr_1", adId: AD.id, status: "done", tone: "professional", strength: "medium", error: null, warnings: [], retried: false,
  model: "made-up", tokens: 1600, publish: false, publishProblem: null, createdAt: "2026-11-02T00:00:00Z", finishedAt: "2026-11-02T00:01:00Z", ...over,
});

/** Answers what the panel reads; what it holds may change while a test runs. */
export function holdAds(start: { ads?: Ad[]; rewrites?: Rewrite[]; jds?: Schemas["JdFile"][] } = {}) {
  const held = { ads: start.ads ?? [], rewrites: start.rewrites ?? [], jds: start.jds ?? [] };
  const get = vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(
    path === "/v1/me" ? ok(testMe(RECRUITER)) : path === "/v1/settings/fields" ? ok(testFieldSettings())
      : path === "/v1/jobs/{jobId}/ads" ? ok({ items: held.ads }) : path === "/v1/jobs/{jobId}/jd-files" ? ok({ items: held.jds })
        : path === "/v1/job-ads/{adId}/blind-rewrites" ? ok({ items: held.rewrites }) : path === "/v1/job-ads/{adId}" ? ok(held.ads[0]) : ok({ items: [] }),
  )) as never);
  return { held, get };
}
