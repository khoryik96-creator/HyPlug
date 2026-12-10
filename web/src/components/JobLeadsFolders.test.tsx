import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { ok, renderWithClient } from "../test-utils";
import type { Folder } from "./folders/useFolders";
import { JobLeads } from "./JobLeads";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

const ME = "usr_01jbz6w0m0k8q9x2r3s4t5v6w7";
const lead: Schemas["JobLead"] = {
  id: "lead_01jbz6w0m0k8q9x2r3s4t5v6l1", version: 3, sourceId: null, sourceKind: null, origin: "linkedin", portal: "linkedin", companyName: "Maju Foods Bhd",
  companyId: null, companyLinkedinUrl: null, title: "HR Business Partner", location: "Petaling Jaya, Selangor", url: "https://www.linkedin.com/jobs/view/4012345678/",
  postedAt: "2026-12-01T00:00:00Z", firstSeenAt: "2026-12-02T00:00:00Z", lastSeenAt: "2026-12-02T00:00:00Z", closedAt: null, status: "new", followUpOn: null,
  notes: null, favorite: false, foundFor: [],
};
const sinar = { ...lead, id: "lead_01jbz6w0m0k8q9x2r3s4t5v6l2", companyName: "Sinar Kapital", title: "Payroll Lead", location: "Shah Alam" };
const pitch: Folder = {
  id: "fld_01jbz6w0m0k8q9x2r3s4t5v6f1", kind: "lead", name: "Pitch on Monday", ownerId: ME, mine: true, sharedWith: [], itemCount: 1,
  version: 1, createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z",
};

/** The reads: the person's lead folders, and the leads (one folder's when asked for one); what Job leads asked for, kept. */
function serve() {
  const listed: Record<string, unknown>[] = [];
  vi.spyOn(api, "GET").mockImplementation(((path: string, init?: { params?: { query?: Record<string, unknown> } }) => {
    if (path === "/v1/folders") return Promise.resolve(ok({ items: [pitch] }));
    if (path === "/v1/users") return Promise.resolve(ok({ items: [] }));
    if (path === "/v1/folders/memberships") return Promise.resolve(ok({ items: [] }));
    const query = init?.params?.query ?? {};
    if (path === "/v1/job-leads") listed.push(query);
    return Promise.resolve(ok({ nextCursor: null, items: query.folder ? [sinar] : [lead, sinar] }));
  }) as never);
  return listed;
}

describe("job lead folders (1.167.0)", () => {
  it("opens a folder of leads, and puts the leads chosen in one", async () => {
    const listed = serve();
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ ...pitch, itemCount: 2 }));
    renderWithClient(<JobLeads permissions={["leads:read", "folders:use"]} titleId="t" meId={ME} />);
    const panel = await screen.findByRole("navigation", { name: "Folders" });
    expect(within(panel).getByRole("button", { name: "All leads" }).getAttribute("aria-current")).toBe("true");

    const row = (await screen.findByRole("button", { name: "HR Business Partner" })).closest("tr");
    if (!row) throw new Error("row");
    fireEvent.click(within(row).getByText("Petaling Jaya, Selangor"));
    expect(await screen.findByText("1 chosen")).toBeTruthy();
    expect(row.querySelector("td.lead-c-job")?.getAttribute("draggable"), "or dragged onto a folder").toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Add to folder ▾" }));
    fireEvent.click(await screen.findByRole("checkbox", { name: /Pitch on Monday/ }));
    await waitFor(() => { expect(post).toHaveBeenCalledWith("/v1/folders/{folderId}/items", expect.objectContaining({ body: { itemIds: [lead.id] } })); });

    fireEvent.click(within(panel).getByRole("button", { name: /Pitch on Monday/ }));
    await waitFor(() => { expect(listed.at(-1)).toMatchObject({ folder: pitch.id, open: true }); });
    expect(await screen.findByRole("heading", { name: "Pitch on Monday" })).toBeTruthy();
    await waitFor(() => { expect(screen.queryByRole("button", { name: "HR Business Partner" })).toBeNull(); });
    expect(screen.getByRole("button", { name: "Payroll Lead" })).toBeTruthy();
  });

  it("shows no folders to someone who may not use them, and rows are not chosen", async () => {
    serve();
    renderWithClient(<JobLeads permissions={["leads:read"]} titleId="t" />);
    const row = (await screen.findByRole("button", { name: "HR Business Partner" })).closest("tr");
    if (!row) throw new Error("row");
    expect(screen.queryByRole("navigation", { name: "Folders" })).toBeNull();
    fireEvent.click(within(row).getByText("Petaling Jaya, Selangor"));
    expect(screen.queryByText("1 chosen")).toBeNull();
  });
});
