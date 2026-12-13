import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { ok, renderWithClient } from "../test-utils";
import { JobLeads } from "./JobLeads";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const lead = (id: string, title: string, savedBy: string): Schemas["JobLead"] => ({
  id, version: 1, sourceId: null, sourceKind: null, origin: "manual", portal: null, companyName: "Maju Foods Bhd", companyId: null, companyLinkedinUrl: null,
  title, location: null, url: null, postedAt: null, firstSeenAt: "2026-12-02T00:00:00Z", lastSeenAt: "2026-12-02T00:00:00Z", closedAt: null,
  status: "new", followUpOn: null, notes: null, favorite: false, foundFor: [], savedBy,
});
const mine = lead("lead_1", "Finance Manager", "usr_me");
const theirs = lead("lead_2", "Payroll Executive", "usr_other");

const reads = () => vi.spyOn(api, "GET").mockImplementation(((path: string, init: { params?: { path?: { jobLeadId?: string } } }) => Promise.resolve(ok(
  path === "/v1/job-leads/{jobLeadId}" ? { ...(init.params?.path?.jobLeadId === "lead_2" ? theirs : mine), ad: null } : { items: [mine, theirs], nextCursor: null },
))) as never);

const open = async (title: string) => {
  fireEvent.click(await screen.findByRole("button", { name: title }));
  return screen.getByRole("complementary", { name: `Lead: ${title} at Maju Foods Bhd` });
};

describe("deleting job leads (1.181.0)", () => {
  it("lets whoever saved a lead delete it, asked first, and not another's", async () => {
    reads();
    const del = vi.spyOn(api, "DELETE").mockResolvedValue(ok({ deleted: 1, kept: 0 }));
    const alert = vi.spyOn(window, "alert").mockImplementation(() => undefined);
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    renderWithClient(<JobLeads permissions={["leads:read", "leads:manage"]} titleId="t" meId="usr_me" />);
    let panel = await open("Payroll Executive");
    expect(within(panel).queryByRole("button", { name: /Delete lead/ }), "another's lead").toBeNull();
    panel = await open("Finance Manager");
    const button = within(panel).getByRole("button", { name: "Delete lead: Finance Manager at Maju Foods Bhd" });
    fireEvent.click(button);
    expect(del, "not without saying yes").not.toHaveBeenCalled();
    fireEvent.click(button);
    await waitFor(() => { expect(del).toHaveBeenCalledTimes(1); });
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(del.mock.calls[0]?.[0]).toBe("/v1/job-leads/{jobLeadId}");
    await waitFor(() => { expect(screen.queryByRole("complementary")).toBeNull(); });
    expect(alert, "nothing stayed").not.toHaveBeenCalled();
  });

  it("says when a copy of the job you may not delete stays: someone else's or a source's (1.182.1, 1.182.2)", async () => {
    reads();
    vi.spyOn(api, "DELETE").mockResolvedValue(ok({ deleted: 1, kept: 1 }));
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const alert = vi.spyOn(window, "alert").mockImplementation(() => undefined);
    renderWithClient(<JobLeads permissions={["leads:read", "leads:manage"]} titleId="t" meId="usr_me" />);
    const panel = await open("Finance Manager");
    fireEvent.click(within(panel).getByRole("button", { name: "Delete lead: Finance Manager at Maju Foods Bhd" }));
    await waitFor(() => { expect(alert).toHaveBeenCalledWith("Deleted. A copy of this job on another site stays: you did not save it, so only an owner or admin can delete it."); });
  });

  it("lets an owner or admin delete anyone's", async () => {
    reads();
    renderWithClient(<JobLeads permissions={["leads:read", "leads:manage", "leads.any:delete"]} titleId="t" meId="usr_me" />);
    const panel = await open("Payroll Executive");
    expect(within(panel).getByRole("button", { name: "Delete lead: Payroll Executive at Maju Foods Bhd" })).toBeTruthy();
  });
});
