// Writing a job's ad: a new one from the job's details, its JD or a file dropped, and changing the one there.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../../api/client";
import { failure, ok, RECRUITER, renderWithClient, sentBody, testFieldSettings, testMe } from "../../test-utils";
import { ALL_COUNTRIES } from "../countries";
import { JobAds } from "../JobAds";
import { AD, holdAds, JOB, LIVE } from "./adTestKit";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const press = (name: string) => { fireEvent.click(screen.getByRole("button", { name })); };
const choose = (name: RegExp) => { fireEvent.click(screen.getByRole("menuitem", { name })); };
const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const type = (label: string, value: string) => { fireEvent.change(field(label), { target: { value } }); };

const DETAILS: Schemas["JdDetails"] = {
  title: "Head of Finance", location: "Petaling Jaya", country: "SG", workType: "contract", workArrangement: "remote",
  salaryText: "RM 12,000 - 15,000 per month", closesOn: "2099-12-31", description: "Maju Foods needs a Head of Finance.\n- Lead closing",
};
const jd = (id: string, fileName: string, details: Schemas["JdDetails"] | null, status: Schemas["JdFile"]["status"] = "read"): Schemas["JdFile"] => ({
  id, jobId: JOB.id, fileName, contentType: "application/pdf", sizeBytes: 900, status, error: null, details, pdfStatus: null, createdAt: "2026-11-02T00:00:00Z",
});

describe("a new ad", () => {
  const blank = async () => {
    renderWithClient(<JobAds job={JOB} canEdit />);
    fireEvent.click(await screen.findByRole("button", { name: "New ad" }));
    choose(/Blank ad/);
  };

  it("starts from the job's own details, blind, and goes on the careers page by itself once blinded", async () => {
    const { held } = holdAds();
    const post = vi.spyOn(api, "POST").mockImplementation((() => { held.ads = [AD]; return Promise.resolve(ok(AD)); }) as never);
    await blank();
    type("Salary shown on the ad", "RM 9,000 - 12,000");
    expect(field("Put it on your careers pageBy itself, without the client's name").checked).toBe(true);
    press("Save ad");
    expect(await screen.findByRole("article", { name: AD.title })).toBeTruthy();
    expect(sentBody(post)).toEqual({
      title: "Finance Manager", location: "Shah Alam", workType: "full_time", workArrangement: "hybrid",
      salaryText: "RM 9,000 - 12,000", closesOn: null, description: "Run the close.",
      country: "MY", clientDescription: null, publishBlind: true, publishWhenBlind: true, // the job's country; new ads go out blind
    });
  });

  it("stays a draft if asked", async () => {
    holdAds();
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(AD));
    await blank();
    fireEvent.click(screen.getByLabelText(/^Keep it as a draft/));
    press("Save ad");
    await waitFor(() => { expect(sentBody(post)).toMatchObject({ publishBlind: true, publishWhenBlind: false }); });
  });

  it("offers every country, the usual ones (or the person's starred ones) first, as the job form does", async () => {
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(
      path === "/v1/me" ? ok(testMe(RECRUITER)) : path === "/v1/settings/fields" ? ok(testFieldSettings())
        : path === "/v1/me/preferences" ? ok({ favourites: { country: ["QA"] } }) : ok({ items: [] }),
    )) as never);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(AD));
    await blank();
    const country = screen.getByLabelText<HTMLSelectElement>("Country");
    await waitFor(() => { expect(within(country).getByRole("group", { name: "★ Your favourites" }).textContent).toBe("Qatar (QA)"); });
    expect(within(country).getAllByRole("option")).toHaveLength(ALL_COUNTRIES.length + 1); // and "—"
    type("Country", "SA");
    press("Save ad");
    await waitFor(() => { expect(sentBody(post)).toMatchObject({ country: "SA" }); });
  });

  it("is written from a job description dropped on the panel; a PDF is read first", async () => {
    const { get } = holdAds();
    const answers = get.getMockImplementation() as unknown as (path: string) => Promise<unknown>;
    get.mockImplementation(((path: string) => path === "/v1/jd-files/{jdFileId}" ? Promise.resolve(ok(jd("jdf_1", "JD.pdf", DETAILS))) : answers(path)) as never);
    const send = vi.fn().mockResolvedValue(new Response(JSON.stringify(jd("jdf_1", "JD.pdf", null, "reading")), { status: 201 }));
    vi.stubGlobal("fetch", send);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(AD));
    renderWithClient(<JobAds job={JOB} canEdit />);
    // Dropped anywhere on the panel: no box to aim at.
    fireEvent.drop(await screen.findByRole("region", { name: "Job ads" }), { dataTransfer: { files: [new File(["%PDF"], "JD.pdf")], types: ["Files"] } });
    await screen.findByRole("form", { name: "New ad" });
    expect(send.mock.calls[0]?.[0]).toBe(`/v1/jobs/${JOB.id}/jd-files`);
    await waitFor(() => { expect(field("Ad title").value).toBe("Head of Finance"); }, { timeout: 4000 });
    expect(get).toHaveBeenCalledWith("/v1/jd-files/{jdFileId}", { params: { path: { jdFileId: "jdf_1" } } });
    expect(screen.getByText(/Filled in from JD.pdf/)).toBeTruthy();
    press("Save ad");
    await waitFor(() => { expect(sentBody(post)).toEqual({ ...DETAILS, clientDescription: null, publishBlind: true, publishWhenBlind: true }); });
  });

  it("is written from the JD kept with the job, without asking for it again", async () => {
    holdAds({ jds: [jd("jdf_new", "Finance JD.pdf", DETAILS), jd("jdf_old", "Old JD.docx", { ...DETAILS, title: "Accountant", description: "An older brief." })] });
    const send = vi.fn();
    vi.stubGlobal("fetch", send);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(AD));
    renderWithClient(<JobAds job={JOB} canEdit />);
    fireEvent.click(await screen.findByRole("button", { name: "New ad" }));
    expect((await screen.findByRole("menuitem", { name: /From the job's JD/ })).textContent, "the newest JD kept, named").toContain("Finance JD.pdf");
    choose(/From the job's JD/);
    await waitFor(() => { expect(field("Ad title").value).toBe("Head of Finance"); });
    expect(screen.getByText(/Filled in from Finance JD.pdf, kept with the job/)).toBeTruthy();
    expect(send, "nothing uploaded again").not.toHaveBeenCalled();
    type("Fill in from the job's JD", "jdf_old");
    expect(field("Ad title").value).toBe("Accountant");
    press("Save ad");
    await waitFor(() => { expect(sentBody(post)).toMatchObject({ title: "Accountant", description: "An older brief.", salaryText: DETAILS.salaryText }); });
  });

  it("starts blank from the job's details even when the job has a JD", async () => {
    holdAds({ jds: [jd("jdf_new", "Finance JD.pdf", DETAILS)] });
    renderWithClient(<JobAds job={JOB} canEdit />);
    fireEvent.click(await screen.findByRole("button", { name: "New ad" }));
    await screen.findByRole("menuitem", { name: /From the job's JD/ }); // the JD is in, so it would have been used
    choose(/Blank ad/);
    await screen.findByRole("form", { name: "New ad" });
    expect(field("Ad title").value).toBe("Finance Manager");
    expect(screen.queryByText(/Filled in from/)).toBeNull();
  });

  it("is not started from a file that is not a JD, which is named", async () => {
    holdAds({ ads: [AD] });
    const send = vi.fn();
    vi.stubGlobal("fetch", send);
    renderWithClient(<JobAds job={JOB} canEdit />);
    await screen.findByRole("article");
    fireEvent.drop(screen.getByRole("region", { name: "Job ads" }), { dataTransfer: { files: [new File(["x"], "Budget.xlsx")], types: ["Files"] } });
    expect((await screen.findByRole("alert")).textContent).toMatch(/Not a JD .*: Budget\.xlsx/);
    expect(screen.queryByRole("form")).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  it("shows how its text will read before it is saved", async () => {
    holdAds();
    await blank();
    type("Ad text", "You bring:\n- SAP FICO");
    press("Preview");
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["SAP FICO"]);
    press("Write");
    expect(field("Ad text").value).toBe("You bring:\n- SAP FICO");
  });
});

describe("the original ad's form", () => {
  const edit = async () => {
    renderWithClient(<JobAds job={JOB} canEdit />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    choose(/^Edit the original ad/);
  };

  it("saves what was changed, leaves which version is shown alone, and shows the original", async () => {
    holdAds({ ads: [LIVE] });
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok({ ...LIVE, version: 4 }));
    await edit();
    expect(screen.queryByText("Once the AI has written the blind ad"), "asked for a new ad only").toBeNull();
    type("Closes on", "2099-01-31");
    press("Save");
    expect(await screen.findByRole("region", { name: "Original ad" })).toBeTruthy();
    expect(sentBody(patch)).toEqual({
      version: 3, title: LIVE.title, location: LIVE.location, country: "MY", clientDescription: null, workType: "full_time", workArrangement: null,
      salaryText: "RM 9,000", closesOn: "2099-01-31", description: LIVE.description,
    });
  });

  it("does not lose what was typed when the AI finishes the blind ad meanwhile", async () => {
    const { held } = holdAds({ ads: [AD] });
    const patch = vi.spyOn(api, "PATCH")
      .mockResolvedValueOnce(failure("CONFLICT_STALE_VERSION", "Someone else changed this job ad.", undefined, 409)).mockResolvedValue(ok({ ...LIVE, version: 6 }));
    await edit();
    type("Salary shown on the ad", "RM 10,000");
    held.ads = [{ ...LIVE, version: 5, blindTitle: "Head of Finance", blindEdited: true }]; // written, and up by itself
    press("Save");
    expect(await screen.findByRole("article")).toBeTruthy();
    expect(sentBody(patch, 1)).toMatchObject({ version: 5, salaryText: "RM 10,000" });
  });
});
