import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Permission, type Schemas } from "../../api/client";
import { failure, renderWithClient } from "../../test-utils";
import { BolaClientCards, type CardTold } from "./BolaClientCards";
import { benefits, clientele, NO_BENEFITS, NO_TERMS, shows, terms, TWO_RATES } from "./clientFixtures";

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); window.location.hash = ""; });

const READER: Permission[] = ["companies:read"], EDITOR: Permission[] = ["companies:read", "companies:update"];
const show = (actions: Schemas["AssistantAction"][], permissions = READER, told: CardTold = {}) =>
  renderWithClient(<BolaClientCards actions={actions} permissions={permissions} {...told} />);
/** The card of a client, once what is saved is in it. */
async function card(name: string) {
  const el = await screen.findByRole("group", { name });
  await waitFor(() => { expect(el.getAttribute("aria-busy")).toBe("false"); });
  return el;
}
const text = (el: Element) => el.textContent.replace(/\s+/g, " ");

describe("a client's terms of business under Bola's answer (1.299.0)", () => {
  it("are its rate and what is agreed with it, as on the client's page, with links there", async () => {
    clientele({ comp_1: { terms: terms({ notes: "Fees are due within 30 days of the invoice" }) } });
    show([shows("client_terms", "comp_1", "Northwind Trading Sdn Bhd")]);
    const c = await card("Northwind Trading Sdn Bhd: terms of business");
    expect(within(c).getAllByRole("heading")[0]?.textContent).toBe("Terms of business · signed 2 Mar 2026");
    for (const said of ["20%", "3 months", "30 days"]) expect(within(c).getAllByText(said).length).toBeGreaterThan(0);
    expect(text(c)).toContain("Fees are due within 30 days of the invoice");
    expect(within(c).queryByRole("table"), "one rate for any salary").toBeNull();
    expect(within(c).getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Northwind Trading Sdn Bhd", "#/companies/comp_1"], ["Open Terms & benefits", "#/companies/comp_1?tab=terms"],
    ]);
  });

  it("are a row each where the fee goes by salary", async () => {
    clientele({ comp_2: { terms: TWO_RATES } });
    show([shows("client_terms", "comp_2", "Bluewater")]);
    const rows = within(await card("Bluewater: terms of business")).getAllByRole("row").map(text);
    expect(rows.some((r) => r.includes("Below RM 120,000") && r.includes("18%"))).toBe(true);
    expect(rows.some((r) => r.includes("RM 120,000 and above") && r.includes("25%"))).toBe(true);
  });
});

describe("a client's benefits under Bola's answer", () => {
  it("are those asked for alone, each with what every grade gets", async () => {
    clientele({ comp_1: { benefits: benefits() } });
    show([shows("client_benefits", "comp_1", "Northwind", ["annual_leave", "fixed_bonus"])]);
    const c = await card("Northwind: benefits");
    expect(within(c).getByText("Annual leave")).toBeTruthy();
    for (const said of ["16 days", "20 days"]) expect(within(c).getByText(said)).toBeTruthy();
    expect(within(c).getByRole("button", { name: "Manager" }), "one grade can be picked").toBeTruthy();
    for (const not of ["Dental & optical", "Fixed bonus", "Reference check", "Pre-offer process"]) expect(within(c).queryByText(not), not).toBeNull();
    expect(within(c).queryByRole("button", { name: /^Show all/ })).toBeNull();
  });

  it("are all that is saved, with the steps before an offer; the grades only where a benefit goes by grade", async () => {
    clientele({ comp_1: { benefits: benefits() }, comp_2: { benefits: benefits({ benefits: [{ key: "dental_optical", label: "Dental & optical", value: "RM 600 a year", remarks: null }] }) } });
    show([shows("client_benefits", "comp_1", "Northwind"), shows("client_benefits", "comp_2", "Bluewater")]);
    const c = await card("Northwind: benefits");
    for (const said of ["Annual leave", "Dental & optical", "Reference check"]) expect(within(c).getByText(said)).toBeTruthy();
    for (const blank of ["Fixed bonus", "Health screening"]) expect(within(c).queryByText(blank), "nothing saved of it").toBeNull();
    expect(within(await card("Bluewater: benefits")).queryByRole("button", { name: "Manager" })).toBeNull();
  });

  it("fold a long list to its first five, and show all of it on a press", async () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ key: `b${String(i + 1)}`, label: `Benefit ${String(i + 1)}`, value: "Yes", remarks: null }));
    clientele({ comp_1: { benefits: benefits({ benefits: many }) } });
    show([shows("client_benefits", "comp_1", "Northwind")]);
    const c = await card("Northwind: benefits"), listed = () => within(c).queryAllByText(/^(?:Benefit \d|Reference check)$/).map((x) => x.textContent);
    expect(listed()).toEqual(["Benefit 1", "Benefit 2", "Benefit 3", "Benefit 4", "Benefit 5"]);
    fireEvent.click(within(c).getByRole("button", { name: "Show all 10" }));
    expect(listed()).toHaveLength(10);
    fireEvent.click(within(c).getByRole("button", { name: "Show fewer" }));
    expect(listed()).toHaveLength(5);
  });
});

describe("a client's card", () => {
  it("holds both where both were asked for, and says what is not saved yet, with a link to add it for who may", async () => {
    clientele({ comp_1: { terms: NO_TERMS, benefits: benefits() }, comp_2: { terms: NO_TERMS, benefits: NO_BENEFITS } });
    show([shows("client_terms", "comp_1", "Northwind"), shows("client_benefits", "comp_1", "Northwind")], EDITOR);
    const c = await card("Northwind: terms of business and benefits");
    expect(within(c).getAllByRole("heading").map((h) => h.textContent).slice(0, 2)).toEqual(["Terms of business", "Benefits"]);
    expect(within(c).getAllByText("None saved yet.")).toHaveLength(1);
    expect(within(c).getByRole("link", { name: "Add them on the client's page" }).getAttribute("href")).toBe("#/companies/comp_1?tab=terms");
    cleanup();
    show([shows("client_benefits", "comp_2", "Bluewater")]);
    const none = await card("Bluewater: benefits");
    expect(within(none).getByText("None saved yet.")).toBeTruthy();
    expect(within(none).getByRole("link", { name: "Open Terms & benefits" }), "a role that may not change them").toBeTruthy();
    cleanup();
    clientele({ comp_1: { benefits: benefits() } });
    show([shows("client_benefits", "comp_1", "Northwind", ["fixed_bonus"])]);
    expect(within(await card("Northwind: benefits")).getByText("Nothing is saved about this."), "taken out since it was asked").toBeTruthy();
  });

  it("says when the client is gone since, or cannot be read", async () => {
    clientele({});
    show([shows("client_terms", "comp_9", "Contoh Berhad")]);
    const c = await card("Contoh Berhad: terms of business");
    expect(within(c).getByText("This client is no longer in HyPlug.")).toBeTruthy();
    expect(within(c).queryByRole("link", { name: /Terms & benefits/ })).toBeNull();
    cleanup();
    vi.spyOn(api, "GET").mockResolvedValue(failure("FORBIDDEN", "Your role may not see companies.", undefined, 403));
    show([shows("client_terms", "comp_1", "Northwind")]);
    expect(within(await card("Northwind: terms of business")).getByText(/Your role may not see companies/)).toBeTruthy();
  });

  it("is nothing under any other answer", () => {
    const read = clientele({});
    show([{ kind: "note", label: "Candidate 1", candidateId: "can_1", text: "Prefers calls after 6pm." }]);
    expect(screen.queryByRole("group")).toBeNull();
    expect(read).toEqual([]);
  });

  it("is read when it comes into view, not before: a long chat reads only what is looked at", async () => {
    let seen: ((all: { isIntersecting: boolean }[]) => void) | undefined;
    vi.stubGlobal("IntersectionObserver", class { constructor(f: typeof seen) { seen = f; } observe() { /* told below */ } disconnect() { /* nothing */ } });
    const read = clientele({ comp_1: { terms: terms() } }), onRead = vi.fn();
    show([shows("client_terms", "comp_1", "Northwind")], READER, { onRead });
    expect(screen.getByText("Reading the terms of business…")).toBeTruthy();
    act(() => { seen?.([{ isIntersecting: false }]); });
    expect(read).toEqual([]);
    expect(onRead).not.toHaveBeenCalled();
    act(() => { seen?.([{ isIntersecting: true }]); });
    await screen.findByText("20%");
    expect(read).toEqual(["terms comp_1"]);
    expect(onRead, "at its full height now").toHaveBeenCalledTimes(1);
  });

  it("tells the chat when a link in it is pressed, and gives an address the page is at already again", async () => {
    clientele({ comp_1: { terms: terms() } });
    const onOpen = vi.fn(), again = vi.fn();
    show([shows("client_terms", "comp_1", "Northwind")], READER, { onOpen });
    const c = await card("Northwind: terms of business");
    window.location.hash = "#/companies/comp_1?tab=terms";
    await waitFor(() => { expect(window.location.hash).toContain("terms"); });
    window.addEventListener("hashchange", again);
    fireEvent.click(within(c).getByRole("link", { name: "Open Terms & benefits" }));
    window.removeEventListener("hashchange", again);
    expect(again).toHaveBeenCalled();
    fireEvent.click(within(c).getByRole("link", { name: "Northwind" }));
    expect(onOpen).toHaveBeenCalledTimes(2);
  });
});
