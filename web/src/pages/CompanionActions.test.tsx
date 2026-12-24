import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { ok, renderWithClient, sentBody } from "../test-utils";
import { CompanionActions } from "./CompanionActions";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const outline = [{ tag: "main", id: "workspace", depth: 0 }, { tag: "div", classes: ["jobs-details"], depth: 1 }];
const actions = (off: Schemas["CompanionAction"][] = []): Schemas["CompanionActions"] => ({
  actions: (["connect", "add_to_hyplug", "whatsapp_import", "linkedin_messages", "save_job_ad"] as const).map((action) =>
    ({ action, off: off.includes(action), offAt: off.includes(action) ? "2026-12-12T09:30:00Z" : null })),
  reads: [
    { read: "job_ad", companionVersion: "1.21.0", worked: 1, failed: 9, rescued: 6, doubted: 2, recentWorked: 1, recentFailed: 9, lastFailedAt: new Date().toISOString(), outline },
    { read: "profile", companionVersion: "1.21.0", worked: 40, failed: 0, rescued: 0, doubted: 0, recentWorked: 10, recentFailed: 0, lastFailedAt: null, outline: null },
  ],
  pageLocationsVersion: 1,
  fixes: [],
});

const selfHeal: Schemas["CompanionSelfHeal"] = { mode: "trial", version: 0, aiReady: true, trialCapable: true };
/** The overview, and the self-heal choice beside it. */
const answer = (data: Schemas["CompanionActions"]) =>
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/companion/self-heal" ? selfHeal : data))) as never);

describe("Settings › LinkedIn companion, for owners and admins", () => {
  it("turns an action off for everyone in the agency, and on again", async () => {
    answer(actions());
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok(actions(["add_to_hyplug"])));
    renderWithClient(<CompanionActions />);
    const add = await screen.findByRole("switch", { name: /Add to HyPlug/ });
    expect((add as HTMLInputElement).checked).toBe(true);
    expect(screen.getAllByRole("switch")).toHaveLength(5);
    fireEvent.click(add);
    await waitFor(() => { expect(put).toHaveBeenCalledWith("/v1/companion/actions/{action}", { params: { path: { action: "add_to_hyplug" } }, body: { off: true } }); });
    expect(sentBody(put)).toEqual({ off: true });
    await waitFor(() => { expect(screen.getByRole<HTMLInputElement>("switch", { name: /Add to HyPlug/ }).checked).toBe(false); });
    expect(screen.getByText(/Off since/)).toBeTruthy();
    expect(screen.getByText(/Turned off by your HyPlug admin for now/)).toBeTruthy();
  });

  it("shows how the reads went, a failing one marked, and copies its page outline", async () => {
    answer(actions());
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderWithClient(<CompanionActions />);
    const table = await screen.findByRole("table");
    const rows = within(table).getAllByRole("row");
    expect(within(rows[1] as HTMLElement).getByText("Job ad")).toBeTruthy();
    expect(within(rows[1] as HTMLElement).getByText(/failing/)).toBeTruthy();
    // Read, worked, coped (by the companion's own second way), unsure, failed.
    expect(within(table).getAllByRole("columnheader").slice(0, 5).map((h) => h.textContent)).toEqual(["Read", "Worked", "Coped", "Unsure", "Failed"]);
    expect(within(rows[1] as HTMLElement).getAllByRole("cell").slice(1, 4).map((c) => c.textContent)).toEqual(["1", "6", "2"]);
    expect(within(rows[2] as HTMLElement).getAllByRole("cell").slice(1, 4).map((c) => c.textContent)).toEqual(["40", "—", "—"]);
    expect(within(rows[2] as HTMLElement).getByText("Profile")).toBeTruthy();
    expect(within(rows[2] as HTMLElement).queryByText(/failing/)).toBeNull();
    fireEvent.click(within(rows[1] as HTMLElement).getByRole("button", { name: "Copy page outline" }));
    await waitFor(() => { expect(writeText).toHaveBeenCalledWith(JSON.stringify(outline, null, 1)); });
    expect(await screen.findByRole("button", { name: "Copied" })).toBeTruthy();
    expect(screen.getByText(/page locations it serves \(version 1\)/)).toBeTruthy();
  });

  it("says so when no reads were reported yet", async () => {
    answer({ ...actions(), reads: [] });
    renderWithClient(<CompanionActions />);
    expect(await screen.findByText("No reads reported yet.")).toBeTruthy();
  });
});
