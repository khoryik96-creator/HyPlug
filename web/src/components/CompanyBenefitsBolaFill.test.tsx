// "Review and save" (1.249.0): what Bola read of a client's benefits opens the Benefits form filled in, each change marked.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { companyBenefitsKey } from "../api/keys";
import { ok, renderWithClient, sentBody, testFieldSettings } from "../test-utils";
import { clearFill, offerFill } from "./bola/bolaFill";
import { CompanyBenefits } from "./CompanyBenefits";

afterEach(() => { cleanup(); vi.restoreAllMocks(); clearFill("comp_1"); });

const saved = {
  grades: [], version: 3, updatedAt: "2026-11-09T03:00:00Z",
  benefits: [{ key: "annual_leave", label: "Annual leave", value: "14 days", remarks: null }, { key: "fixed_bonus", label: "Fixed bonus", value: "13th month", remarks: null }],
  preOffer: [{ key: "reference_check", label: "Reference check", applies: null, remarks: null }],
};
const reading = {
  id: "brd_1", companyId: "comp_1", status: "done" as const, source: "text" as const, fileName: null, error: null, items: 5, found: 3,
  createdAt: "2026-12-21T00:00:00Z", grades: [], notPlaced: [], checkThese: [],
  benefits: [{ key: "annual_leave", value: "18 days" }, { key: "dental_optical", value: "Covered", remarks: "Up to RM 500 a year" }],
  preOffer: [{ key: "reference_check", applies: true }],
};

describe("Bola's reading in the Benefits form", () => {
  it("opens the form filled in, marks each change with what it said before, and saves only on Save", async () => {
    vi.spyOn(api, "GET").mockImplementation((path: string) => Promise.resolve(path === "/v1/settings/fields" ? ok(testFieldSettings()) : ok(saved)));
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok(saved));
    renderWithClient(<CompanyBenefits companyId="comp_1" companyName="Northwind Trading Sdn Bhd" permissions={["companies:read", "companies:update"]} />);
    await screen.findByText("14 days");
    act(() => { offerFill(reading); });

    const form = await screen.findByRole("form", { name: "Benefits form" });
    expect(within(form).getByRole("status").textContent).toBe("Bola filled in 4 fields from what you gave it, marked below. Check them, then Save.");
    expect(within(form).getByLabelText<HTMLInputElement>("Annual leave: value").value).toBe("18 days");
    const leave = within(form).getByTestId("bola-filled Annual leave: value");
    expect(leave.textContent).toContain("Was: 14 days");
    expect(within(form).getByTestId("bola-filled Dental & optical: value").textContent).toContain("New");
    expect(within(form).getByTestId("bola-filled Dental & optical: remarks").textContent).toContain("New");
    expect(within(form).getByTestId("bola-filled Reference check: applies").textContent).toContain("New");
    expect(within(form).queryByTestId("bola-filled Fixed bonus: value"), "not found: kept as it was, unmarked").toBeNull();
    expect(within(form).getByLabelText<HTMLInputElement>("Fixed bonus: value").value).toBe("13th month");
    expect(put).not.toHaveBeenCalled();

    fireEvent.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(put).toHaveBeenCalled(); });
    expect(sentBody(put)).toMatchObject({
      version: 3,
      benefits: [
        { key: "annual_leave", value: "18 days" },
        { key: "dental_optical", value: "Covered", remarks: "Up to RM 500 a year" },
        { key: "fixed_bonus", value: "13th month" },
      ],
      preOffer: [{ key: "reference_check", applies: true }, { key: "health_screening", applies: null }],
    });
  });

  it("starts from a colleague's save made since the page was read, and saves on top of it only with its version", async () => {
    let now = saved;
    vi.spyOn(api, "GET").mockImplementation((path: string) => Promise.resolve(path === "/v1/settings/fields" ? ok(testFieldSettings()) : ok(now)));
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok(saved));
    const { client } = renderWithClient(<CompanyBenefits companyId="comp_1" companyName="Northwind Trading Sdn Bhd" permissions={["companies:read", "companies:update"]} />);
    await screen.findByText("14 days");
    // A colleague saves meanwhile: fixed bonus changed, version 4.
    now = { ...saved, version: 4, benefits: [saved.benefits[0], { ...saved.benefits[1], value: "14th month" }] } as typeof saved;
    await new Promise((r) => setTimeout(r, 5));
    act(() => { offerFill(reading); });

    const form = await screen.findByRole("form", { name: "Benefits form" });
    expect(within(form).getByLabelText<HTMLInputElement>("Fixed bonus: value").value, "the colleague's value, not the old copy").toBe("14th month");
    // Another save while the form is open: Save still names the version the form was filled from (and so meets a conflict).
    now = { ...now, version: 5 };
    await act(async () => {
      await client.refetchQueries({ queryKey: companyBenefitsKey("comp_1") });
      await new Promise((r) => setTimeout(r, 20)); // the page shown with it
    });
    fireEvent.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(put).toHaveBeenCalled(); });
    expect(sentBody(put)).toMatchObject({ version: 4 });
  });

  it("keeps a remark the text says nothing for, says so, and takes it away on a press (1.298.0)", async () => {
    const before = { ...saved, benefits: [{ key: "annual_leave", label: "Annual leave", value: "14 days", remarks: "An old clause nobody needs" }] };
    vi.spyOn(api, "GET").mockImplementation((path: string) => Promise.resolve(path === "/v1/settings/fields" ? ok(testFieldSettings()) : ok(before)));
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok(before));
    renderWithClient(<CompanyBenefits companyId="comp_1" companyName="Northwind" permissions={["companies:read", "companies:update"]} />);
    await screen.findByText("14 days");
    act(() => { offerFill({ ...reading, benefits: [{ key: "annual_leave", value: "18 days" }], preOffer: [] }); });
    const form = await screen.findByRole("form", { name: "Benefits form" });
    expect(within(form).getByRole("status").textContent, "only what Bola filled in is counted").toContain("Bola filled in 1 field from what you gave it");
    const left = within(form).getByTestId("bola-kept Annual leave: remarks");
    expect(left.textContent).toContain("Not in what it read");
    fireEvent.click(within(left).getByRole("button", { name: "Clear Annual leave: remarks" }));
    expect(within(form).getByLabelText<HTMLTextAreaElement>("Annual leave: remarks").value).toBe("");
    expect(within(form).getByTestId("bola-filled Annual leave: remarks").textContent).toContain("Was: An old clause nobody needs");
    fireEvent.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(put).toHaveBeenCalled(); });
    expect((sentBody(put) as { benefits: unknown[] }).benefits[0]).toMatchObject({ key: "annual_leave", value: "18 days", remarks: null });
  });

  it("shows only the beginning of a long text it takes the place of, and all of it on a press (1.298.0)", async () => {
    const before = `Medical: ${"covers the employee and the family at any panel clinic; ".repeat(12)}the end`;
    const long = { ...saved, benefits: [{ key: "medical", label: "Medical", value: before, remarks: null }] };
    vi.spyOn(api, "GET").mockImplementation((path: string) => Promise.resolve(path === "/v1/settings/fields" ? ok(testFieldSettings()) : ok(long)));
    renderWithClient(<CompanyBenefits companyId="comp_1" companyName="Northwind" permissions={["companies:read", "companies:update"]} />);
    await screen.findByText(/the end/);
    act(() => { offerFill({ ...reading, benefits: [{ key: "medical", value: "Panel clinics: with family" }] }); });
    const was = (await screen.findByTestId(/bola-filled Medical/)).querySelector("s");
    expect(was?.textContent).toBe(`${before.slice(0, 160).trimEnd()}…`);
    fireEvent.click(screen.getByRole("button", { name: /Show all of what was there: Medical/ }));
    expect(was?.textContent).toBe(before);
    expect(screen.getByRole("button", { name: /Show less of what was there: Medical/ }).getAttribute("aria-expanded")).toBe("true");
  });

  const waits = () => screen.findByText(/^Bola has read the benefits you gave it. You have changes in this form that are not saved/);

  it("never replaces what the recruiter is typing: asked first, or opened after they save", async () => {
    let now = saved;
    vi.spyOn(api, "GET").mockImplementation((path: string) => Promise.resolve(path === "/v1/settings/fields" ? ok(testFieldSettings()) : ok(now)));
    const put = vi.spyOn(api, "PUT").mockImplementation((() => {
      now = { ...saved, version: 4, benefits: [{ ...saved.benefits[0], value: "16 days" }, saved.benefits[1]] } as typeof saved;
      return Promise.resolve(ok(now));
    }) as never);
    renderWithClient(<CompanyBenefits companyId="comp_1" companyName="Northwind" permissions={["companies:read", "companies:update"]} />);
    const leave = () => screen.getByLabelText<HTMLTextAreaElement>("Annual leave: value");
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    fireEvent.change(leave(), { target: { value: "16 days" } });
    act(() => { offerFill(reading); });
    expect(await waits()).toBeTruthy();
    expect(leave().value).toBe("16 days");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(sentBody(put)).toMatchObject({ version: 3, benefits: [{ key: "annual_leave", value: "16 days" }, {}, {}] }); });
    await waitFor(() => { expect(leave().value, "their own saved, then Bola's opens").toBe("18 days"); });
    expect(screen.getByTestId("bola-filled Annual leave: value").textContent).toContain("Was: 16 days");
    // A later one, while they change what Bola filled in: taken on a press.
    fireEvent.change(leave(), { target: { value: "20 days" } });
    act(() => { offerFill({ ...reading, id: "brd_2", benefits: [{ key: "annual_leave", value: "22 days" }] }); });
    fireEvent.click(await screen.findByRole("button", { name: "Fill in what Bola read instead" }));
    expect(leave().value).toBe("22 days");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("form", { name: "Benefits form" })).toBeNull();
  });

  it.each([
    ["an answer to a step before an offer", () => { fireEvent.click(within(screen.getByRole("radiogroup", { name: "Reference check: applies" })).getByRole("radio", { name: "No" })); }],
    ["a step's remarks", () => { fireEvent.change(screen.getByLabelText("Reference check: remarks"), { target: { value: "Two referees" } }); }],
    ["another benefit given by grade", () => { fireEvent.click(screen.getAllByRole("button", { name: "Differs by grade" }).at(-1) as HTMLElement); }],
    ["a grade taken away", () => { fireEvent.click(screen.getByRole("button", { name: "Remove Manager" })); }],
    ["a grade being typed", () => { fireEvent.change(screen.getByLabelText("New grade"), { target: { value: "Direct" } }); }],
  ])("keeps %s, too", async (_, change) => {
    vi.spyOn(api, "GET").mockImplementation((path: string) => Promise.resolve(path === "/v1/settings/fields" ? ok(testFieldSettings()) : ok({ ...saved, grades: ["Executive", "Manager"] })));
    renderWithClient(<CompanyBenefits companyId="comp_1" companyName="Northwind" permissions={["companies:read", "companies:update"]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    change();
    act(() => { offerFill(reading); });
    expect(await waits()).toBeTruthy();
    expect(screen.getByLabelText<HTMLTextAreaElement>("Annual leave: value").value, "nothing filled in unasked").toBe("14 days");
  });

  it("is not opened for someone who may not edit companies", async () => {
    vi.spyOn(api, "GET").mockImplementation((path: string) => Promise.resolve(path === "/v1/settings/fields" ? ok(testFieldSettings()) : ok(saved)));
    renderWithClient(<CompanyBenefits companyId="comp_1" companyName="Northwind" permissions={["companies:read"]} />);
    await screen.findByText("14 days");
    act(() => { offerFill(reading); });
    expect(screen.queryByRole("form", { name: "Benefits form" })).toBeNull();
  });
});
