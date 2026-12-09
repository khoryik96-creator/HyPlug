import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import { testMe } from "../../test-utils";
import { answerJobAd, captureOf, NOT_ALLOWED } from "./linkedinJobAds";

afterEach(() => { vi.restoreAllMocks(); });

const ad = {
  url: "https://www.linkedin.com/jobs/view/4300000001/", companyName: " Maju Foods Bhd ", title: "HR Business Partner",
  location: "Petaling Jaya", postedAt: "2026-12-02T00:00:00Z", adText: "About the role\nPartner the plant managers.", companyUrl: "https://www.linkedin.com/company/maju-foods/",
};
const saved = (status: number) => ({
  data: { id: "lead_5", companyName: "Maju Foods Bhd", title: "HR Business Partner" }, error: undefined, response: new Response(null, { status }),
});

describe("Save this job ad, from the companion's side panel", () => {
  it("saves only the ad's own fields", () => {
    expect(captureOf(ad)).toEqual({
      url: ad.url, companyName: "Maju Foods Bhd", title: "HR Business Partner", location: "Petaling Jaya", postedAt: ad.postedAt, adText: ad.adText,
    });
    expect(captureOf({ ...ad, postedAt: "2 days ago", location: " ", adText: "" })).toMatchObject({ postedAt: undefined, location: undefined, adText: undefined });
  });

  it("says Saved to Leads for a new ad and Already in Leads for one saved before, with the lead's page", async () => {
    vi.spyOn(api, "GET").mockResolvedValue({ data: testMe(["leads:read", "leads:manage"]), error: undefined, response: new Response(null, { status: 200 }) });
    const post = vi.spyOn(api, "POST").mockResolvedValueOnce(saved(201)).mockResolvedValueOnce(saved(200));
    const client = new QueryClient();
    const first = await answerJobAd(client, { step: "jobAdSave", ad });
    expect(first).toMatchObject({ status: "created", companyName: "Maju Foods Bhd", title: "HR Business Partner" });
    expect("url" in first && first.url.endsWith("#/leads?lead=lead_5")).toBe(true);
    expect(await answerJobAd(client, { step: "jobAdSave", ad })).toMatchObject({ status: "existing" });
    expect(post).toHaveBeenCalledWith("/v1/job-leads/capture", { body: captureOf(ad) });
  });

  it("saves nothing for a role that cannot save leads", async () => {
    vi.spyOn(api, "GET").mockResolvedValue({ data: testMe(["leads:read"]), error: undefined, response: new Response(null, { status: 200 }) });
    const post = vi.spyOn(api, "POST");
    expect(await answerJobAd(new QueryClient(), { step: "jobAdSave", ad })).toEqual({ error: NOT_ALLOWED });
    expect(post).not.toHaveBeenCalled();
  });
});
