import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Permission, type Schemas } from "../api/client";
import { ok, renderWithClient } from "../test-utils";
import { clearFill, clearTerms, offeredAt, offerFill, termsOfferedAt } from "./bola/bolaFill";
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
    expect(screen.getByLabelText("Drop the signed terms here").closest(".drop-zone")?.className, "one slim line once a file is there").toContain("compact");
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

  it("keeps any other file without reading it, and badges one of another type by its name (1.271.0)", async () => {
    const sheet = { ...doc("cdoc_3", "other", "Rate card 2026.xlsx"), contentType: "application/octet-stream" };
    vi.spyOn(api, "GET").mockResolvedValue(ok({ items: [...listed, sheet, doc("cdoc_4", "other", "Company profile.pdf")] }));
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 201 }));
    renderWithClient(<CompanyDocuments companyId="comp_1" section="other" permissions={["companies:read", "companies:update"]} />);
    const files = within(await screen.findByRole("group", { name: "Other files" }));
    expect((await files.findAllByRole("listitem")).map((li) => li.querySelector(".doc-icon")?.textContent)).toEqual(["XLSX", "PDF"]);
    expect(screen.queryByText("Signed TOB 2026.pdf")).toBeNull();
    fireEvent.change(screen.getByLabelText("Drop any other file here"), { target: { files: [new File(["%PDF-1.4"], "Org chart.pdf", { type: "application/pdf" })] } });
    await waitFor(() => { expect(fetch).toHaveBeenCalledTimes(1); });
    expect(((fetch.mock.calls[0] as [string, RequestInit])[1].body as FormData).get("section")).toBe("other");
    await waitFor(() => { expect(screen.getByLabelText<HTMLInputElement>("Drop any other file here").disabled).toBe(false); });
    expect(fetch, "Bola reads only terms and benefits").toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/Bola/)).toBeNull();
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
    expect(checks.textContent).toContain("compare them with the form before you save");

    // The form was saved, or put aside: only what is left to look at stays, and says so (1.299.0).
    act(() => { clearFill("comp_1"); });
    expect(screen.queryByText(/Nothing is saved until you press Save/)).toBeNull();
    expect(screen.getByText("Found 3 of 12 items for Northwind Trading")).toBeTruthy();
    expect(screen.getByRole("region", { name: "Check these" }).textContent).toContain("compare them with what is saved");
    expect(screen.getByText("Business travel reimbursed")).toBeTruthy();
  });

  it("a document kept there is read again on a press, without being added twice (1.298.0)", async () => {
    clearFill("comp_1");
    const reading = {
      id: "brd_2", companyId: "comp_1", status: "done", source: "file", fileName: "Benefits brochure.pdf", error: null, items: 12, found: 1,
      grades: [], benefits: [{ key: "annual_leave", value: "18 days", remarks: null }], preOffer: [], notPlaced: [], checkThese: [], createdAt: "2026-12-29T01:00:00Z",
    };
    const sheet = { ...doc("cdoc_3", "benefits", "Benefits.xlsx"), contentType: "application/octet-stream" };
    vi.spyOn(api, "GET").mockImplementation((path: string) => Promise.resolve(ok(path.includes("readings") ? reading : { items: [...listed, sheet] })));
    let kept = new Response("%PDF-1.4 the brochure", { status: 200 });
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation((url) => Promise.resolve(
      (url as string).endsWith("/readings") ? new Response(JSON.stringify({ ...reading, status: "reading" }), { status: 201 }) : kept));
    const show = (permissions: Permission[]) => renderWithClient(<CompanyDocuments companyId="comp_1" companyName="Northwind Trading" section="benefits" permissions={permissions} />);
    show(["companies:read", "companies:update"]);
    fireEvent.click(await screen.findByRole("button", { name: "Read Benefits brochure.pdf with Bola" }));
    expect(await screen.findByText(/Found 1 of 12 items for Northwind Trading/)).toBeTruthy();
    expect(fetch.mock.calls.map(([u]) => u as string)).toEqual(["/v1/companies/comp_1/documents/cdoc_2/file", "/v1/companies/comp_1/benefits/readings"]);
    const sent = ((fetch.mock.calls[1]?.[1] as RequestInit).body as FormData).get("file") as File;
    expect([sent.name, sent.type, await sent.text()]).toEqual(["Benefits brochure.pdf", "application/pdf", "%PDF-1.4 the brochure"]);
    expect(offeredAt("comp_1")).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Read Benefits.xlsx with Bola" }), "a file Bola does not read").toBeNull();

    // Nothing left to look at: the note goes once the form is filled in with a later reading, saved or put aside (1.299.0).
    act(() => { offerFill({ ...reading, id: "brd_3", status: "done", source: "text" }); });
    expect(screen.queryByText(/Found 1 of 12 items/)).toBeNull();

    // One that cannot be opened says so, and the next press tries again.
    kept = new Response(JSON.stringify({ error: { code: "NOT_FOUND", message: "This document is no longer there." } }), { status: 404 });
    fireEvent.click(screen.getByRole("button", { name: "Read Benefits brochure.pdf with Bola" }));
    expect((await screen.findByText(/Bola could not read the benefits in Benefits brochure.pdf/)).textContent).toContain("no longer there");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Read Benefits brochure.pdf with Bola" }).disabled).toBe(false);
    cleanup();
    show(["companies:read"]);
    await screen.findByRole("button", { name: "Benefits brochure.pdf" });
    expect(screen.queryByRole("button", { name: /with Bola/ }), "filling in the form needs companies:update").toBeNull();
    clearFill("comp_1");
  });

  it.each(["done", "failed"])("a kept document cannot be read again until Bola has ended reading it (%s)", async (end) => {
    clearFill("comp_1");
    let status = "reading";
    const reading = () => ({
      id: "brd_4", companyId: "comp_1", status, source: "file", fileName: "Benefits brochure.pdf", error: status === "failed" ? "the file has no text in it" : null,
      items: 12, found: 0, grades: [], benefits: [], preOffer: [], notPlaced: [], checkThese: [], createdAt: "2026-12-29T01:00:00Z",
    });
    const get = vi.spyOn(api, "GET").mockImplementation((path: string) => Promise.resolve(ok(path.includes("readings") ? reading() : { items: listed })));
    const asked = () => (get.mock.calls as unknown[][]).filter((c) => (c[0] as string).includes("readings")).length;
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation((url) => Promise.resolve(
      (url as string).endsWith("/readings") ? new Response(JSON.stringify(reading()), { status: 201 }) : new Response("%PDF-1.4", { status: 200 })));
    renderWithClient(<CompanyDocuments companyId="comp_1" companyName="Northwind Trading" section="benefits" permissions={["companies:read", "companies:update"]} />);
    const star = () => screen.getByRole<HTMLButtonElement>("button", { name: "Read Benefits brochure.pdf with Bola" });
    fireEvent.click(await screen.findByRole("button", { name: "Read Benefits brochure.pdf with Bola" }));
    expect(star().disabled).toBe(true);
    await waitFor(() => { expect(asked(), "it is being read").toBe(1); });
    expect(star().disabled, "a second press would lose the first reading, and pay for another").toBe(true);
    status = end;
    await waitFor(() => { expect(star().disabled).toBe(false); }, { timeout: 4000 });
    expect(screen.getByText(end === "done" ? "Found nothing to fill for Northwind Trading" : /Bola could not read the benefits in Benefits brochure.pdf/)).toBeTruthy();
    expect(fetch.mock.calls.filter(([u]) => (u as string).endsWith("/readings"))).toHaveLength(1);
  });

  const termsRead = {
    id: "trd_1", companyId: "comp_1", status: "done", source: "file", fileName: "Signed TOB 2027.pdf", error: null,
    tiers: [{ salaryFrom: null, salaryBelow: null, feePercent: "18", guaranteeDays: 90, paymentTermsDays: 30, remarks: null }],
    salaryCurrency: null, signedOn: null, notes: null, checkThese: ["No signing date found"], createdAt: "2026-12-22T01:00:00Z",
  };
  const dropTerms = async (read: object) => {
    clearTerms("comp_1");
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path.includes("readings") ? read : { items: listed }))) as never);
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation((url) => Promise.resolve(
      new Response(JSON.stringify((url as string).includes("/readings") ? { ...read, status: "reading" } : {}), { status: 201 })));
    renderWithClient(<CompanyDocuments companyId="comp_1" companyName="Northwind Trading" section="terms" permissions={["companies:read", "companies:update"]} />);
    fireEvent.change(await screen.findByLabelText("Drop the signed terms here"), { target: { files: [new File(["%PDF-1.4"], "Signed TOB 2027.pdf", { type: "application/pdf" })] } });
    return fetch;
  };

  it("signed terms dropped there are also read into the Terms form for review, and kept (1.270.0)", async () => {
    const fetch = await dropTerms(termsRead);
    expect(await screen.findByText("Found 1 rate for Northwind Trading")).toBeTruthy();
    expect(fetch.mock.calls.map(([u]) => u as string)).toEqual(["/v1/companies/comp_1/documents", "/v1/companies/comp_1/terms/readings"]);
    expect(((fetch.mock.calls[1]?.[1] as RequestInit).body as FormData).get("file")).toBeInstanceOf(File);
    expect(termsOfferedAt("comp_1"), "handed to the Terms form, which opens filled in: nothing saved yet").toBeGreaterThan(0);
    expect(screen.getByText(/Nothing is saved until you press Save terms/)).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Check these" })).getByText("No signing date found")).toBeTruthy();
    act(() => { clearTerms("comp_1"); }); // saved, or put aside
    expect(screen.queryByText(/Nothing is saved until you press Save terms/)).toBeNull();
    expect(screen.getByRole("region", { name: "Check these" }).textContent).toContain("compare them with what is saved");
    cleanup();
    vi.restoreAllMocks();
    await dropTerms({ ...termsRead, id: "trd_2", checkThese: [] });
    expect(await screen.findByText("Found 1 rate for Northwind Trading")).toBeTruthy();
    act(() => { clearTerms("comp_1"); });
    expect(screen.queryByText("Found 1 rate for Northwind Trading"), "nothing left to look at").toBeNull();
  });

  it("terms with nothing in them, or that could not be read, are kept and open no form (1.270.0)", async () => {
    await dropTerms({ ...termsRead, id: "trd_3", tiers: [], checkThese: [] });
    expect(await screen.findByText("Found no terms of business for Northwind Trading")).toBeTruthy();
    expect(termsOfferedAt("comp_1")).toBe(0);
    cleanup();
    vi.restoreAllMocks();
    await dropTerms({ ...termsRead, id: "trd_4", status: "failed", error: "the file has no text in it", tiers: [] });
    expect((await screen.findByText(/Bola could not read the terms in Signed TOB 2027.pdf/)).textContent).toContain("The file is kept.");
    expect(termsOfferedAt("comp_1")).toBe(0);
  });
});

