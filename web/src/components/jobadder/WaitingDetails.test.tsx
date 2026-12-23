import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { renderWithClient } from "../../test-utils";
import { CONTACT, dialogsWork, field, list, record, serve, type WaitingRecord } from "./waitingFixtures";
import { WaitingList } from "./WaitingList";

beforeAll(dialogsWork);
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the opened record", () => {
  const open = async (r: WaitingRecord, running = false) => {
    serve(() => list([r.item]), () => r);
    renderWithClient(<WaitingList running={running} holding />);
    fireEvent.click(await screen.findByRole("button", { name: r.item.name }));
    const dialog = await screen.findByRole("dialog");
    await waitFor(() => { expect(within(dialog).queryByText("Loading…")).toBeNull(); });
    return dialog;
  };

  it("says who edited it, what was changed beside JobAdder's, and that HyPlug has it already", async () => {
    const dialog = await open({ ...CONTACT, inHyplug: { id: "cont_01macb0000000000000000000m", by: "email" } });
    expect(within(dialog).getByText("Edited by Farah Aziz, 22 Dec 2026.")).toBeTruthy();
    const changed = within(dialog).getByLabelText("Changed here");
    expect(changed.textContent).toBe("Emaildana@bluewater.example · JobAdder sent: dana.lim@northwind.example");
    const link = within(dialog).getByRole("link", { name: "Already in HyPlug" });
    expect(link.getAttribute("href")).toBe("#/contacts/cont_01macb0000000000000000000m");
    expect(link.parentElement?.textContent).toBe("Already in HyPlug (same email). Make live uses the one in HyPlug and changes nothing in it.");
  });

  it("says what was emptied, and of a long text only that it is another one", async () => {
    const dialog = await open(record({ editable: [field("phone", null, { sent: "+60 3-5555 1101", changed: true }), field("location", "Klang", { sent: null, changed: true }),
      field("description", "Runs both warehouses.", { sent: "Runs the warehouse.", changed: true })] }));
    expect([...within(dialog).getByLabelText("Changed here").children].map((c) => c.textContent)).toEqual([
      "PhoneEmptied · JobAdder sent: +60 3-5555 1101", "LocationKlang · JobAdder sent nothing", "DescriptionAnother text"]);
  });

  it("says nothing of that for a record nobody edited, new to HyPlug", async () => {
    const dialog = await open({ ...CONTACT, editedBy: null, editedAt: null, editable: [field("firstName", "Dana")] });
    expect(within(dialog).queryByText(/^Edited/)).toBeNull();
    expect(within(dialog).queryByText("Changed here")).toBeNull();
    expect(within(dialog).queryByText(/Already in HyPlug/)).toBeNull();
  });

  it("does not say who edited it once every field is back to JobAdder's", async () => {
    const dialog = await open({ ...CONTACT, version: 3, editable: [field("firstName", "Dana"), field("email", "dana.lim@northwind.example")] });
    expect(within(dialog).queryByText(/^Edited/)).toBeNull();
  });

  it("says a status as JobAdder wrote it, and how HyPlug reads that", async () => {
    const dialog = await open(record({ item: { ...record().item, entity: "jobs", bucket: null }, editable: [
      field("status", "on_hold", { sent: "open", sentShown: "Offer stage", changed: true })] }));
    expect(within(dialog).getByLabelText("Changed here").textContent).toBe("StatusOn hold · JobAdder sent: Offer stage (read as Open)");
    cleanup();
    const same = await open(record({ item: { ...record().item, entity: "jobs", bucket: null }, editable: [
      field("status", "open", { sent: "closed", sentShown: "closed", changed: true })] }));
    expect(within(same).getByLabelText("Changed here").textContent).toBe("StatusOpen · JobAdder sent: Closed");
  });

  it("opens on Close, so that a second Enter leaves nothing out", async () => {
    const dialog = await open(CONTACT);
    expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: "Close" }));
  });

  it("cannot be edited while a run is going, and says why", async () => {
    const dialog = await open(CONTACT, true);
    expect(within(dialog).getByRole<HTMLButtonElement>("button", { name: "Edit" }).disabled).toBe(true);
    expect(within(dialog).getByText("A run is going: changes can be made once it is done.")).toBeTruthy();
  });
});
