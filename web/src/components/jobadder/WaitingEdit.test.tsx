import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { failure, invalidField, ok } from "../../test-utils";
import { edit, JOB } from "./waitingEditFixtures";
import { CONTACT, DANA, dialogsWork, DRIVER, field, id, item, NORTHWIND, record } from "./waitingFixtures";

beforeAll(dialogsWork);
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const PLACEMENT = record({ item: item({ id: id("p"), entity: "placements", name: "Mei Tan", stays: "no_start_date" }), editable: [
  field("startDate", null, { required: true }), field("endDate", "2026-06-30"), field("jobTitle", "Accounts Clerk"),
  field("status", "active", { required: true }), field("type", "permanent", { required: true }), field("guaranteeDays", "90"),
] });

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
      path === "/v1/candidates/phone-reading" ? Promise.resolve(ok({ e164: "+919860470944", nextDoor: false })) : others(path, init))));
    f.type("Phone", "919860470944");
    f.save();
    await waitFor(() => { expect(f.sent()).toEqual([{ version: 2, set: [{ field: "phone", value: "+919860470944" }] }]); });
  });
});
