import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type JobOrder, type Schemas } from "../api/client";
import * as files from "../api/files";
import { ok, RECRUITER, renderWithClient, testFieldSettings, testMe } from "../test-utils";
import { JobAds } from "./JobAds";

// The Job ads panel's top row (1.209.0): Download and Edit for the open ad, Links, New ad.
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const job = { id: "jo_01jbz6w0m0k8q9x2r3s4t5v6w7", title: "Senior Auditor" } as JobOrder;
const reads = (ads: Schemas["JobAd"][]) =>
  vi.spyOn(api, "GET").mockImplementation(((path: string) =>
    Promise.resolve(path === "/v1/me" ? ok(testMe(RECRUITER)) : path === "/v1/settings/fields" ? ok(testFieldSettings())
      : path === "/v1/jobs/{jobId}/ads" ? ok({ items: ads }) : ok({ items: [] }))) as never);
const draft: Schemas["JobAd"] = {
  id: "ad_01jbz6w0m0k8q9x2r3s4t5v6w7", version: 1, jobId: job.id, title: "Senior Auditor", location: "Kuala Lumpur",
  workType: "full_time", workArrangement: null, salaryText: null, description: null, closesOn: null, status: "draft",
  publishedAt: null, createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z",
  country: "MY", blindTitle: "Senior Auditor", blindDescription: null, blindLocation: "Kuala Lumpur", blindSalaryText: null, clientDescription: null,
  blindEdited: false, blindOutdated: false, publishBlind: true,
};

describe("the job ads panel's top row", () => {
  it("puts the careers page and the job feeds in a Links menu, each opening in a new tab", async () => {
    reads([draft]);
    renderWithClient(<JobAds job={job} canEdit={false} />);
    fireEvent.click(await screen.findByRole("button", { name: "Links" }));
    const links = screen.getAllByRole("menuitem");
    const o = window.location.origin;
    expect(links.map((l) => [l.querySelector("strong")?.textContent, l.getAttribute("href")])).toEqual([
      ["Careers page ↗", `${o}/careers/demo-company`],
      ["Job feed ↗", `${o}/v1/public/careers/demo-company/jobs.xml`],
      // The address to give LinkedIn for job wrapping (1.134.0).
      ["inLinkedIn job feed ↗", `${o}/v1/public/careers/demo-company/linkedin.xml`],
    ]);
    expect(links.every((l) => l.getAttribute("target") === "_blank" && l.getAttribute("rel") === "noreferrer")).toBe(true);
    expect(links[2]?.textContent).toContain("The address you give LinkedIn for job wrapping");
    expect(screen.getByRole("menu", { name: "Links" }).querySelector("[role=separator]"), "the feeds apart from the pages").not.toBeNull();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("the top row: Download and Edit for the open ad, then Links and New ad; the version switch beside the AI's line", async () => {
    reads([draft]);
    renderWithClient(<JobAds job={job} canEdit />);
    const card = await screen.findByRole("article", { name: "Senior Auditor" });
    await screen.findByRole("button", { name: "Links" });
    const top = screen.getByRole("region", { name: "Job ads" }).querySelector(".job-ads-tools") as HTMLElement;
    const named = (el: Element) => [...el.querySelectorAll("button")].map((b) => b.textContent.replace(" ▾", "").trim());
    expect(named(top)).toEqual(["Download", "Edit", "Links", "New ad"]);
    expect(card.querySelector("header button:not(.fold-toggle)")?.textContent, "the card's head: only its status menu").toBe("Draft ▾");
    const line = within(card).getByRole("region", { name: "Blind" }).querySelector(".blind-rewrite-row") as HTMLElement;
    expect(named(line)).toEqual(["Rewrite with AI", "Blind", "Original", "Both"]);
    // Editing: the form, and no Download or Edit (nor New ad) until it is saved or cancelled.
    fireEvent.click(within(top).getByRole("button", { name: "Edit" }));
    expect(await screen.findByRole("form", { name: "Edit ad" })).toBeTruthy();
    expect(named(top)).toEqual(["Links"]);
    expect(within(card).queryByRole("button", { name: "Draft" }), "no status changes while an ad is being written").toBeNull();
  });

  it("downloads the version on screen; side by side, either", async () => {
    reads([draft]);
    const download = vi.spyOn(files, "downloadFrom").mockResolvedValue();
    renderWithClient(<JobAds job={job} canEdit={false} />);
    const card = await screen.findByRole("article", { name: "Senior Auditor" });
    fireEvent.click(await screen.findByRole("button", { name: "Download" }));
    expect(screen.getAllByRole("menuitem").map((m) => m.textContent)).toEqual(["Word (.docx)", "PDF"]);
    fireEvent.click(screen.getByRole("menuitem", { name: "PDF" }));
    expect(download).toHaveBeenCalledWith(`/v1/job-ads/${draft.id}/export?version=blind&format=pdf`, "Senior Auditor (blind).pdf", "application/pdf");
    expect(screen.queryByRole("menu"), "chosen: shut").toBeNull();

    fireEvent.click(within(card).getByRole("button", { name: "Original" }));
    fireEvent.click(screen.getByRole("button", { name: "Download" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Word (.docx)" }));
    expect(download).toHaveBeenLastCalledWith(`/v1/job-ads/${draft.id}/export?version=original&format=docx`, "Senior Auditor.docx", expect.any(String));

    fireEvent.click(within(card).getByRole("button", { name: "Both" }));
    fireEvent.click(screen.getByRole("button", { name: "Download" }));
    const menu = screen.getByRole("menu");
    expect(within(menu).getAllByRole("group").map((g) => g.getAttribute("aria-label"))).toEqual(["Blind", "Original"]);
    fireEvent.click(within(within(menu).getByRole("group", { name: "Original" })).getByRole("menuitem", { name: "PDF" }));
    expect(download).toHaveBeenLastCalledWith(expect.stringContaining("version=original&format=pdf"), "Senior Auditor.pdf", "application/pdf");
    expect(within(card).queryByRole("button", { name: /^Download/ }), "no downloads in the columns").toBeNull();
  });

  it("downloads and edits the open ad: the one opened last, while it is open; none while none is", async () => {
    const older = { ...draft, id: "ad_01jbz6w0m0k8q9x2r3s4t5v6w0", title: "Auditor (old)", blindTitle: "Auditor (old)", version: 4 };
    reads([draft, older]);
    const download = vi.spyOn(files, "downloadFrom").mockResolvedValue();
    renderWithClient(<JobAds job={job} canEdit />);
    await screen.findByRole("article", { name: "Senior Auditor" });
    const fold = (name: string) => { fireEvent.click(screen.getByRole("button", { name })); };
    const pdf = () => {
      fireEvent.click(screen.getByRole("button", { name: "Download" }));
      fireEvent.click(screen.getByRole("menuitem", { name: "PDF" }));
      return download.mock.lastCall?.[0];
    };
    expect((await screen.findByRole("button", { name: "Download" })).getAttribute("title")).toBe("Download Senior Auditor");
    expect(pdf(), "the newest, open").toContain(draft.id);
    fold("Auditor (old)"); // opened under the newest: both open, the older opened last
    expect(screen.getByRole("button", { name: "Download" }).getAttribute("title"), "not the newest above it").toBe("Download Auditor (old)");
    fireEvent.click(screen.getByRole("button", { name: "Download" }));
    expect(screen.getByRole("menu", { name: "Download Auditor (old)" }).querySelector(".action-menu-ad")?.textContent, "the menu says which ad").toBe("Auditor (old)");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(pdf()).toContain(older.id);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(within(await screen.findByRole("form", { name: "Edit ad" })).getByLabelText<HTMLInputElement>("Ad title").value).toBe("Auditor (old)");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fold("Auditor (old)"); // folded again: the newest, still open
    expect(pdf()).toContain(draft.id);
    fold("Senior Auditor"); // none open
    expect(screen.queryByRole("button", { name: "Download" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  });

  it("links the careers page to this job's ad on it, not the whole page; the whole page while none is shown", async () => {
    const live = { ...draft, id: "ad_01jbz6w0m0k8q9x2r3s4t5v6w8", status: "published" as const, publishedAt: "2026-11-02T00:00:00Z" };
    const closed = { ...live, id: "ad_01jbz6w0m0k8q9x2r3s4t5v6w9", closesOn: "2020-01-01" };
    reads([closed, draft, live]);
    renderWithClient(<JobAds job={job} canEdit={false} />);
    fireEvent.click(await screen.findByRole("button", { name: "Links" }));
    expect(screen.getByRole("menuitem", { name: "This ad on the careers page" }).getAttribute("href"))
      .toBe(`${window.location.origin}/careers/demo-company/${live.id}`);
    expect(screen.getByRole("menuitem", { name: "Careers page" }).getAttribute("href"), "and under it, the whole careers page")
      .toBe(`${window.location.origin}/careers/demo-company`);
    expect(screen.getAllByRole("menuitem").filter((l) => l.getAttribute("href")?.includes(closed.id)), "past its closing date: not linked").toEqual([]);
  });
});
