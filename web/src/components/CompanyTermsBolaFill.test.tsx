// What Bola read of a client's own terms (1.270.0), in the Terms of business form.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Permission, type Schemas } from "../api/client";
import { companyTermsKey } from "../api/keys";
import { failure, ok, renderWithClient, sentBody } from "../test-utils";
import { clearTerms, offerTerms } from "./bola/bolaFill";
import { CompanyTerms } from "./CompanyTerms";

const EDITOR: Permission[] = ["companies:read", "companies:update"];
const rate = (salaryFrom: string | null, salaryBelow: string | null, feePercent: string | null, guaranteeDays: number | null, paymentTermsDays: number | null, remarks: string | null = null) =>
  ({ salaryFrom, salaryBelow, feePercent, guaranteeDays, paymentTermsDays, remarks });
const saved: Schemas["CompanyTerms"] = { tiers: [rate(null, null, "18", 90, 30)], salaryCurrency: "MYR", signedOn: "2025-03-01", notes: "Exclusive for sales.", version: 3, updatedAt: "2026-11-09T03:00:00Z" };
const reading = (id = "trd_1", fee = "20"): Schemas["CompanyTermsReading"] => ({
  id, companyId: "comp_1", status: "done", source: "file", fileName: "TOB.pdf", error: null, createdAt: "2026-12-22T01:00:00Z", checkThese: [],
  tiers: [rate(null, "60000", fee, 60, null), rate("60000", null, "25", 60, null, "50% on signing")], salaryCurrency: "MYR", signedOn: "2026-12-01", notes: "Late payment: 1.5% a month.",
});
let now = saved;
function show(permissions = EDITOR) {
  now = saved;
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/companies/{companyId}/terms" ? now : { items: [] }))) as never);
  const put = vi.spyOn(api, "PUT").mockResolvedValue(ok({ ...saved, version: 4 }));
  return { put, ...renderWithClient(<CompanyTerms companyId="comp_1" companyName="Northwind Trading Sdn Bhd" permissions={permissions} />) };
}
const theForm = () => screen.findByRole("form", { name: "Terms of business form" });

afterEach(() => { cleanup(); vi.restoreAllMocks(); clearTerms("comp_1"); });

describe("Bola's reading in the Terms of business form", () => {
  it("opens the form filled in, marks each field it changed, and saves only on Save terms", async () => {
    const { put } = show();
    await screen.findByText("Payment terms");
    act(() => { offerTerms(reading()); });
    const form = await theForm();
    const told = within(form).getByRole("status").textContent;
    expect(told).toContain("Bola filled in 9 fields from what you gave it, shaded below.");
    expect(told).toContain("Before: Any salary: 18%, 3 months guarantee, 30 days to pay");
    expect(within(form).getByLabelText<HTMLInputElement>("Rate 1: below").value).toBe("60000");
    expect(within(form).getByTestId("bola-filled Rate 1: fee %")).toBeTruthy();
    expect(within(form).getByTestId("bola-filled Rate 2: payment method / remarks")).toBeTruthy();
    expect(within(form).getByLabelText<HTMLInputElement>("Rate 1: payment terms (days)").value, "not in the document: kept from the saved rate").toBe("30");
    expect(within(form).queryByTestId("bola-filled Rate 1: payment terms (days)"), "and not marked").toBeNull();
    expect(within(form).getByTestId("bola-filled Signed on").textContent).toContain("Was:");
    expect(within(form).queryByTestId("bola-filled Salary bands in")).toBeNull();
    expect(within(form).getByTestId("bola-filled Notes").textContent, "their own notes stay: not crossed out").toContain("Added under what was there");
    expect(put).not.toHaveBeenCalled();
    fireEvent.click(within(form).getByRole("button", { name: "Save terms" }));
    await waitFor(() => { expect(put).toHaveBeenCalled(); });
    expect(sentBody(put)).toEqual({
      version: 3, salaryCurrency: "MYR", signedOn: "2026-12-01", notes: "Exclusive for sales.\nLate payment: 1.5% a month.",
      tiers: [rate(null, "60000", "20", 60, 30), rate("60000", null, "25", 60, 30, "50% on signing")],
    });
    await waitFor(() => { expect(screen.queryByRole("form", { name: "Terms of business form" }), "closed once saved, and not opened again").toBeNull(); });
  });

  it("keeps only the notes Bola read on a press: a document read again leaves no old wording behind (1.298.0)", async () => {
    const { put } = show();
    await screen.findByText("Payment terms");
    act(() => { offerTerms(reading()); });
    const form = await theForm();
    fireEvent.click(within(form).getByRole("button", { name: "Keep only what Bola read: Notes" }));
    expect(within(form).getByLabelText<HTMLTextAreaElement>(/^Notes/).value).toBe("Late payment: 1.5% a month.");
    const mark = within(form).getByTestId("bola-filled Notes");
    expect(mark.textContent).toContain("Was: Exclusive for sales.");
    expect(within(mark).queryByRole("button", { name: /Keep only/ })).toBeNull();
    fireEvent.click(within(form).getByRole("button", { name: "Save terms" }));
    await waitFor(() => { expect(put).toHaveBeenCalled(); });
    expect(sentBody(put)).toMatchObject({ notes: "Late payment: 1.5% a month." });
  });

  it("never takes the place of a rate the recruiter just added or removed", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    fireEvent.click(within(await theForm()).getByRole("button", { name: "+ Add a salary band" }));
    act(() => { offerTerms(reading()); });
    expect(await screen.findByRole("button", { name: "Fill in what Bola read instead" })).toBeTruthy();
    expect(within(await theForm()).getByLabelText<HTMLInputElement>("Rate 1: fee %").value).toBe("18");
  });

  it("waits a few seconds before asking again when the saved terms cannot be read, then opens", async () => {
    show();
    await screen.findByText("Payment terms");
    const get = vi.spyOn(api, "GET").mockRejectedValue(new Error("The server is starting again."));
    get.mockClear();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      act(() => { offerTerms(reading()); });
      await act(() => vi.advanceTimersByTimeAsync(3000));
      const asked = () => (get.mock.calls as unknown[][]).filter((c) => c[0] === "/v1/companies/{companyId}/terms").length;
      expect(asked(), "not as fast as it fails").toBe(1);
      get.mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/companies/{companyId}/terms" ? saved : { items: [] }))) as never);
      await act(() => vi.advanceTimersByTimeAsync(3000));
      expect(asked()).toBe(2);
      expect(await theForm()).toBeTruthy();
    } finally { vi.useRealTimers(); }
  });

  it("says when all of it is saved already", async () => {
    show();
    await screen.findByText("Payment terms");
    act(() => { offerTerms({ ...reading(), tiers: saved.tiers, signedOn: "2025-03-01", notes: null }); });
    expect(within(await theForm()).getByRole("status").textContent).toBe("Everything Bola read is in these terms already.");
  });

  it("starts from a colleague's save made since the page was read, and saves on top of it only with its version", async () => {
    const { put, client } = show();
    await screen.findByText("Payment terms");
    now = { ...saved, version: 4, notes: "Exclusive for all roles." };
    await new Promise((r) => setTimeout(r, 5));
    act(() => { offerTerms(reading()); });
    const form = await theForm();
    expect(within(form).getByLabelText<HTMLTextAreaElement>(/^Notes/).value).toBe("Exclusive for all roles.\nLate payment: 1.5% a month.");
    now = { ...now, version: 5 };
    await act(async () => {
      await client.refetchQueries({ queryKey: companyTermsKey("comp_1") });
      await new Promise((r) => setTimeout(r, 20));
    });
    fireEvent.click(within(form).getByRole("button", { name: "Save terms" }));
    await waitFor(() => { expect(put).toHaveBeenCalled(); });
    expect(sentBody(put), "a conflict, never a colleague's save written over").toMatchObject({ version: 4 });
  });

  it("a colleague saved first: told on Save, and opened again on theirs with what Bola read", async () => {
    const { put } = show();
    act(() => { offerTerms(reading()); });
    const form = await theForm();
    put.mockResolvedValueOnce(failure("CONFLICT_STALE_VERSION", "Someone else changed these terms. Reload them and try again.", undefined, 409)).mockResolvedValue(ok({ ...saved, version: 5 }));
    now = { ...saved, version: 4, notes: "Exclusive for all roles." };
    fireEvent.click(within(form).getByRole("button", { name: "Save terms" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Reload their version/ }));
    await waitFor(() => { expect(screen.getByLabelText<HTMLTextAreaElement>(/^Notes/).value).toBe("Exclusive for all roles.\nLate payment: 1.5% a month."); });
    fireEvent.click(screen.getByRole("button", { name: "Save terms" }));
    await waitFor(() => { expect(sentBody(put, 1)).toMatchObject({ version: 4, tiers: [{ feePercent: "20" }, {}] }); });
    await waitFor(() => { expect(screen.queryByRole("form", { name: "Terms of business form" })).toBeNull(); });
  });

  it("never replaces what the recruiter is typing: asked first, or opened after they save", async () => {
    const { put } = show();
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    fireEvent.change(await screen.findByLabelText("Rate 1: fee %"), { target: { value: "19" } });
    act(() => { offerTerms(reading()); });
    expect(await screen.findByText(/You have changes in this form that are not saved/)).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>("Rate 1: fee %").value).toBe("19");
    now = { ...saved, version: 4 };
    fireEvent.click(screen.getByRole("button", { name: "Save terms" }));
    await waitFor(() => { expect(sentBody(put)).toMatchObject({ tiers: [{ feePercent: "19" }] }); });
    await waitFor(() => { expect(screen.getByLabelText<HTMLInputElement>("Rate 1: fee %").value, "their own saved, then Bola's opens").toBe("20"); });
    fireEvent.change(screen.getByLabelText("Rate 1: fee %"), { target: { value: "21" } });
    act(() => { offerTerms(reading("trd_2", "22")); });
    fireEvent.click(await screen.findByRole("button", { name: "Fill in what Bola read instead" }));
    expect(screen.getByLabelText<HTMLInputElement>("Rate 1: fee %").value).toBe("22");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("form", { name: "Terms of business form" })).toBeNull();
  });

  it("is not opened for someone who may not edit companies", async () => {
    show(["companies:read"]);
    await screen.findByText("Payment terms");
    act(() => { offerTerms(reading()); });
    expect(screen.queryByRole("form", { name: "Terms of business form" })).toBeNull();
  });
});
