import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { failure, ok, renderWithClient, sentBody } from "../test-utils";
import { JobAdderImport, runSummary } from "./JobAdderImport";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const run = (over: Partial<Schemas["JobadderTransferRun"]> = {}): Schemas["JobadderTransferRun"] => ({
  id: "jxr_01macb0000000000000000000a", action: "import", status: "done", progress: "", error: null,
  summary: { people: { added: 3, updated: 1, unchanged: 79_000 }, companies: { held: 2 } },
  createdAt: "2026-12-21T02:00:00Z", startedAt: "2026-12-21T02:00:05Z", finishedAt: "2026-12-21T03:10:00Z", ...over,
});

const transfer = (over: Partial<Schemas["JobadderTransfer"]> = {}): Schemas["JobadderTransfer"] => ({
  enabled: true, address: "https://hyplug.agency.test", parts: 12, partsBytes: 3_221_225_472, manifests: 1,
  newestExport: "2026-12-20T09:00:00Z", freeBytes: 53_687_091_200, holding: true,
  codes: [{ id: "jxc_01macb0000000000000000000a", prefix: "hpjx_3f9a", createdAt: "2026-12-20T08:00:00Z", createdByName: "Aisyah Rahman",
    expiresAt: "2027-01-19T08:00:00Z", lastUsedAt: "2026-12-21T01:00:00Z" }],
  runs: [run()], ...over,
});

type Buckets = Schemas["JobadderWaitingList"]["buckets"];
const NONE: Buckets = { keep: 0, check: 0, moved: 0, dead: 0, unsorted: 0 };
type Counts = Schemas["JobadderWaitingCounts"];
const NO = { companies: 0, contacts: 0, jobs: 0, placements: 0 };

type Staying = Schemas["JobadderWaitingStaying"];
const NO_STAYING: Staying = { contacts: 0, jobs: 0, placements: 0, buckets: NONE };

/** Answers the page as it is, how many contacts wait in each bucket, how many others wait, how many are left out, and how many of those waiting stay with them. */
const serve = (t: Schemas["JobadderTransfer"], buckets = NONE, others: Partial<Counts> = {}, leftOut: Partial<Counts> = {}, staying: Partial<Staying> = {}) => {
  const contacts = Object.values(buckets).reduce((a, b) => a + b, 0);
  return vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/jobadder/transfer" ? t
    : path.endsWith("/staying") ? { ...NO_STAYING, ...staying } : { counts: { ...NO, contacts, ...others }, leftOut: { ...NO, ...leftOut }, buckets, items: [], matched: 0, next: null }))) as never);
};
/** The Make it live section, once it is known what waits. */
const makeItLive = async () => screen.findByRole("region", { name: "Make it live" });

describe("Settings › JobAdder import", () => {
  it("makes a code to paste into MigratorX, shown once", async () => {
    serve(transfer({ codes: [], runs: [], parts: 0, manifests: 0, partsBytes: 0, newestExport: null }));
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ code: "hpjx_" + "a".repeat(48), item: transfer().codes[0] }));
    renderWithClient(<JobAdderImport />);
    const send = await screen.findByRole("region", { name: "Send from MigratorX" });
    expect(within(send).getByText("https://hyplug.agency.test")).toBeTruthy();
    expect(screen.getByText("Nothing sent yet.")).toBeTruthy();
    fireEvent.click(within(send).getByRole("button", { name: "Make a code" }));
    expect(await within(send).findByText("hpjx_" + "a".repeat(48))).toBeTruthy();
    expect(post).toHaveBeenCalledWith("/v1/jobadder/transfer/codes");
    expect(within(send).getByText(/not shown again/)).toBeTruthy();
  });

  it("shows what was sent and what the last import did", async () => {
    serve(transfer());
    renderWithClient(<JobAdderImport />);
    const holds = await screen.findByRole("region", { name: "What HyPlug holds" });
    expect(within(holds).getByText("12 parts, 3.00 GB")).toBeTruthy();
    const runs = screen.getByRole("region", { name: "Runs" });
    expect(within(runs).getByText("People: 3 added, 1 updated, 79000 unchanged · Companies: 2 waiting")).toBeTruthy();
    expect(within(screen.getByRole("table")).getByText("Aisyah Rahman")).toBeTruthy();
  });

  it("sorts the contacts and makes live the buckets ticked", async () => {
    serve(transfer(), { ...NONE, keep: 4 });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(run({ status: "queued", action: "release" })));
    renderWithClient(<JobAdderImport />);
    const live = await screen.findByRole("region", { name: "Make it live" });
    expect(within(live).getByRole("link", { name: "JobAdder archive" }).getAttribute("href")).toBe("#/jobadder"); // people come in from there
    fireEvent.click(within(live).getByRole("button", { name: "Sort contacts" }));
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(1); });
    expect(sentBody(post, 0)).toEqual({ action: "score_contacts" });
    fireEvent.click(within(live).getByRole("checkbox", { name: /Moved on/ }));
    fireEvent.click(within(live).getByRole("button", { name: "Make everything live" }));
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(2); });
    expect(sentBody(post, 1)).toEqual({ action: "release", buckets: ["keep", "check", "moved"] });
  });

  it("makes live the contacts an earlier Make live left in the archive", async () => {
    serve(transfer({ holding: false }), { ...NONE, moved: 2, dead: 3 });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(run({ status: "queued", action: "release" })));
    renderWithClient(<JobAdderImport />);
    const live = await screen.findByRole("region", { name: "Make it live" });
    expect(await within(live).findByText(/^5 contacts from JobAdder are still waiting after an earlier Make live/)).toBeTruthy();
    expect(within(live).queryByText(/Nothing is waiting/)).toBeNull();
    const make = within(live).getByRole<HTMLButtonElement>("button", { name: "Make everything live" });
    expect(make.disabled).toBe(true); // no contact is in the buckets ticked at first
    fireEvent.click(within(live).getByRole("checkbox", { name: /Moved on 2/ }));
    expect(make.disabled).toBe(false);
    fireEvent.click(make);
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(1); });
    expect(sentBody(post, 0)).toEqual({ action: "release", buckets: ["keep", "check", "moved"] });
  });

  it("offers Make live again for anything that waits, not only contacts", async () => {
    serve(transfer({ holding: false }), NONE, { companies: 3, jobs: 1 });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(run({ status: "queued", action: "release" })));
    renderWithClient(<JobAdderImport />);
    const live = await makeItLive();
    expect(await within(live).findByText("3 companies and 1 job from JobAdder are still waiting after an earlier Make live.")).toBeTruthy();
    expect(within(live).queryByRole("checkbox")).toBeNull(); // no contact waits: no bucket to tick, nothing to sort
    expect(within(live).queryByRole("button", { name: "Sort contacts" })).toBeNull();
    fireEvent.click(within(live).getByRole("button", { name: "Make everything live" }));
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(1); });
    expect(sentBody(post, 0)).toMatchObject({ action: "release" });
  });

  it("never asks for every contact, as no bucket at all would, once those waiting are left out", async () => {
    serve(transfer(), { ...NONE, keep: 2 }, { companies: 1 });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(run({ status: "queued", action: "release" })));
    const { client } = renderWithClient(<JobAdderImport />);
    const live = await makeItLive();
    fireEvent.click(await within(live).findByRole("checkbox", { name: /Keep 2/ }));
    fireEvent.click(within(live).getByRole("checkbox", { name: /Check 0/ }));
    const make = () => within(live).getByRole<HTMLButtonElement>("button", { name: "Make everything live" });
    expect(make().disabled).toBe(true); // contacts wait, and none is ticked
    serve(transfer(), NONE, { companies: 1 }, { contacts: 2 });
    await client.invalidateQueries();
    await waitFor(() => { expect(within(live).queryByRole("checkbox")).toBeNull(); });
    fireEvent.click(make());
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(1); });
    expect(sentBody(post, 0)).toEqual({ action: "release", buckets: ["keep", "check"] });
  });

  it("makes live what waits besides the contacts, whatever bucket is ticked", async () => {
    serve(transfer({ holding: false }), { ...NONE, dead: 3 }, { companies: 1 });
    renderWithClient(<JobAdderImport />);
    const live = await makeItLive();
    expect(await within(live).findByText(/^1 company and 3 contacts from JobAdder are still waiting/)).toBeTruthy();
    expect(within(live).getByRole<HTMLButtonElement>("button", { name: "Make everything live" }).disabled).toBe(false); // the company
  });

  it("says how many are left out, while others wait and once nothing does", async () => {
    serve(transfer(), { ...NONE, keep: 2 }, {}, { companies: 1, contacts: 14 });
    renderWithClient(<JobAdderImport />);
    expect(await within(await makeItLive()).findByText("1 company and 14 contacts are left out and stay in the archive.")).toBeTruthy();
    cleanup();
    serve(transfer({ holding: false }), NONE, {}, { contacts: 1 });
    renderWithClient(<JobAdderImport />);
    expect(await within(await makeItLive()).findByText("1 contact is left out and stays in the archive.")).toBeTruthy();
    expect(screen.getByRole("region", { name: "Waiting list" })).toBeTruthy(); // to put it back from
  });

  it("says how many of those waiting stay with a company or job left out, in all and of each bucket", async () => {
    serve(transfer(), { ...NONE, keep: 20, dead: 3 }, { companies: 2, jobs: 5, placements: 1 }, { companies: 1 }, { contacts: 14, jobs: 2, placements: 1, buckets: { ...NONE, keep: 11, dead: 3 } });
    const asked = vi.spyOn(window, "confirm").mockReturnValue(false);
    renderWithClient(<JobAdderImport />);
    const live = await makeItLive();
    expect(await within(live).findByText(/^1 company is left out and stays in the archive\. 14 contacts, 2 jobs and 1 placement of those waiting stay there too, as their company or job is left out\.$/)).toBeTruthy();
    expect(within(live).getByRole("checkbox", { name: /^Keep 20 11 stay with a company left out/ })).toBeTruthy();
    expect(within(live).getByRole("checkbox", { name: /^Dead 3 all stay with a company left out/ })).toBeTruthy();
    expect(within(live).getByRole("checkbox", { name: /^Check 0 something/ })).toBeTruthy();
    fireEvent.click(within(live).getByRole("button", { name: "Make everything live" }));
    expect(asked).toHaveBeenCalledWith("Make what JobAdder brought live in HyPlug? From then on, what is new in each upload from MigratorX goes live by itself, without waiting first.");
  });

  it("does not offer Make live when all that waits stays with what is left out", async () => {
    const stays: Partial<Staying> = { contacts: 14, jobs: 2, placements: 1, buckets: { ...NONE, keep: 14 } };
    for (const holding of [true, false]) {
      serve(transfer({ holding }), { ...NONE, keep: 14 }, { jobs: 2, placements: 1 }, { companies: 1 }, stays);
      renderWithClient(<JobAdderImport />);
      const live = await makeItLive();
      expect(await within(live).findByText(/^All that waits belongs to a company or job that is left out, so Make live would bring in nothing\./)).toBeTruthy();
      expect(within(live).queryByRole("button", { name: "Make everything live" })).toBeNull();
      cleanup();
    }
    // Nor when all of it was left out: it would only end the wait for a Make live.
    serve(transfer(), NONE, {}, { companies: 1, contacts: 2 });
    renderWithClient(<JobAdderImport />);
    const live = await makeItLive();
    expect(await within(live).findByText(/^Everything is left out, so Make live would bring in nothing\./)).toBeTruthy();
    expect(within(live).queryByRole("button", { name: "Make everything live" })).toBeNull();
  });

  it("needs a bucket ticked with a contact that would go live, once the rest is live", async () => {
    serve(transfer({ holding: false }), { ...NONE, keep: 4, moved: 1 }, { jobs: 1 }, { companies: 1 }, { contacts: 4, jobs: 1, buckets: { ...NONE, keep: 4 } });
    const asked = vi.spyOn(window, "confirm").mockReturnValue(false);
    renderWithClient(<JobAdderImport />);
    const live = await makeItLive();
    await within(live).findByText(/^1 company is left out/);
    const make = within(live).getByRole<HTMLButtonElement>("button", { name: "Make everything live" });
    await waitFor(() => { expect(within(live).getByText("all stay with a company left out")).toBeTruthy(); });
    expect(make.disabled).toBe(true);
    fireEvent.click(within(live).getByRole("checkbox", { name: /^Moved on 1/ }));
    expect(make.disabled).toBe(false);
    fireEvent.click(make);
    expect(asked).toHaveBeenCalledWith("Make what JobAdder brought live in HyPlug?"); // later uploads go live by themselves already
  });

  it("does not say that nothing waits when that cannot be read", async () => {
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(path === "/v1/jobadder/transfer" ? ok(transfer({ holding: false }))
      : failure("INTERNAL", "Something went wrong.", {}, 500))) as never);
    renderWithClient(<JobAdderImport />);
    const live = await makeItLive();
    expect(await within(live).findByText("What is waiting could not be read.", {}, { timeout: 5000 })).toBeTruthy();
    expect(within(live).queryByText(/Nothing is waiting/)).toBeNull();
  });

  it("asks to sort the contacts again when some are not sorted", async () => {
    serve(transfer(), { ...NONE, keep: 20, unsorted: 3 });
    renderWithClient(<JobAdderImport />);
    const live = await makeItLive();
    expect(await within(live).findByText("3 contacts are not sorted yet. Press Sort contacts first.")).toBeTruthy();
    expect(within(live).getByRole<HTMLButtonElement>("button", { name: "Make everything live" }).disabled).toBe(true);
    expect(within(live).getByRole<HTMLButtonElement>("button", { name: "Sort contacts" }).disabled).toBe(false);
  });

  it("does not ask to press Sort contacts while a run is going (it may be sorting them)", async () => {
    serve(transfer({ runs: [run({ status: "running", finishedAt: null })] }), { ...NONE, keep: 20, unsorted: 3 });
    renderWithClient(<JobAdderImport />);
    const live = await makeItLive();
    await waitFor(() => { expect(within(live).getByRole<HTMLButtonElement>("button", { name: "Make everything live" }).disabled).toBe(true); });
    expect(await within(live).findByText("20")).toBeTruthy(); // the counts are read
    expect(within(live).queryByText(/Press Sort contacts first/)).toBeNull();
  });

  it("says nothing is waiting once all of it is live", async () => {
    serve(transfer({ holding: false }));
    renderWithClient(<JobAdderImport />);
    expect(await screen.findByText(/Nothing is waiting: what was imported is live/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Make everything live" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Waiting list" })).toBeNull();
  });

  it("says what a Make live left in the archive, and why", () => {
    expect(runSummary(run({ action: "release", summary: { companies: { added: 3, inBin: 1 }, contacts: { added: 2, triaged: 4, noCompany: 5, inBin: 1 },
      jobs: { added: 1, noCompany: 2, leftOutWith: 2 }, placements: { added: 1, noJob: 3, noStartDate: 6, leftOutWith: 1 } } }))).toBe(
      "Companies: 3 made, 1 left in the archive (in HyPlug’s Bin) · " +
      "Contacts: 2 made, 4 left in the archive, 5 left in the archive with no company, 1 left in the archive (in HyPlug’s Bin) · " +
      "Jobs: 1 made, 2 left in the archive with no company, 2 left in the archive (their company is left out) · " +
      "Placements: 1 made, 3 left in the archive with no job, 6 left in the archive with no start date, 1 left in the archive (their company or job is left out)");
  });

  it("says how many job applications went on their jobs", () => {
    expect(runSummary(run({ summary: { applications: { added: 5, updated: 2, unchanged: 9, noJob: 3, put: 4, moved: 1, failed: 1, inBin: 2 } } }))).toBe(
      "Job applications: 5 added to the archive, 2 updated there, 4 on their job in HyPlug, 1 moved on, as in JobAdder, 2 moved on in JobAdder but in HyPlug’s Bin (the import after they are restored brings it), 1 person not put on their jobs (the next import tries again)");
  });

  it("tells what an import read that was left out itself from what stays with it", () => {
    expect(runSummary(run({ summary: { companies: { leftOut: 1, held: 2 }, contacts: { leftOut: 3, leftOutWith: 14 }, jobs: { leftOut: 1 }, placements: { leftOut: 1, leftOutWith: 1 } } }))).toBe(
      "Companies: 2 waiting, 1 left out · Contacts: 3 left out, 14 left in the archive (their company is left out) · Jobs: 1 left out · " +
      "Placements: 1 left out, 1 left in the archive (their company or job is left out)");
  });

  it("says whose files were put with them (1.304.0)", () => {
    expect(runSummary(run({ action: "release", summary: { recordFilesGiven: { contacts: 1, jobs: 4, placements: 2, filesNotPlaced: 1 } } }))).toBe(
      "Files of contacts, jobs and placements: 1 put with its contact, 4 put with jobs, 2 put with placements, 1 not taken (empty, too large or with a virus)");
  });

  it("says what companies were filled in with, and how many records a Make live was of (1.271.0)", async () => {
    const some = run({ action: "release", chosen: 14, summary: { companies: { added: 3 }, companyDetails: { filled: 3, categories: 2, files: 5, filesNotPlaced: 1 } } });
    expect(runSummary(some)).toBe("Companies: 3 made · Companies’ details: 3 filled in, 2 given a category, 5 files added, 1 files not taken (empty, too large or with a virus)");
    serve(transfer({ runs: [some, run({ action: "release", summary: {} })] }));
    renderWithClient(<JobAdderImport />);
    const runs = await screen.findByRole("region", { name: "Runs" });
    await waitFor(() => { expect([...runs.querySelectorAll(".jobadder-import-run-what")].map((r) => r.textContent)).toEqual(["Make live (14 chosen) · Done", "Make live · Done"]); });
  });

  it("says what went to people already in HyPlug", () => {
    expect(runSummary(run({ summary: { notes: { added: 9 }, files: { added: 4 }, later: { people: 3, notes: 5, cvs: 2, cvsLeft: 1, inBin: 1, failed: 1 }, companies: { held: 2 } } }))).toBe(
      "Notes: 9 added · Files: 4 added · People already in HyPlug: 5 notes added, 2 CVs added, " +
      "1 CV only on their JobAdder page (no room, or a kind HyPlug does not take), 1 in HyPlug’s Bin (they get theirs once restored), " +
      "1 not given theirs (the next import tries again) · Companies: 2 waiting");
    expect(runSummary(run({ summary: { later: { people: 1, notes: 1, cvs: 1 } } }))).toBe("People already in HyPlug: 1 note added, 1 CV added");
    expect(runSummary(run({ summary: { later: { people: 3, filled: 3, notes: 1 } } }))).toBe("People already in HyPlug: 3 profiles filled in, 1 note added");
    expect(runSummary(run({ summary: { later: { people: 1, filled: 1 } } }))).toBe("People already in HyPlug: 1 profile filled in");
    expect(runSummary(run({ summary: { later: { people: 0, notes: 0, cvs: 0, cvsLeft: 0, inBin: 0, failed: 0 } } }))).toBe("Nothing new.");
  });

  it("waits while a run goes, saying where it is", async () => {
    serve(transfer({ runs: [run({ status: "running", progress: "Importing people… 40,000 of 79,747", finishedAt: null })] }));
    renderWithClient(<JobAdderImport />);
    expect(await screen.findByText("Importing people… 40,000 of 79,747")).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Import again" }).disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Sort contacts" }).disabled).toBe(true);
  });

  it("says when the server keeps no folder for exports", async () => {
    serve(transfer({ enabled: false }));
    renderWithClient(<JobAdderImport />);
    expect(await screen.findByText(/HP_JOBADDER_TRANSFER_DIR/)).toBeTruthy();
  });

  it("writes a sorting's buckets", () => {
    expect(runSummary(run({ action: "score_contacts", summary: { scored: 10, buckets: { keep: 6, check: 2, moved: 1, dead: 1 } } })))
      .toBe("10 contacts sorted: 6 keep, 2 check, 1 moved on, 1 dead");
    expect(runSummary(run({ summary: {} }))).toBe("Nothing new.");
  });
});
