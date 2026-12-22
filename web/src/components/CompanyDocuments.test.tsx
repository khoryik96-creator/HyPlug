import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { ok, renderWithClient } from "../test-utils";
import { offeredAt, clearFill } from "./bola/bolaFill";
import { CompanyDocuments } from "./CompanyDocuments";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const doc = (id: string, section: Schemas["CompanyDocument"]["section"], fileName: string): Schemas["CompanyDocument"] => ({
  id, section, fileName, contentType: "application/pdf", sizeBytes: 245_000, createdAt: "2026-11-09T03:00:00Z", createdByName: "Aina",
});
const listed = [doc("cdoc_1", "terms", "Signed TOB 2026.pdf"), doc("cdoc_2", "benefits", "Benefits brochure.pdf")];

describe("documents kept with a client's terms or benefits", () => {
  it("lists the section's own, and drops files in", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok({ items: listed }));
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 201 }));
    renderWithClient(<CompanyDocuments companyId="comp_1" section="terms" permissions={["companies:read", "companies:update"]} />);
    expect(await screen.findByRole("button", { name: "Signed TOB 2026.pdf" })).toBeTruthy();
    expect(screen.queryByText("Benefits brochure.pdf")).toBeNull();
    expect(screen.getByText(/239 KB · added .* by Aina/)).toBeTruthy();
    const del = screen.getByRole<HTMLButtonElement>("button", { name: "Delete Signed TOB 2026.pdf" });
    expect(del.disabled, "deleting is a permission of its own (admins)").toBe(true);
    expect(del.title).toContain("Only admins delete documents");

    const file = new File(["%PDF-1.4"], "Addendum.pdf", { type: "application/pdf" });
    fireEvent.change(screen.getByLabelText("Drop the signed terms here"), { target: { files: [file] } });
    await waitFor(() => { expect(fetch).toHaveBeenCalled(); });
    const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/v1/companies/comp_1/documents");
    const body = init.body as FormData;
    expect(body.get("section")).toBe("terms");
    expect((body.get("file") as File).name).toBe("Addendum.pdf");
  });

  it("are deleted only by those given companies.documents:delete", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok({ items: listed }));
    // As the API answers a delete: 204, no body (this showed "Unexpected response 204").
    const del = vi.spyOn(api, "DELETE").mockResolvedValue({ data: undefined, error: undefined, response: new Response(null, { status: 204 }) });
    const get = vi.mocked(api.GET);
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderWithClient(<CompanyDocuments companyId="comp_1" section="benefits" permissions={["companies:read", "companies.documents:delete"]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete Benefits brochure.pdf" }));
    await waitFor(() => { expect(del).toHaveBeenCalled(); });
    expect(del.mock.calls[0]?.[1]).toEqual({ params: { path: { companyId: "comp_1", documentId: "cdoc_2" } } });
    await waitFor(() => { expect(get.mock.calls.length).toBeGreaterThan(1); }); // the list is read again
    expect(screen.queryByText(/Unexpected response/)).toBeNull();
    expect(screen.queryByLabelText("Drop a benefits document here"), "adding needs companies:update").toBeNull();
  });
  it("a benefits document dropped there is also read into the Benefits form for review, and kept (1.252.3)", async () => {
    clearFill("comp_1");
    const reading = {
      id: "brd_1", companyId: "comp_1", status: "done", source: "file", fileName: "Benefits 2027.pdf", error: null, items: 12, found: 3,
      grades: [], benefits: [{ key: "annual_leave", value: "14 to 22 days a year, by length of service", remarks: null }],
      preOffer: [], notPlaced: ["Business travel reimbursed"], createdAt: "2026-12-22T01:00:00Z",
      checkThese: ["RM 600 in \u201cDental: RM 400 single / RM 600 married\u201d"],
    };
    const answer = (path: string) => Promise.resolve(ok(path.includes("readings") ? reading : { items: listed }));
    vi.spyOn(api, "GET").mockImplementation(answer);
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation((url) => Promise.resolve(
      (url as string).includes("/benefits/readings") ? new Response(JSON.stringify({ ...reading, status: "reading" }), { status: 202 }) : new Response("{}", { status: 201 })));
    renderWithClient(<CompanyDocuments companyId="comp_1" companyName="Northwind Trading" section="benefits" permissions={["companies:read", "companies:update"]} />);
    const file = new File(["%PDF-1.4"], "Benefits 2027.pdf", { type: "application/pdf" });
    fireEvent.change(await screen.findByLabelText("Drop a benefits document here"), { target: { files: [file] } });
    expect(await screen.findByText(/Found 3 of 12 items for Northwind Trading/)).toBeTruthy();
    const urls = fetch.mock.calls.map(([u]) => u as string);
    expect(urls).toEqual(["/v1/companies/comp_1/documents", "/v1/companies/comp_1/benefits/readings"]);
    expect(((fetch.mock.calls[1]?.[1] as RequestInit).body as FormData).get("file")).toBeInstanceOf(File);
    expect(offeredAt("comp_1"), "handed to the Benefits form, which opens filled in: nothing saved yet").toBeGreaterThan(0);
    expect(screen.getByText(/Nothing is saved until you press Save/)).toBeTruthy();
    expect(screen.getByText("Business travel reimbursed")).toBeTruthy();
    const checks = screen.getByRole("region", { name: "Check these" });
    expect(within(checks).getByText("RM 600 in \u201cDental: RM 400 single / RM 600 married\u201d"), "what Bola's own check found (1.254.1)").toBeTruthy();
    clearFill("comp_1");
  });

  it("terms documents are only kept, never read as benefits", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok({ items: listed }));
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 201 }));
    renderWithClient(<CompanyDocuments companyId="comp_1" section="terms" permissions={["companies:read", "companies:update"]} />);
    const file = new File(["%PDF-1.4"], "Addendum.pdf", { type: "application/pdf" });
    fireEvent.change(await screen.findByLabelText("Drop the signed terms here"), { target: { files: [file] } });
    await waitFor(() => { expect(fetch).toHaveBeenCalledTimes(1); });
    expect(screen.queryByText(/Bola is reading/)).toBeNull();
  });
});

