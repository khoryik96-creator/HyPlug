// The Waiting list's edit form opened, for its tests: a made-up job, and what
// the tests type, press and read.
import { fireEvent, screen, within } from "@testing-library/react";
import { vi } from "vitest";

import { api, type Schemas } from "../../api/client";
import { ok, renderWithClient } from "../../test-utils";
import { DRIVER, field, id, list, record, serve, type WaitingRecord } from "./waitingFixtures";
import { WaitingList } from "./WaitingList";

export const BLUEWATER = id("w");
export const JOB = record({ item: DRIVER, version: 5, editable: [
  field("title", "Warehouse Lead", { required: true }), field("company", id("c"), { shown: "Northwind Trading Sdn Bhd", sentShown: "Northwind Trading Sdn Bhd", required: true }),
  field("contact", id("a"), { shown: "Dana Lim", sentShown: "Dana Lim" }), field("location", "Shah Alam"), field("status", "open", { required: true }),
  field("description", "Pays [amount removed] a month.", { hidesMoney: true, locked: true }),
] });

export const bluewater: Schemas["JobadderWaitingChoice"] = { id: BLUEWATER, name: "Bluewater Logistics", detail: "bluewater.example", where: "waiting" };

/** Opens the record and its form; saves answer `answer`, which can also give what is read of the record from then on (someone else's change). */
export async function edit(r: WaitingRecord, answer: (reads: (now: WaitingRecord) => void) => unknown = () => ok({ ...r, version: r.version + 1 }), choices?: Parameters<typeof serve>[2]) {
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
