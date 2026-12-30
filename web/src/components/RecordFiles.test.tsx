import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { api, type Permission, type Schemas } from "../api/client";
import { ok, renderWithClient } from "../test-utils";
import { dialogsWork } from "./jobadder/waitingFixtures";
import { PlacementFiles, RecordFiles } from "./RecordFiles";

beforeAll(dialogsWork);
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const file = (id: string, fileName: string, over: Partial<Schemas["Attachment"]> = {}): Schemas["Attachment"] => ({
  id, fileName, contentType: "application/pdf", sizeBytes: 245_000, importedFrom: null, sourceType: null, createdAt: "2026-12-09T03:00:00Z", createdByName: "Aina", ...over,
});
const listed = [
  file("att_1", "Org chart.pdf"),
  file("att_2", "Rates 2024.xlsx", { contentType: "application/octet-stream", importedFrom: "jobadder", sourceType: "Terms", createdAt: "2024-03-02T03:00:00Z", createdByName: null }),
];
const CONTACT: Permission[] = ["contacts:read", "attachments:read"];
const PAY: Permission[] = ["attachments:read", "placements:read", "placements.fees:read", "candidates.compensation:read"];

describe("the files kept with a contact, a job or a placement (1.304.0)", () => {
  it("lists what was added here and what came from JobAdder, and keeps more dropped in", async () => {
    const get = vi.spyOn(api, "GET").mockResolvedValue(ok({ items: listed }));
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 201 }));
    renderWithClient(<RecordFiles of="contact" id="cont_1" title="Files" permissions={[...CONTACT, "contacts:update", "attachments:create"]} />);
    const rows = await screen.findAllByRole("listitem");
    expect(rows.map((r) => r.querySelector(".doc-icon")?.textContent), "one HyPlug does not read, by its name").toEqual(["PDF", "XLSX"]);
    expect(rows[0]?.textContent).toMatch(/added .*2026.* by Aina/);
    expect(within(rows[0] as HTMLElement).queryByText("From JobAdder")).toBeNull();
    expect(rows[1]?.querySelector(".doc-meta")?.textContent).toMatch(/^TermsFrom JobAdder239 KB · added .*2024/);
    expect(screen.getByText("(2)")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "View Rates 2024.xlsx" }), "the browser cannot show a spreadsheet").toBeNull();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Delete Org chart.pdf" }).disabled, "a permission of its own").toBe(true);

    const reads = get.mock.calls.length;
    fireEvent.change(screen.getByLabelText("Drop a file here"), { target: { files: [new File(["%PDF-1.4"], "Brief.pdf", { type: "application/pdf" })] } });
    await waitFor(() => { expect(fetch).toHaveBeenCalledTimes(1); });
    const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
    const body = init.body as FormData;
    expect([url, body.get("subjectType"), body.get("subjectId"), (body.get("file") as File).name]).toEqual(["/v1/attachments", "contact", "cont_1", "Brief.pdf"]);
    await waitFor(() => { expect(get.mock.calls.length, "the list is read again").toBeGreaterThan(reads); });
  });

  it("tries every file dropped, and names those not added", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok({ items: [] }));
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation((_, init) => Promise.resolve(((init?.body as FormData).get("file") as File).name === "Scan.pdf"
      ? new Response(JSON.stringify({ error: { code: "PAYLOAD_TOO_LARGE", message: "The file is too large.", requestId: "r1" } }), { status: 413 })
      : new Response("{}", { status: 201 })));
    renderWithClient(<RecordFiles of="contact" id="cont_1" permissions={[...CONTACT, "contacts:update", "attachments:create"]} />);
    const drop = (...names: string[]) => { fireEvent.change(screen.getByLabelText("Drop a file here"), { target: { files: names.map((n) => new File(["%PDF-1.4"], n)) } }); };
    drop("Card.pdf", "Scan.pdf", "Brief.pdf");
    expect((await screen.findByRole("alert")).textContent).toBe("Not added: Scan.pdf (The file is too large). The others were added.");
    expect(fetch).toHaveBeenCalledTimes(3);
    drop("Scan.pdf");
    await waitFor(() => { expect(screen.getByRole("alert").textContent).toBe("The file is too large.Reference: r1"); });
  });

  it("are added by those who may change the record, and deleted by those given attachments:delete", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok({ items: listed }));
    const del = vi.spyOn(api, "DELETE").mockResolvedValue({ data: undefined, error: undefined, response: new Response(null, { status: 204 }) });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderWithClient(<RecordFiles of="job" id="jo_1" permissions={["jobs:read", "attachments:read", "attachments:create", "attachments:delete"]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete Org chart.pdf" }));
    await waitFor(() => { expect(del.mock.calls[0]?.[1]).toEqual({ params: { path: { attachmentId: "att_1" } } }); });
    expect(screen.queryByLabelText("Drop a file here"), "adding needs jobs:update").toBeNull();
    expect(screen.queryByText(/Unexpected response/)).toBeNull();
  });

  it("of a placement are neither read nor shown without its salary and fee", () => {
    const get = vi.spyOn(api, "GET").mockResolvedValue(ok({ items: listed }));
    renderWithClient(<RecordFiles of="placement" id="plc_1" title="Files" permissions={PAY.filter((p) => p !== "candidates.compensation:read")} />);
    expect([document.body.textContent, get.mock.calls.length]).toEqual(["", 0]);
  });

  it("of a placement open from the Placements list, and close again", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok({ items: [file("att_3", "Offer letter.pdf")] }));
    const p = { id: "plc_1", candidateName: "Siti Aisyah", jobTitle: "Accountant" } as Schemas["Placement"];
    renderWithClient(<PlacementFiles p={p} files={1} permissions={PAY} />);
    fireEvent.click(screen.getByRole("button", { name: "1 file of Siti Aisyah’s placement" }));
    const dialog = within(screen.getByRole("dialog", { name: "Files: Siti Aisyah · Accountant" }));
    expect(await dialog.findByText("Offer letter.pdf")).toBeTruthy();
    fireEvent.click(dialog.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("of a placement stay open when the file picker, or a file looked at, is left", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok({ items: [file("att_3", "Offer letter.pdf")] }));
    vi.spyOn(globalThis, "fetch").mockImplementation(() => Promise.resolve(new Response("%PDF-1.4", { status: 200 })));
    const p = { id: "plc_1", candidateName: "Siti Aisyah", jobTitle: "Accountant" } as Schemas["Placement"];
    renderWithClient(<PlacementFiles p={p} files={1} permissions={[...PAY, "placements:manage", "attachments:create"]} />);
    fireEvent.click(screen.getByRole("button", { name: "1 file of Siti Aisyah’s placement" }));
    const files = screen.getByRole("dialog", { name: "Files: Siti Aisyah · Accountant" });
    const cancel = (on: Element, bubbles: boolean) => { fireEvent(on, new Event("cancel", { bubbles, cancelable: true })); };
    cancel(await within(files).findByLabelText("Drop a file here"), true); // Cancel in the system's file picker
    expect(files.isConnected).toBe(true);
    fireEvent.click(await within(files).findByRole("button", { name: "View Offer letter.pdf" }));
    cancel(screen.getByRole("dialog", { name: "Offer letter.pdf" }), false); // Escape
    expect(screen.queryByRole("dialog", { name: "Offer letter.pdf" }), "the file closes").toBeNull();
    expect(files.isConnected, "its list does not").toBe(true);
    cancel(files, false);
    expect(files.isConnected, "Escape in the list closes it").toBe(false);
  });
});
