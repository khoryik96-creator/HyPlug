import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../../api/client";
import { failure, invalidField, ok, renderWithClient } from "../../test-utils";
import { CONTACT, DANA, dialogsWork, DRIVER, field, id, item, list, NORTHWIND, record, serve, type WaitingRecord } from "./waitingFixtures";
import { WaitingList } from "./WaitingList";

beforeAll(dialogsWork);
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const BLUEWATER = id("w");
const JOB = record({ item: DRIVER, version: 5, editable: [
  field("title", "Warehouse Lead", { required: true }), field("company", id("c"), { shown: "Northwind Trading Sdn Bhd", sentShown: "Northwind Trading Sdn Bhd", required: true }),
  field("contact", id("a"), { shown: "Dana Lim", sentShown: "Dana Lim" }), field("location", "Shah Alam"), field("status", "open", { required: true }),
  field("description", "Pays [amount removed] a month.", { hidesMoney: true, locked: true }),
] });
const PLACEMENT = record({ item: item({ id: id("p"), entity: "placements", name: "Mei Tan", stays: "no_start_date" }), editable: [
  field("startDate", null, { required: true }), field("endDate", "2026-06-30"), field("jobTitle", "Accounts Clerk"),
  field("status", "active", { required: true }), field("type", "permanent", { required: true }), field("guaranteeDays", "90"),
] });

const bluewater: Schemas["JobadderWaitingChoice"] = { id: BLUEWATER, name: "Bluewater Logistics", detail: "bluewater.example", where: "waiting" };

/** Opens the record and its form; saves answer `answer`, which can also give what is read of the record from then on (someone else's change). */
async function edit(r: WaitingRecord, answer: (reads: (now: WaitingRecord) => void) => unknown = () => ok({ ...r, version: r.version + 1 }), choices?: Parameters<typeof serve>[2]) {
  let now = r;
  const get = serve((q) => list(q.entity === r.item.entity ? [now.item] : []), () => now, choices);
  const patch = vi.spyOn(api, "PATCH").mockImplementation((() => {
    const answered = answer((theirs) => { now = theirs; }) as { data?: WaitingRecord };
    now = answered.data ?? now;
    return Promise.resolve(answered);
  }) as never);
  const { rerender } = renderWithClient(<WaitingList running={false} holding />);
  if (r.item.entity !== "contacts") fireEvent.click(await screen.findByRole("tab", { name: new RegExp(r.item.entity, "i") }));
  fireEvent.click(await screen.findByRole("button", { name: r.item.name }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.click(await within(dialog).findByRole("button", { name: "Edit" }));
  const box = (label: string) => within(dialog).getByLabelText<HTMLInputElement>(label);
  return {
    get, patch, dialog, box,
    type: (label: string, value: string) => { fireEvent.change(box(label), { target: { value } }); },
    save: () => { fireEvent.click(within(dialog).getByRole("button", { name: "Save" })); },
    sent: () => patch.mock.calls.map((c) => (c[1] as unknown as { body: unknown }).body),
    runStarts: () => { rerender(<WaitingList running holding />); },
  };
}

describe("editing a record of the Waiting list", () => {
  it("sends only what changed, an emptied one as none, and shows the record as saved", async () => {
    const after = { ...CONTACT, version: 3, item: item({ ...DANA, name: "Dana Lim Mei Ling", edited: true }) };
    const f = await edit(CONTACT, () => ok(after));
    expect(document.activeElement).toBe(f.box("First name *"));
    f.type("Last name", " Lim Mei Ling ");
    f.type("Position", "");
    f.save();
    expect(await screen.findByRole("dialog", { name: "Contact: Dana Lim Mei Ling" })).toBeTruthy();
    expect(within(f.dialog).getByText("Saved.")).toBeTruthy();
    expect(f.sent()).toEqual([{ version: 2, set: [{ field: "lastName", value: "Lim Mei Ling" }, { field: "position", value: null }] }]);
    expect(f.patch.mock.calls[0]?.[0]).toBe("/v1/jobadder/transfer/waiting/{recordId}");
    await waitFor(() => { expect(document.activeElement).toBe(within(f.dialog).getByRole("button", { name: "Edit" })); });
  });

  it("sends nothing when nothing changed", async () => {
    const f = await edit(CONTACT);
    f.save();
    expect(await within(f.dialog).findByRole("button", { name: "Edit" })).toBeTruthy();
    expect(f.patch).not.toHaveBeenCalled();
  });

  it("shows what JobAdder sent under a changed field, and puts one field back", async () => {
    const f = await edit(CONTACT);
    expect(within(f.dialog).getByText("JobAdder sent: dana.lim@northwind.example")).toBeTruthy(); // changed earlier
    expect(within(f.dialog).queryByText("JobAdder sent: Head of Talent")).toBeNull();
    f.type("Position", "HR Director"); // changed now
    expect(within(f.dialog).getByText("JobAdder sent: Head of Talent")).toBeTruthy();
    f.type("Phone", "+60 3-5555 1234");
    expect(within(f.dialog).getByText("JobAdder sent nothing")).toBeTruthy();
    fireEvent.click(within(f.dialog).getByRole("button", { name: "Back to JobAdder’s: Position" }));
    expect(f.box("Position").value).toBe("Head of Talent");
    fireEvent.click(within(f.dialog).getByRole("button", { name: "Back to JobAdder’s: Email" }));
    expect(f.box("Email").value).toBe("dana.lim@northwind.example");
    expect(within(f.dialog).queryByText(/JobAdder sent: dana/)).toBeNull();
    fireEvent.click(within(f.dialog).getByRole("button", { name: "Back to JobAdder’s: Phone" }));
    f.save();
    await waitFor(() => { expect(f.sent()).toEqual([{ version: 2, reset: ["email"] }]); }); // the others are as they were
  });

  it("puts the whole record back at once, after asking", async () => {
    const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
    const f = await edit(CONTACT);
    fireEvent.click(within(f.dialog).getByRole("button", { name: "Back to JobAdder’s for all" }));
    expect(ask).toHaveBeenCalledWith("Put every field back to what JobAdder sent?");
    expect(f.patch).not.toHaveBeenCalled();
    ask.mockReturnValue(true);
    f.type("Position", "HR Director");
    fireEvent.click(within(f.dialog).getByRole("button", { name: "Back to JobAdder’s for all" }));
    await waitFor(() => { expect(f.sent()).toEqual([{ version: 2, reset: ["email"] }]); });
    ask.mockReturnValue(true); // saved: closing asks nothing
    cleanup();
    const untouched = await edit(PLACEMENT);
    expect(within(untouched.dialog).queryByRole("button", { name: "Back to JobAdder’s for all" })).toBeNull();
  });

  it("says that a contact needs sorting again, only for what the sorting reads", async () => {
    const f = await edit(CONTACT);
    const again = () => within(f.dialog).queryByText("They will need sorting again before Make live.");
    f.type("Position", "HR Director");
    expect(again()).toBeNull();
    f.type("Email", "dana@contoh.example");
    expect(again()).toBeTruthy();
  });

  it("shows the server's words on the field, and keeps what was typed", async () => {
    const f = await edit(CONTACT, () => invalidField("email", "is not an email address"));
    f.type("Email", "dana at contoh");
    f.save();
    expect(await within(f.dialog).findByText("is not an email address")).toBeTruthy();
    expect(f.box("Email").getAttribute("aria-invalid")).toBe("true");
    expect(f.box("Email").value).toBe("dana at contoh");
  });

  it("keeps what was typed when someone else changed the record, until it is opened again", async () => {
    const words = "Someone else changed this record since you opened it. Nothing was saved. Open it again to see their changes.";
    const theirs = { ...CONTACT, version: 3, editable: CONTACT.editable.map((e) => (e.field === "position" ? { ...e, value: "Talent Lead", changed: true } : e)) };
    const f = await edit(CONTACT, (reads) => { reads(theirs); return failure("CONFLICT_STALE_VERSION", words, {}, 409); });
    const reads = () => f.get.mock.calls.filter((c) => c[0] === "/v1/jobadder/transfer/waiting/{recordId}").length;
    const before = reads();
    f.type("Position", "HR Director");
    f.save();
    expect(await within(f.dialog).findByText(words)).toBeTruthy();
    await waitFor(() => { expect(reads()).toBeGreaterThan(before); }); // read again behind the form
    expect(f.box("Position").value).toBe("HR Director");
    f.save(); // pressed again, it is refused again: never saved over their change
    const mine = { version: 2, set: [{ field: "position", value: "HR Director" }] };
    await waitFor(() => { expect(f.sent()).toEqual([mine, mine]); });
    fireEvent.click(await within(f.dialog).findByRole("button", { name: "Open it again (what you typed here is lost)" }));
    fireEvent.click(await within(f.dialog).findByRole("button", { name: "Edit" }));
    expect(f.box("Position").value).toBe("Talent Lead");
  });

  it("keeps what is typed when a run starts meanwhile, to save once it is done", async () => {
    const f = await edit(CONTACT);
    f.type("Position", "HR Director");
    f.runStarts();
    const button = (name: string) => within(f.dialog).getByRole<HTMLButtonElement>("button", { name });
    expect([button("Save").disabled, button("Back to JobAdder’s for all").disabled]).toEqual([true, true]);
    expect(within(f.dialog).getByText("A run is going: changes can be made once it is done.")).toBeTruthy();
    expect(f.box("Position").value).toBe("HR Director");
  });

  it("asks before closing on what is not saved, and not otherwise", async () => {
    const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
    const f = await edit(CONTACT);
    f.type("Position", "HR Director");
    const escape = (dialog: HTMLElement) => { fireEvent(dialog, new Event("cancel", { cancelable: true })); };
    escape(f.dialog);
    expect(ask).toHaveBeenCalledWith("Close without saving what you changed?");
    expect(f.box("Position").value).toBe("HR Director");
    fireEvent.click(within(f.dialog).getByRole("button", { name: "Cancel" })); // what was typed is given up
    escape(f.dialog);
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Dana Lim" }));
    const again = await screen.findByRole("dialog");
    fireEvent.click(await within(again).findByRole("button", { name: "Edit" }));
    const position = within(again).getByLabelText<HTMLInputElement>("Position");
    expect(position.value).toBe("Head of Talent");
    fireEvent.change(position, { target: { value: "HR Director" } });
    fireEvent.change(position, { target: { value: "Head of Talent" } }); // typed back: nothing to lose
    escape(again);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(ask).toHaveBeenCalledTimes(1);
  });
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

  it("keeps the contact of a job with no company when one is chosen: the server keeps them if they work there", async () => {
    const f = await edit(record({ item: DRIVER, version: 1, editable: [field("company", null, { required: true }), field("contact", id("a"), { shown: "Dana Lim", sentShown: "Dana Lim" })] }),
      undefined, () => [bluewater]);
    f.type("Company *", "blue");
    fireEvent.click(await within(f.dialog).findByRole("button", { name: /Bluewater Logistics/ }));
    expect(within(f.dialog).getByText("Dana Lim")).toBeTruthy();
    f.save();
    await waitFor(() => { expect(f.sent()).toEqual([{ version: 1, set: [{ field: "company", value: BLUEWATER }] }]); });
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

describe("the form of each kind", () => {
  it("offers a job's status in HyPlug's words, and shows a text with money taken out without letting it be edited", async () => {
    const f = await edit(JOB);
    const status = within(f.dialog).getByLabelText<HTMLSelectElement>("Status *");
    expect([...status.options].map((o) => o.text)).toEqual(["Open", "On hold", "Filled", "Closed"]);
    expect(within(f.dialog).getByText("Pays [amount removed] a month.")).toBeTruthy();
    expect(within(f.dialog).getByText("An amount of money was taken out of this text, so it cannot be edited here.")).toBeTruthy();
    expect(within(f.dialog).queryByRole("textbox", { name: "Description" })).toBeNull();
    fireEvent.change(status, { target: { value: "closed" } });
    expect(within(f.dialog).getByText("JobAdder sent: Open")).toBeTruthy();
    f.save();
    await waitFor(() => { expect(f.sent()).toEqual([{ version: 5, set: [{ field: "status", value: "closed" }] }]); });
  });

  it("takes a placement's missing start date, and shows JobAdder's dates in words", async () => {
    const f = await edit(PLACEMENT);
    f.type("Starts *", "2016-02-01");
    f.type("Ends", "");
    expect(within(f.dialog).getByText("JobAdder sent: 30 Jun 2026")).toBeTruthy();
    f.type("Guarantee (days)", "");
    expect(within(f.dialog).getByLabelText<HTMLInputElement>("Job title").placeholder).toBe("As on its job"); // what an empty one is
    f.save();
    await waitFor(() => {
      expect(f.sent()).toEqual([{ version: 0, set: [{ field: "startDate", value: "2016-02-01" }, { field: "endDate", value: null }, { field: "guaranteeDays", value: null }] }]);
    });
  });

  it("shows JobAdder's own long text when asked, and sends none that is too long", async () => {
    const f = await edit(record({ item: DRIVER, editable: [field("description", "Runs the warehouse.\nTwo shifts.")] }));
    f.type("Description", "x".repeat(20_001));
    expect(within(f.dialog).getByText("What JobAdder sent").closest("details")?.textContent).toBe("What JobAdder sentRuns the warehouse.\nTwo shifts.");
    f.save();
    expect(await within(f.dialog).findByText("is too long: at most 20,000 characters")).toBeTruthy();
    expect(f.sent()).toEqual([]);
  });

  it("says when an amount of money is not shown in a text that can be edited", async () => {
    const f = await edit(record({ item: NORTHWIND, editable: [field("name", "Northwind Trading Sdn Bhd", { hidesMoney: true })] }));
    expect(within(f.dialog).getByText("An amount of money is not shown.")).toBeTruthy();
  });

  it("leaves a phone as JobAdder wrote it unless it is typed, then puts its “+” in", async () => {
    const f = await edit(record({ ...CONTACT, editable: [field("mobile", "65 9123 4567"), field("phone", null)] }));
    const asked = () => f.get.mock.calls.filter((c) => c[0] === "/v1/candidates/phone-reading").length;
    fireEvent.blur(f.box("Mobile"));
    expect(asked()).toBe(0);
    const others = f.get.getMockImplementation() as unknown as (path: string, init: unknown) => unknown;
    f.get.mockImplementation(((path: string, init: unknown) => (
      path === "/v1/candidates/phone-reading" ? Promise.resolve(ok({ e164: "+919860470944", nextDoor: false })) : others(path, init))) as never);
    f.type("Phone", "919860470944");
    f.save();
    await waitFor(() => { expect(f.sent()).toEqual([{ version: 2, set: [{ field: "phone", value: "+919860470944" }] }]); });
  });
});
