import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type JobOrder, type Schemas } from "../api/client";
import { failure, ok, RECRUITER, renderWithClient, sentBody, testFieldSettings, testMe } from "../test-utils";
import { AdText } from "./AdText";
import { JobAds } from "./JobAds";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const job: JobOrder = {
  id: "jo_01jbz6w0m0k8q9x2r3s4t5v6w7", version: 2, companyId: "comp_01jbz6w0m0k8q9x2r3s4t5v6w7", companyName: "Maybank",
  contactId: null, contactName: null, title: "Senior Auditor", status: "open", location: "Kuala Lumpur",
  workType: "full_time", workArrangement: "hybrid", openings: 2, description: "Audit banks.", country: "MY", intakeDate: "2026-11-01",
  restrictedFields: ["salary"], ownerId: null, ownerName: null, createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z",
};
/** Answers the panel's reads: who is signed in (for the careers link), and the ads. */
const reads = (ads: Schemas["JobAd"][]) =>
  vi.spyOn(api, "GET").mockImplementation(((path: string) =>
    Promise.resolve(path === "/v1/me" ? ok(testMe(RECRUITER)) : path === "/v1/settings/fields" ? ok(testFieldSettings())
      : path === "/v1/jobs/{jobId}/jd-files" ? ok({ items: [] }) : ok({ items: ads }))) as never);

const draft: Schemas["JobAd"] = {
  id: "ad_01jbz6w0m0k8q9x2r3s4t5v6w7", version: 1, jobId: job.id, title: "Senior Auditor", location: "Kuala Lumpur",
  workType: "full_time", workArrangement: null, salaryText: "RM 9,000", description: null, closesOn: null, status: "draft",
  publishedAt: null, createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z",
  country: "MY", blindTitle: "Senior Auditor", blindDescription: null, blindLocation: "Kuala Lumpur", blindSalaryText: "RM 9,000", clientDescription: null,
  blindEdited: false, blindOutdated: false, publishBlind: true,
};

describe("ad text", () => {
  it("shows paragraphs and bullet points, and never runs HTML", () => {
    const { container } = render(<AdText text={"We are hiring.\n\nYou bring:\n- SAP FICO\n• Excel\n<img src=x onerror=alert(1)>"} />);
    expect([...container.querySelectorAll("li")].map((li) => li.textContent)).toEqual(["SAP FICO", "Excel"]);
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toContain("<img src=x onerror=alert(1)>");
  });
});

describe("job ads", () => {
  it("starts a new ad from the job's own details", async () => {
    reads([]);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(draft));
    renderWithClient(<JobAds job={job} canEdit />);
    fireEvent.click(await screen.findByRole("button", { name: "New ad" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Blank ad/ }));
    fireEvent.change(screen.getByLabelText("Salary shown on the ad"), { target: { value: "RM 9,000 - 12,000" } });
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(sentBody(post)).toEqual({
      title: "Senior Auditor", location: "Kuala Lumpur", workType: "full_time", workArrangement: "hybrid",
      salaryText: "RM 9,000 - 12,000", closesOn: null, description: "Audit banks.",
      country: "MY", clientDescription: null, publishBlind: true, // the job's country; new ads go out blind
    });
  });

  it("writes an ad from a job description dropped on the panel; a PDF is read first", async () => {
    const details: Schemas["JdDetails"] = {
      title: "Finance Manager", location: "Petaling Jaya", country: "MY", workType: "contract", workArrangement: "remote",
      salaryText: "RM 12,000 - 15,000 per month", closesOn: "2026-12-31", description: "Maju Foods needs a Finance Manager.\n- Lead closing",
    };
    const jdFile = { id: "jdf_01jbz6w0m0k8q9x2r3s4t5v6w7", jobId: job.id, fileName: "JD.pdf", error: null, createdAt: "x" };
    const get = vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(
      path === "/v1/me" ? ok(testMe(RECRUITER)) : path === "/v1/settings/fields" ? ok(testFieldSettings())
        : path === "/v1/jd-files/{jdFileId}" ? ok({ ...jdFile, status: "read", details }) : ok({ items: [] }),
    )) as never);
    const send = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ...jdFile, status: "reading", details: null }), { status: 201 }));
    vi.stubGlobal("fetch", send);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(draft));
    renderWithClient(<JobAds job={job} canEdit />);

    // Dropped anywhere on the panel: no box to aim at.
    const panel = await screen.findByRole("region", { name: "Job ads" });
    fireEvent.drop(panel, { dataTransfer: { files: [new File(["%PDF"], "JD.pdf")], types: ["Files"] } });
    const form = await screen.findByRole("form", { name: "New ad" });
    expect(send.mock.calls[0]?.[0]).toBe(`/v1/jobs/${job.id}/jd-files`);
    await waitFor(() => { expect(within(form).getByLabelText<HTMLInputElement>("Ad title").value).toBe("Finance Manager"); }, { timeout: 4000 });
    expect(get).toHaveBeenCalledWith("/v1/jd-files/{jdFileId}", { params: { path: { jdFileId: jdFile.id } } });
    expect(within(form).getByText(/Filled in from JD.pdf/)).toBeTruthy();

    fireEvent.click(within(form).getByRole("button", { name: "Save as draft" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(sentBody(post)).toEqual({
      title: "Finance Manager", location: "Petaling Jaya", country: "MY", workType: "contract", workArrangement: "remote",
      salaryText: "RM 12,000 - 15,000 per month", closesOn: "2026-12-31", description: "Maju Foods needs a Finance Manager.\n- Lead closing",
      clientDescription: null, publishBlind: true,
    });
    vi.unstubAllGlobals();
  });

  it("writes an ad from the JD kept with the job, without asking for it again", async () => {
    const details: Schemas["JdDetails"] = {
      title: "Finance Manager", location: "Petaling Jaya", country: "MY", workType: "contract", workArrangement: "remote",
      salaryText: "RM 12,000 - 15,000 per month", closesOn: "2026-12-31", description: "Maju Foods needs a Finance Manager.",
    };
    const kept = (id: string, fileName: string, d: Schemas["JdDetails"] | null, status: Schemas["JdFile"]["status"] = "read") => ({
      id, jobId: job.id, fileName, contentType: "application/pdf", sizeBytes: 900, status, error: null, details: d, pdfStatus: null, createdAt: "2026-11-02T00:00:00Z",
    });
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(
      path === "/v1/me" ? ok(testMe(RECRUITER)) : path === "/v1/settings/fields" ? ok(testFieldSettings())
        : path === "/v1/jobs/{jobId}/jd-files" ? ok({ items: [kept("jdf_new", "Finance Manager JD.pdf", details),
          kept("jdf_old", "Old JD.docx", { ...details, title: "Accountant", description: "An older brief." })] })
          : ok({ items: [] }),
    )) as never);
    const send = vi.fn();
    vi.stubGlobal("fetch", send);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(draft));
    renderWithClient(<JobAds job={job} canEdit />);
    fireEvent.click(await screen.findByRole("button", { name: "New ad" }));
    const fromJd = await screen.findByRole("menuitem", { name: /From the job's JD/ });
    expect(fromJd.textContent, "the newest JD kept, named").toContain("Finance Manager JD.pdf");
    fireEvent.click(fromJd);
    const form = await screen.findByRole("form", { name: "New ad" });
    await waitFor(() => { expect(within(form).getByLabelText<HTMLInputElement>("Ad title").value).toBe("Finance Manager"); });
    expect(within(form).getByText(/Filled in from Finance Manager JD.pdf, kept with the job/)).toBeTruthy();
    expect(send, "nothing uploaded again").not.toHaveBeenCalled();
    fireEvent.change(within(form).getByLabelText("Fill in from the job's JD"), { target: { value: "jdf_old" } });
    expect(within(form).getByLabelText<HTMLInputElement>("Ad title").value).toBe("Accountant");
    fireEvent.click(within(form).getByRole("button", { name: "Save as draft" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(sentBody(post)).toMatchObject({ title: "Accountant", description: "An older brief.", salaryText: "RM 12,000 - 15,000 per month" });
    vi.unstubAllGlobals();
  });

  it("starts a blank ad from the job's details even when the job has a JD", async () => {
    const kept = { id: "jdf_new", jobId: job.id, fileName: "Finance Manager JD.pdf", contentType: "application/pdf", sizeBytes: 900, status: "read", error: null,
      details: { title: "Finance Manager", location: null, country: null, workType: null, workArrangement: null, salaryText: null, closesOn: null, description: "From the JD." },
      pdfStatus: null, createdAt: "2026-11-02T00:00:00Z" };
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(
      path === "/v1/me" ? ok(testMe(RECRUITER)) : path === "/v1/settings/fields" ? ok(testFieldSettings())
        : path === "/v1/jobs/{jobId}/jd-files" ? ok({ items: [kept] }) : ok({ items: [] }),
    )) as never);
    renderWithClient(<JobAds job={job} canEdit />);
    fireEvent.click(await screen.findByRole("button", { name: "New ad" }));
    await screen.findByRole("menuitem", { name: /From the job's JD/ }); // the JD is in, so it would have been used
    fireEvent.click(screen.getByRole("menuitem", { name: /Blank ad/ }));
    const form = await screen.findByRole("form", { name: "New ad" });
    expect(within(form).getByLabelText<HTMLInputElement>("Ad title").value).toBe("Senior Auditor");
    expect(within(form).queryByText(/Filled in from/)).toBeNull();
  });

  it("starts no ad from a file that is not a JD, and names it", async () => {
    reads([draft]);
    const send = vi.fn();
    vi.stubGlobal("fetch", send);
    renderWithClient(<JobAds job={job} canEdit />);
    const panel = await screen.findByRole("article", { name: "Senior Auditor" }).then(() => screen.getByRole("region", { name: "Job ads" }));
    fireEvent.drop(panel, { dataTransfer: { files: [new File(["x"], "Budget.xlsx")], types: ["Files"] } });
    expect((await screen.findByRole("alert")).textContent).toMatch(/Not a JD .*: Budget\.xlsx/);
    expect(screen.queryByRole("form", { name: "New ad" })).toBeNull();
    expect(send).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("says there is no ad only once the ads are in", async () => {
    let answer: (v: unknown) => void = () => undefined;
    vi.spyOn(api, "GET").mockImplementation(((path: string) =>
      path === "/v1/jobs/{jobId}/ads" ? new Promise((r) => { answer = r; })
        : Promise.resolve(path === "/v1/me" ? ok(testMe(RECRUITER)) : path === "/v1/settings/fields" ? ok(testFieldSettings()) : ok({ items: [] }))) as never);
    renderWithClient(<JobAds job={job} canEdit />);
    await screen.findByRole("button", { name: "New ad" });
    expect(screen.queryByText(/No ad yet/), "still loading").toBeNull();
    answer(ok({ items: [] }));
    expect(await screen.findByText(/No ad yet/)).toBeTruthy();
  });

  it("opens an ad on the version the careers page shows", async () => {
    reads([{ ...draft, status: "published", publishBlind: false }]);
    renderWithClient(<JobAds job={job} canEdit={false} />);
    const ad = await screen.findByRole("article", { name: "Senior Auditor" });
    expect(within(ad).getByRole("region", { name: "As written" })).toBeTruthy();
    expect(within(ad).queryByRole("region", { name: "Blind" })).toBeNull();
  });

  it("publishes with the ad's version and says why when it cannot", async () => {
    reads([draft]);
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(
      failure("JOB_AD_NOT_PUBLISHABLE", "Write the ad's text before publishing it.", undefined, 422),
    );
    renderWithClient(<JobAds job={job} canEdit />);
    const ad = await screen.findByRole("article", { name: "Senior Auditor" });
    fireEvent.click(within(ad).getByRole("button", { name: "Publish" }));
    expect(await screen.findByText("Write the ad's text before publishing it.")).toBeTruthy();
    expect(sentBody(patch)).toEqual({ version: 1, status: "published" });
  });

  it("gives viewers no buttons", async () => {
    reads([draft]);
    renderWithClient(<JobAds job={job} canEdit={false} />);
    await screen.findByRole("article", { name: "Senior Auditor" });
    expect((await screen.findByRole("link", { name: "Careers page" })).getAttribute("href")).toBe(`${window.location.origin}/careers/demo-company`);
    // The address to give LinkedIn for job wrapping (1.134.0), beside the job feed.
    expect(screen.getByRole("link", { name: "LinkedIn job feed (job wrapping)" }).getAttribute("href"))
      .toBe(`${window.location.origin}/v1/public/careers/demo-company/linkedin.xml`);
    // They may fold the panel and the ad, pick a version to read, and download the ad (Word, PDF); not change it.
    expect(screen.queryAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent)).toEqual(
      ["Job ads", "Senior Auditor", "Download the blind ad as Word", "Download the blind ad as PDF", "Blind", "As written", "Side by side"],
    );
  });

  it("downloads beside Publish on the card's head, the version icons beside Rewrite with AI", async () => {
    reads([draft]);
    renderWithClient(<JobAds job={job} canEdit />);
    const card = await screen.findByRole("article", { name: "Senior Auditor" });
    const head = card.querySelector("header") as HTMLElement;
    const named = (el: Element) => [...el.querySelectorAll("button")].map((b) => b.getAttribute("aria-label") ?? b.textContent);
    expect(named(head.querySelector(".posting-card-actions") as HTMLElement)).toEqual(
      ["Download the blind ad as Word", "Download the blind ad as PDF", "Edit", "Publish", "Close ad"],
    );
    const top = within(card).getByRole("region", { name: "Blind" }).querySelector(".blind-rewrite-row") as HTMLElement;
    expect(named(top)).toEqual(["Rewrite with AI", "Blind", "As written", "Side by side"]);
    // As written: the icons stay at the top right, and the downloads are the ad as written's.
    fireEvent.click(within(card).getByRole("button", { name: "As written" }));
    expect(within(within(card).getByRole("region", { name: "As written" })).getByRole("button", { name: "Blind" })).toBeTruthy();
    expect(within(head).getByRole("button", { name: "Download the ad as written as PDF" })).toBeTruthy();
    // Side by side: each column has its own downloads, none on the head.
    fireEvent.click(within(card).getByRole("button", { name: "Side by side" }));
    expect(within(head).queryByRole("button", { name: /^Download/ })).toBeNull();
  });

  it("folds into a card per ad: the newest open, older ones closed; one version at a time if wanted", async () => {
    const older = { ...draft, id: "ad_01jbz6w0m0k8q9x2r3s4t5v6w0", title: "Auditor (old)" };
    reads([draft, older]);
    renderWithClient(<JobAds job={job} canEdit={false} />);
    const newest = await screen.findByRole("article", { name: "Senior Auditor" });
    const old = screen.getByRole("article", { name: "Auditor (old)" });
    expect(within(newest).getByRole("region", { name: "Blind" }), "what candidates see, first").toBeTruthy();
    expect(within(newest).queryByRole("region", { name: "As written" })).toBeNull();
    expect(within(old).queryByRole("region", { name: "Blind" })).toBeNull();
    expect(screen.getByText("2 ads · 0 on the careers page")).toBeTruthy();

    fireEvent.click(within(newest).getByRole("button", { name: "Side by side" }));
    expect(within(newest).getByRole("region", { name: "As written" })).toBeTruthy();
    expect(within(newest).getByRole("region", { name: "Blind" })).toBeTruthy();

    fireEvent.click(within(old).getByRole("button", { name: "Auditor (old)" }));
    fireEvent.click(within(old).getByRole("button", { name: "As written" }));
    expect(within(old).getByRole("region", { name: "As written" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Job ads" }));
    expect(screen.queryByRole("article")).toBeNull();
  });

  it("links the careers page to this job's ad on it, not the whole page; the whole page while none is shown", async () => {
    const live = { ...draft, id: "ad_01jbz6w0m0k8q9x2r3s4t5v6w8", status: "published" as const, publishedAt: "2026-11-02T00:00:00Z" };
    const closed = { ...live, id: "ad_01jbz6w0m0k8q9x2r3s4t5v6w9", closesOn: "2020-01-01" };
    reads([closed, draft, live]);
    renderWithClient(<JobAds job={job} canEdit={false} />);
    expect((await screen.findByRole("link", { name: "This job's ad on the careers page" })).getAttribute("href"))
      .toBe(`${window.location.origin}/careers/demo-company/${live.id}`);
    expect(screen.getByRole("link", { name: "Careers page" }).getAttribute("href"), "and beside it, the whole careers page")
      .toBe(`${window.location.origin}/careers/demo-company`);
    expect(screen.getAllByRole("link").filter((l) => l.getAttribute("href")?.includes(closed.id)), "past its closing date: not linked").toEqual([]);
  });

  it("gives published ads a link per job board", async () => {
    reads([{ ...draft, status: "published", publishedAt: "2026-11-01T00:00:00Z", description: "Text." }]);
    const copy = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText: copy } });
    renderWithClient(<JobAds job={job} canEdit />);
    const links = await screen.findByText("Links for job boards");
    fireEvent.click(links);
    const row = screen.getByText("LinkedIn").closest("tr");
    expect(row?.textContent).toContain(`/careers/demo-company/${draft.id}?via=linkedin`);
    fireEvent.click(within(row as HTMLElement).getByRole("button", { name: "Copy the LinkedIn link" }));
    await waitFor(() => { expect(copy).toHaveBeenCalledWith(`${window.location.origin}/careers/demo-company/${draft.id}?via=linkedin`); });
    vi.unstubAllGlobals();
  });
});

describe("a link to one ad (the bell's)", () => {
  const older: Schemas["JobAd"] = { ...draft, id: "ad_01jbz6w0m0k8q9x2r3s4t5older", title: "Audit Senior" };
  const titleButton = (name: string) => screen.getByRole("button", { name });
  afterEach(() => { window.location.hash = ""; });

  it("opens that ad, the others folded", async () => {
    window.location.hash = `#/jobs/${job.id}?tab=ads&ad=${older.id}`;
    reads([draft, older]);
    renderWithClient(<JobAds job={job} canEdit />);
    await screen.findByRole("article", { name: "Audit Senior" });
    expect(titleButton("Audit Senior").getAttribute("aria-expanded")).toBe("true");
    expect(titleButton("Senior Auditor").getAttribute("aria-expanded")).toBe("false");
  });

  it("opens the newest when the ad it names is gone", async () => {
    window.location.hash = `#/jobs/${job.id}?tab=ads&ad=ad_01jbz6w0m0k8q9x2r3s4t5gone0`;
    reads([draft, older]);
    renderWithClient(<JobAds job={job} canEdit />);
    await screen.findByRole("article", { name: "Senior Auditor" });
    expect(titleButton("Senior Auditor").getAttribute("aria-expanded")).toBe("true");
  });
});
