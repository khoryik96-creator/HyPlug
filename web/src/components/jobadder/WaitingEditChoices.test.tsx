import { cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import type { Schemas } from "../../api/client";
import { invalidField } from "../../test-utils";
import { BLUEWATER, bluewater, edit, JOB } from "./waitingEditFixtures";
import { dialogsWork, DRIVER, field, id, record } from "./waitingFixtures";

beforeAll(dialogsWork);
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the company and contact of a waiting record", () => {
  it("chooses a company from those waiting or in HyPlug, and then a contact who works there", async () => {
    const mei: Schemas["JobadderWaitingChoice"] = { id: "cont_01macb0000000000000000000m", name: "Mei Tan", detail: null, where: "hyplug" };
    const f = await edit(JOB, undefined, (q) => (q.kind === "companies" ? [bluewater] : q.company === BLUEWATER ? [mei] : []));
    fireEvent.click(within(f.dialog).getAllByRole("button", { name: "Change" })[0] as HTMLElement);
    expect(within(f.dialog).getByText("Choose a company first.")).toBeTruthy(); // Dana worked at the one before
    f.type("Company *", "blue");
    fireEvent.click(await within(f.dialog).findByRole("button", { name: /^Bluewater Logistics.*bluewater\.example · waiting$/ }));
    expect(within(f.dialog).getByText("JobAdder sent: Dana Lim")).toBeTruthy();
    fireEvent.click(await within(f.dialog).findByRole("button", { name: /^Mei Tan.*in HyPlug$/ })); // listed before anything is typed
    f.save();
    await waitFor(() => { expect(f.sent()).toEqual([{ version: 5, set: [{ field: "company", value: BLUEWATER }, { field: "contact", value: mei.id }] }]); });
  });

  it("empties the contact with another company, and brings them back with the company", async () => {
    const f = await edit(JOB, undefined, () => [bluewater]);
    fireEvent.click(within(f.dialog).getAllByRole("button", { name: "Change" })[0] as HTMLElement);
    f.type("Company *", "blue");
    fireEvent.click(await within(f.dialog).findByRole("button", { name: /Bluewater Logistics/ }));
    expect(within(f.dialog).queryByText("Dana Lim")).toBeNull();
    fireEvent.click(within(f.dialog).getByRole("button", { name: "Back to JobAdder’s: Company" }));
    expect(within(f.dialog).getByText("Dana Lim")).toBeTruthy();
    f.save();
    expect(await within(f.dialog).findByRole("button", { name: "Edit" })).toBeTruthy();
    expect(f.patch).not.toHaveBeenCalled(); // as it was
  });

  it("sends the contact shown of a job with no company when one is chosen, for the server to say when they do not work there", async () => {
    const f = await edit(record({ item: DRIVER, version: 1, editable: [field("company", null, { required: true }), field("contact", id("a"), { shown: "Dana Lim", sentShown: "Dana Lim" })] }),
      () => invalidField("contact", "does not work at that company"), () => [bluewater]);
    f.type("Company *", "blue");
    fireEvent.click(await within(f.dialog).findByRole("button", { name: /Bluewater Logistics/ }));
    expect(within(f.dialog).getByText("Dana Lim")).toBeTruthy();
    f.save();
    await waitFor(() => { expect(f.sent()).toEqual([{ version: 1, set: [{ field: "company", value: BLUEWATER }, { field: "contact", value: id("a") }] }]); });
    expect(await within(f.dialog).findByText("does not work at that company")).toBeTruthy(); // never dropped without a word
    expect(within(f.dialog).getByText("Dana Lim")).toBeTruthy();
    fireEvent.click(within(f.dialog).getAllByRole("button", { name: "Change" })[1] as HTMLElement);
    fireEvent.click(within(f.dialog).getByRole("button", { name: "No contact" }));
    f.save();
    await waitFor(() => { expect(f.sent()[1]).toEqual({ version: 1, set: [{ field: "company", value: BLUEWATER }, { field: "contact", value: null }] }); });
  });

  it("sends the contact with the company also when JobAdder only names them", async () => {
    const f = await edit(record({ item: DRIVER, version: 1, editable: [field("company", null, { required: true }), field("contact", null, { shown: "Mei Tan", sentShown: "Mei Tan" })] }),
      undefined, () => [bluewater]);
    f.type("Company *", "blue");
    fireEvent.click(await within(f.dialog).findByRole("button", { name: /Bluewater Logistics/ }));
    f.save();
    await waitFor(() => { expect(f.sent()).toEqual([{ version: 1, set: [{ field: "company", value: BLUEWATER }], reset: ["contact"] }]); });
  });

  it("does not save while a company or contact is being chosen, with Enter or Save", async () => {
    const arif: typeof bluewater = { id: id("b"), name: "Arif Rahman", detail: null, where: "waiting" };
    const mei: typeof bluewater = { id: id("m"), name: "Mei Tan", detail: null, where: "waiting" };
    const f = await edit(JOB, undefined, (q) => (q.kind === "contacts" ? [arif, mei].filter((c) => c.name.toLowerCase().includes(q.q ?? "")) : []));
    const enter = (label: string) => fireEvent.keyDown(f.box(label), { key: "Enter" });
    fireEvent.click(within(f.dialog).getAllByRole("button", { name: "Change" })[1] as HTMLElement);
    await within(f.dialog).findByRole("button", { name: /^Arif Rahman/ });
    expect(enter("Contact")).toBe(false); // kept from submitting the form; two are listed, so none is chosen
    f.save();
    expect(await within(f.dialog).findByText("Choose a contact from the list, or No contact.")).toBeTruthy();
    f.type("Contact", "mei");
    f.save();
    await waitFor(() => { expect(within(f.dialog).queryByRole("button", { name: /^Arif Rahman/ })).toBeNull(); });
    expect(f.patch).not.toHaveBeenCalled();
    await within(f.dialog).findByRole("button", { name: /^Mei Tan/ });
    expect(enter("Contact")).toBe(false); // the only one listed is chosen
    expect(within(f.dialog).queryByRole("textbox", { name: "Contact" })).toBeNull();
    f.save();
    await waitFor(() => { expect(f.sent()).toEqual([{ version: 5, set: [{ field: "contact", value: mei.id }] }]); });
  });

  it("does not leave out a company typed and not chosen", async () => {
    const f = await edit(record({ item: DRIVER, version: 1, editable: [field("title", "Driver"), field("company", null, { required: true }), field("contact", null)] }), undefined, () => []);
    f.type("Company *", "contoh");
    expect(await within(f.dialog).findByText("No company matches.")).toBeTruthy();
    f.save();
    expect(await within(f.dialog).findByText("Choose a company from the list.")).toBeTruthy();
    f.type("Company *", ""); // left as it was
    f.type("Title", "Lorry Driver");
    f.save();
    await waitFor(() => { expect(f.sent()).toEqual([{ version: 1, set: [{ field: "title", value: "Lorry Driver" }] }]); });
  });

  it("empties the contact when No contact is chosen", async () => {
    const f = await edit(JOB);
    fireEvent.click(within(f.dialog).getAllByRole("button", { name: "Change" })[1] as HTMLElement);
    fireEvent.click(within(f.dialog).getByRole("button", { name: "No contact" }));
    expect(within(f.dialog).getByText("No contact")).toBeTruthy();
    expect(within(f.dialog).getByText("JobAdder sent: Dana Lim")).toBeTruthy();
    f.save();
    await waitFor(() => { expect(f.sent()).toEqual([{ version: 5, set: [{ field: "contact", value: null }] }]); });
  });

  it("brings back the contact chosen here with their company, and JobAdder's own with JobAdder's", async () => {
    const contoh: typeof bluewater = { id: id("n"), name: "Contoh Logistik Sdn Bhd", detail: null, where: "waiting" };
    const f = await edit(record({ item: DRIVER, version: 6, editable: [
      field("company", BLUEWATER, { shown: "Bluewater Logistics", sent: id("c"), sentShown: "Northwind Trading Sdn Bhd", changed: true }),
      field("contact", id("b"), { shown: "Arif Rahman", sent: id("a"), sentShown: "Dana Lim", changed: true }),
    ] }), undefined, (q) => (q.kind === "companies" ? [bluewater, contoh] : []));
    const choose = async (name: RegExp) => {
      fireEvent.click(within(f.dialog).getAllByRole("button", { name: "Change" })[0] as HTMLElement);
      f.type("Company", "l");
      fireEvent.click(await within(f.dialog).findByRole("button", { name }));
    };
    await choose(/^Contoh Logistik/);
    expect(within(f.dialog).queryByText("Arif Rahman")).toBeNull();
    await choose(/^Bluewater Logistics/);
    expect(within(f.dialog).getByText("Arif Rahman")).toBeTruthy();
    fireEvent.click(within(f.dialog).getByRole("button", { name: "Back to JobAdder’s: Company" }));
    expect(within(f.dialog).getByText("Dana Lim")).toBeTruthy();
    f.save();
    await waitFor(() => { expect(f.sent()).toEqual([{ version: 6, reset: ["company", "contact"] }]); });
  });

  it("shows a company JobAdder names but gave no record of, and sends nothing for it", async () => {
    const f = await edit(record({ ...JOB, editable: [field("title", "Warehouse Lead"), field("company", null, { shown: "Contoh Logistik Sdn Bhd", sentShown: "Contoh Logistik Sdn Bhd" })] }));
    expect(within(f.dialog).getByText("Contoh Logistik Sdn Bhd")).toBeTruthy();
    f.type("Title", "Warehouse Manager");
    f.save();
    await waitFor(() => { expect(f.sent()).toEqual([{ version: 5, set: [{ field: "title", value: "Warehouse Manager" }] }]); });
  });
});
