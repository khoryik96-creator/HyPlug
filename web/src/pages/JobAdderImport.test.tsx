import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { ok, renderWithClient, sentBody } from "../test-utils";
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

/** Answers the page as it is, and how many contacts wait in each bucket. */
const serve = (t: Schemas["JobadderTransfer"], buckets = NONE) => {
  const contacts = Object.values(buckets).reduce((a, b) => a + b, 0);
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/jobadder/transfer" ? t
    : { counts: { companies: 0, contacts, jobs: 0, placements: 0 }, buckets, items: [], matched: 0, next: null }))) as never);
};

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
    serve(transfer());
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(run({ status: "queued", action: "release" })));
    renderWithClient(<JobAdderImport />);
    const live = await screen.findByRole("region", { name: "Make it live" });
    fireEvent.click(within(live).getByRole("button", { name: "Sort contacts" }));
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(1); });
    expect(sentBody(post, 0)).toEqual({ action: "score_contacts" });
    fireEvent.click(within(live).getByRole("checkbox", { name: /Moved on/ }));
    fireEvent.click(within(live).getByRole("button", { name: "Make live" }));
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(2); });
    expect(sentBody(post, 1)).toEqual({ action: "release", buckets: ["keep", "check", "moved"] });
  });

  it("makes live the contacts an earlier Make live left in the archive", async () => {
    serve(transfer({ holding: false }), { ...NONE, moved: 2, dead: 3 });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(run({ status: "queued", action: "release" })));
    renderWithClient(<JobAdderImport />);
    const live = await screen.findByRole("region", { name: "Make it live" });
    expect(await within(live).findByText(/5 contacts from JobAdder stayed in the archive at an earlier Make live/)).toBeTruthy();
    expect(within(live).queryByText(/Nothing is waiting/)).toBeNull();
    const make = within(live).getByRole<HTMLButtonElement>("button", { name: "Make live" });
    expect(make.disabled).toBe(true); // no contact is in the buckets ticked at first
    fireEvent.click(within(live).getByRole("checkbox", { name: /Moved on 2/ }));
    expect(make.disabled).toBe(false);
    fireEvent.click(make);
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(1); });
    expect(sentBody(post, 0)).toEqual({ action: "release", buckets: ["keep", "check", "moved"] });
  });

  it("says nothing is waiting once all of it is live", async () => {
    serve(transfer({ holding: false }));
    renderWithClient(<JobAdderImport />);
    expect(await screen.findByText(/Nothing is waiting: what was imported is live/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Make live" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Waiting list" })).toBeNull();
  });

  it("says what a Make live left in the archive, and why", () => {
    expect(runSummary(run({ action: "release", summary: { companies: { added: 3, inBin: 1 }, contacts: { added: 2, triaged: 4, noCompany: 5, inBin: 1 },
      jobs: { added: 1, noCompany: 2 }, placements: { added: 1, noJob: 3, noStartDate: 6 } } }))).toBe(
      "Companies: 3 made, 1 left in the archive (in HyPlug’s Bin) · " +
      "Contacts: 2 made, 4 left in the archive, 5 left in the archive with no company, 1 left in the archive (in HyPlug’s Bin) · " +
      "Jobs: 1 made, 2 left in the archive with no company · " +
      "Placements: 1 made, 3 left in the archive with no job, 6 left in the archive with no start date");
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
