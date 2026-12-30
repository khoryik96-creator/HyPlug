// A client's category changed where the companies are listed: from a dropdown on
// its row, and on its details beside the list (1.302.0).
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { api, type Permission } from "../api/client";
import { CompanyList } from "../pages/CompanyList";
import { failure, ok, renderWithClient } from "../test-utils";
import { companyOf, MAY, serveRecords } from "./list/beside/recordsTestApi";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

const MAY_CHANGE: Permission[] = [...MAY, "companies:update", "companies.category:update"];
type Row = ReturnType<typeof companyOf>;

/** Two companies on the Companies page, as the server has them: a change is saved, and the list says so when it is read again. */
function open({ permissions = MAY_CHANGE, look = "table", refused, first = {} }: { permissions?: Permission[]; look?: string; refused?: object; first?: Partial<Row> } = {}) {
  localStorage.setItem("hiringplug.companies.look", look);
  const rows = [companyOf("comp_1", "Contoh Berhad", first), companyOf("comp_2", "Maju Foods Bhd", { category: "signed_client" })];
  const world = serveRecords({ companies: rows, permissions });
  // The company itself says its version, which a list does not.
  const versions = new Map([["comp_1", 4], ["comp_2", 9]]);
  const lists = world.reads.getMockImplementation();
  let slow: Promise<void> | undefined;
  world.reads.mockImplementation((async (path: string, init?: { params?: { path?: { companyId?: string } } }) => {
    const id = init?.params?.path?.companyId;
    if (path === "/v1/companies/{companyId}" && id) return ok({ ...rows.find((c) => c.id === id), version: versions.get(id) });
    if (path === "/v1/companies") {
      const now = rows.map((c) => ({ ...c })); // as it stood when it was asked
      await slow;
      return ok({ items: now, nextCursor: null });
    }
    return (lists as unknown as (p: string, i: unknown) => Promise<unknown>)(path, init);
  }) as never);
  const patch = vi.spyOn(api, "PATCH").mockImplementation(((_path: string, init: { params: { path: { companyId: string } }; body: { version: number; category: string | null } }) => {
    const row = rows.find((c) => c.id === init.params.path.companyId);
    if (refused || !row) return Promise.resolve(refused);
    row.category = init.body.category;
    versions.set(row.id, init.body.version + 1);
    return Promise.resolve(ok({ ...row, version: init.body.version + 1 }));
  }) as never);
  renderWithClient(<CompanyList canCreate={false} canFolders permissions={permissions} />);
  return { ...world, patch, holdLists: (until: Promise<void>) => { slow = until; } };
}
const pick = (name: string) => screen.findByRole<HTMLSelectElement>("combobox", { name: `Category of ${name}` });
const says = (select: HTMLSelectElement) => select.selectedOptions[0]?.textContent;
const choose = async (name: string, value: string) => { fireEvent.change(await pick(name), { target: { value } }); };
const sentTo = (patch: ReturnType<typeof open>["patch"]) => patch.mock.calls.map((c) => {
  const init = c[1] as unknown as { params: { path: { companyId: string } }; body: object };
  return [init.params.path.companyId, init.body];
});

it("saves the category picked on a company's row, over the company as it is now", async () => {
  const { patch, asked } = open();
  const select = await pick("Contoh Berhad");
  expect(says(select)).toBe("Unknown");
  expect([...select.options].map((o) => o.textContent)).toEqual(["Signed client", "Prospective client", "Unknown", "VIP client"]);
  const read = asked("/v1/companies").length;
  fireEvent.change(select, { target: { value: "vip_client" } });
  await waitFor(() => { expect(sentTo(patch), "nothing else is sent").toEqual([["comp_1", { version: 4, category: "vip_client" }]]); });
  await waitFor(() => { expect(asked("/v1/companies").length, "the list is read again, and with it the views' numbers and the colours").toBeGreaterThan(read); });
  await waitFor(() => { expect((select.closest("tr") as HTMLElement).querySelector("[title='Category: VIP client'], [aria-label='Category: VIP client']")).not.toBeNull(); });
  expect(says(select)).toBe("VIP client");
  expect(says(await pick("Maju Foods Bhd")), "the other one stays").toBe("Signed client");
});

it("takes a category off with Unknown", async () => {
  const { patch } = open();
  await choose("Maju Foods Bhd", "unknown");
  await waitFor(() => { expect(sentTo(patch)).toEqual([["comp_2", { version: 9, category: null }]]); });
  await waitFor(async () => { expect(says(await pick("Maju Foods Bhd"))).toBe("Unknown"); });
});

it("does not choose the row when the dropdown is pressed", async () => {
  open();
  const select = await pick("Contoh Berhad"), row = select.closest("tr") as HTMLElement;
  fireEvent.click(select);
  expect(row.classList.contains("chosen")).toBe(false);
  fireEvent.click(within(row).getAllByRole("cell").at(-2) as HTMLElement);
  expect(row.classList.contains("chosen"), "a press beside it does").toBe(true);
});

it.each<[string, Permission]>([["edit companies", "companies:update"], ["change a category", "companies.category:update"]])(
  "shows only the word to those who may not %s", async (_what, missing) => {
    open({ permissions: MAY_CHANGE.filter((p) => p !== missing) });
    const row = (await screen.findByRole("link", { name: "Maju Foods Bhd" })).closest("tr") as HTMLElement;
    expect(within(row).getByText("Signed client").className).toBe("category-chip");
    expect(screen.queryByRole("combobox", { name: /^Category of/ })).toBeNull();
  });

it("keeps showing what was picked while the list is still being read, also when another is picked meanwhile", async () => {
  const { holdLists, patch } = open();
  await pick("Contoh Berhad");
  let letGo = () => { /* set below */ };
  holdLists(new Promise((done) => { letGo = done; }));
  await choose("Contoh Berhad", "prospective_client");
  expect(says(await pick("Contoh Berhad")), "at once").toBe("Prospective client");
  await waitFor(() => { expect(patch).toHaveBeenCalledTimes(1); });
  await choose("Maju Foods Bhd", "vip_client");
  await waitFor(() => { expect(patch).toHaveBeenCalledTimes(2); });
  expect([says(await pick("Contoh Berhad")), says(await pick("Maju Foods Bhd"))], "neither goes back to what it was").toEqual(["Prospective client", "VIP client"]);
  await act(async () => { letGo(); await Promise.resolve(); });
  await waitFor(async () => { expect((await pick("Maju Foods Bhd")).disabled).toBe(false); });
  expect([says(await pick("Contoh Berhad")), says(await pick("Maju Foods Bhd"))]).toEqual(["Prospective client", "VIP client"]);
});

it("says why a change was refused, and shows the category as it still is", async () => {
  open({ refused: failure("FORBIDDEN", "Your role may not change a company's category (Settings › Roles and access).", undefined, 403) });
  await choose("Maju Foods Bhd", "vip_client");
  const row = (await pick("Maju Foods Bhd")).closest("tr") as HTMLElement;
  expect((await within(row).findByRole("alert")).textContent).toContain("Your role may not change a company's category");
  expect(says(await pick("Maju Foods Bhd"))).toBe("Signed client");
});

it("has the same dropdown on the details beside the list, and what happened lately then says so", async () => {
  const { patch, asked } = open({ look: "details" });
  const card = await screen.findByRole("region", { name: "Details of Contoh Berhad" });
  const select = await within(card).findByRole<HTMLSelectElement>("combobox", { name: "Category of Contoh Berhad" });
  await waitFor(() => { expect(asked("/v1/activity").length).toBeGreaterThan(0); });
  const read = asked("/v1/activity").length;
  fireEvent.change(select, { target: { value: "signed_client" } });
  await waitFor(() => { expect(sentTo(patch)).toEqual([["comp_1", { version: 4, category: "signed_client" }]]); });
  await waitFor(() => { expect(asked("/v1/activity").length).toBeGreaterThan(read); });
  expect(says(select)).toBe("Signed client");
});

it("shows the word with its dot on those details to who may not change it", async () => {
  open({ look: "details", permissions: MAY, first: { category: "vip_client" } });
  const card = await screen.findByRole("region", { name: "Details of Contoh Berhad" });
  expect((await within(card).findByText("VIP client")).className).toBe("cvs-status");
  expect(within(card).queryByRole("combobox")).toBeNull();
});
