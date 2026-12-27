import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type ContactSummary, type Permission, type Schemas } from "../../../api/client";
import { ContactList } from "../../../pages/ContactList";
import { invalidField, ok, renderWithClient, testFieldSettings, testMe } from "../../../test-utils";
import { allowDialogs } from "../../whatsAppTestApi";

type Saved = Schemas["SavedView"];
type Query = Record<string, unknown>;
const FOLDER = "fld_01jbz6w0m0k8q9x2r3s4t5v6f1";
const MAY: Permission[] = ["contacts:read", "jobs:read", "notes:read"];
const mei: ContactSummary = {
  ownerId: null, ownerName: null, id: "cont_01jbz6w0m0k8q9x2r3s4t5v6w7", fullName: "Mei Tan", title: "HR Manager", companyId: "comp_01jbz6w0m0k8q9x2r3s4t5v6w7", companyName: "Maju Foods Bhd",
  email: null, emailCheckStatus: null, mailboxStatus: null, mailboxCheckedAt: null, linkedinEmployment: null, phone: null, mobile: null, status: "active", role: "hr",
  updatedAt: "2026-11-01T00:00:00Z", touchedAt: "2026-11-01T00:00:00Z",
};
const view = (name: string, query: Query, id = `view_${name}`): Saved => ({ id, kind: "contact", name, query, createdAt: "2026-12-01T00:00:00Z" });

/** A pretend API that keeps the views: what the list and its counts are asked for, and what is written. */
function serve({ saved = [], permissions = MAY }: { saved?: Saved[]; permissions?: Permission[] } = {}) {
  const lists: Query[] = [], counted: Schemas["ContactFilter"][][] = [];
  let views = saved;
  vi.spyOn(api, "GET").mockImplementation(((path: string, init?: { params?: { query?: Query } }) => {
    if (path === "/v1/settings/fields") return Promise.resolve(ok(testFieldSettings()));
    if (path === "/v1/me") return Promise.resolve(ok(testMe(permissions)));
    if (path === "/v1/saved-views") return Promise.resolve(ok({ items: views }));
    if (path !== "/v1/contacts") return Promise.resolve(ok({ items: [] }));
    lists.push(init?.params?.query ?? {});
    return Promise.resolve(ok({ items: [mei], nextCursor: "more" }));
  }) as never);
  const post = vi.spyOn(api, "POST").mockImplementation(((path: string, init?: { body?: unknown }) => {
    if (path === "/v1/contacts/counts") {
      const { filters } = init?.body as { filters: Schemas["ContactFilter"][] };
      counted.push(filters);
      return Promise.resolve(ok({ counts: filters.map((f) => (f.folder ? 3 : f.quietDays ? null : f.role === "hr" ? 1234 : 5678)) }));
    }
    if (path !== "/v1/saved-views") return Promise.resolve(ok({ items: [] }));
    const { name, query } = init?.body as Schemas["SavedViewCreate"];
    if (views.some((v) => v.name === name)) return Promise.resolve(invalidField("name", "you have a view with this name already"));
    const made = view(name, query, "view_new");
    views = [...views, made];
    return Promise.resolve(ok(made));
  }) as never);
  const patch = vi.spyOn(api, "PATCH").mockImplementation(((_: string, init: { params: { path: { savedViewId: string } }; body: Partial<Saved> }) => {
    views = views.map((v) => (v.id === init.params.path.savedViewId ? { ...v, ...init.body } : v));
    return Promise.resolve(ok(views[0]));
  }) as never);
  const remove = vi.spyOn(api, "DELETE").mockImplementation(((_: string, init: { params: { path: { savedViewId: string } } }) => {
    views = views.filter((v) => v.id !== init.params.path.savedViewId);
    return Promise.resolve(ok(undefined));
  }) as never);
  return { lists, counted, post, patch, remove, saves: () => post.mock.calls.filter((c) => (c[0] as string) === "/v1/saved-views").map((c) => (c[1] as { body: Schemas["SavedViewCreate"] }).body) };
}

const strip = () => screen.getByRole("navigation", { name: "Views" });
const chip = (name: string | RegExp) => within(strip()).getByRole("button", { name });
const onNow = () => [...strip().querySelectorAll("[aria-current=true]")].map((c) => c.querySelector(".view-name")?.textContent);
async function openList() {
  renderWithClient(<ContactList canCreate={false} canFolders meId="usr_1" />);
  await screen.findByRole("link", { name: "Mei Tan" });
}
function choose(label: string, value: string) {
  if (!screen.queryByRole("group", { name: "Filters" })) fireEvent.click(screen.getByRole("button", { name: /^Filters/ }));
  fireEvent.change(screen.getByRole("combobox", { name: label }), { target: { value } });
}

beforeAll(allowDialogs);
beforeEach(() => { localStorage.clear(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("the views over a list", () => {
  it("say how many each finds, and show it at a press", async () => {
    const { lists, counted } = serve();
    await openList();
    expect((await within(strip()).findByText("5,678", { selector: "[aria-current=true] *" })).className).toBe("view-count");
    expect(chip("HR 1,234")).toBeTruthy();
    expect(chip("Quiet for 60 days"), "one that is not counted says no number").toBeTruthy();
    expect(onNow()).toEqual(["All"]);
    expect(screen.getByText("5,678 people"), "all of them, not only those on the first page").toBeTruthy();
    expect(counted, "asked for once, all together").toEqual([[{}, { role: "hr" }, { role: "hiring_manager" }, { status: "active", withOpenJobs: true }, { quietDays: 60 }, { status: "left" }]]);

    fireEvent.click(chip(/^HR/));
    await waitFor(() => { expect(lists.at(-1)).toEqual({ limit: 100, role: "hr" }); });
    expect(onNow()).toEqual(["HR"]);
    expect(await screen.findByText("1,234 people")).toBeTruthy();
    // The words typed stay, and look within the view.
    fireEvent.change(screen.getByRole("textbox", { name: "Search contacts" }), { target: { value: "mei" } });
    await waitFor(() => { expect(lists.at(-1)).toEqual({ limit: 100, q: "mei", role: "hr" }); });
    fireEvent.click(chip(/^With open jobs/));
    await waitFor(() => { expect(lists.at(-1)).toEqual({ limit: 100, q: "mei", status: "active", withOpenJobs: true }); });
    expect(onNow()).toEqual(["With open jobs"]);
    choose("Status", "left"); // no longer that view
    expect(onNow()).toEqual([]);
    expect(counted).toHaveLength(1);
  });

  it("leave out what the person may not see", async () => {
    serve({ permissions: ["contacts:read"] });
    await openList();
    await waitFor(() => { expect(chip(/^HR/)).toBeTruthy(); });
    expect([...strip().querySelectorAll(".view-name")].map((v) => v.textContent)).toEqual(["All", "HR", "Hiring managers", "Has left"]);
    fireEvent.click(screen.getByRole("button", { name: "Filters" }));
    expect([screen.queryByRole("combobox", { name: "Jobs" }), screen.queryByRole("combobox", { name: "Quiet for" })]).toEqual([null, null]);
  });

  it("keep what the list shows under a name", async () => {
    const { saves, counted } = serve();
    await openList();
    fireEvent.click(chip("Save a view"));
    expect(screen.getByText(/Search or choose filters first/), "nothing to keep yet").toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "Name of the new view" })).toBeNull();
    choose("Role", "hr");
    choose("Quiet for", "90");
    expect(screen.queryByText(/Search or choose filters first/)).toBeNull();
    fireEvent.click(chip("Save a view"));
    const name = screen.getByRole("textbox", { name: "Name of the new view" });
    expect(document.activeElement).toBe(name);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save" }).disabled, "it needs a name").toBe(true);
    fireEvent.change(name, { target: { value: "  HR to call " } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(onNow()).toEqual(["HR to call"]); });
    expect(saves()).toEqual([{ kind: "contact", name: "HR to call", query: {
      q: "", byMeaning: false, owners: [], folder: null, sort: "newest", filters: { role: "hr", status: "", stale: false, withOpenJobs: false, quietDays: 90 },
    } }]);
    expect(screen.queryByRole("textbox", { name: "Name of the new view" })).toBeNull();
    await waitFor(() => { expect(counted.at(-1)?.at(-1), "counted with the others").toEqual({ role: "hr", quietDays: 90 }); });

    // The same name again is refused, and says so; Escape lets go of it.
    fireEvent.click(chip("Save a view"));
    const again = screen.getByRole("textbox", { name: "Name of the new view" });
    fireEvent.change(again, { target: { value: "HR to call" } });
    fireEvent.submit(again);
    expect(await screen.findByText(/you have a view with this name already/)).toBeTruthy();
    fireEvent.keyDown(again, { key: "Escape" });
    await waitFor(() => { expect(screen.queryByText(/you have a view with this name already/)).toBeNull(); });
    expect(chip("Save a view")).toBeTruthy();
  });

  it("of one's own bring all of a search back, and can be changed, renamed and deleted", async () => {
    const { lists, patch, remove } = serve({ saved: [view("Maju HR", { q: "maju", filters: { role: "hr" }, owners: ["me"], folder: null, sort: "name" })] });
    await openList();
    await screen.findByRole("button", { name: "Maju HR" });
    expect(strip().querySelector(".view-more"), "changed once it is open").toBeNull();
    fireEvent.click(chip("Maju HR"));
    await waitFor(() => { expect(lists.at(-1)).toEqual({ limit: 100, q: "maju", role: "hr", owner: ["me"], sort: "name" }); });
    expect(onNow()).toEqual(["Maju HR"]);
    expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();

    choose("Role", "hiring_manager");
    fireEvent.click(await screen.findByRole("button", { name: "Save changes" }));
    await waitFor(() => { expect(onNow()).toEqual(["Maju HR"]); });
    expect(patch.mock.calls[0]?.[1]).toEqual({ params: { path: { savedViewId: "view_Maju HR" } }, body: { query: {
      q: "maju", byMeaning: false, owners: ["me"], folder: null, sort: "name", filters: { role: "hiring_manager", status: "", stale: false, withOpenJobs: false, quietDays: null },
    } } });

    const more = () => {
      const menu = strip().querySelector(".view-more")?.closest("details") as HTMLDetailsElement;
      menu.open = true;
      fireEvent(menu, new Event("toggle"));
      return within(menu);
    };
    fireEvent.click(more().getByRole("button", { name: "Rename" }));
    const name = screen.getByRole<HTMLInputElement>("textbox", { name: "New name of Maju HR" });
    expect(name.value).toBe("Maju HR");
    fireEvent.change(name, { target: { value: "Maju bosses" } });
    fireEvent.submit(name);
    await waitFor(() => { expect(onNow()).toEqual(["Maju bosses"]); });
    expect(patch.mock.calls[1]?.[1]).toEqual({ params: { path: { savedViewId: "view_Maju HR" } }, body: { name: "Maju bosses" } });

    const asks = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    fireEvent.click(more().getByRole("button", { name: "Delete" }));
    expect(asks.mock.calls[0]?.[0]).toContain("Maju bosses");
    expect(remove).not.toHaveBeenCalled();
    fireEvent.click(more().getByRole("button", { name: "Delete" }));
    await waitFor(() => { expect(screen.queryByRole("button", { name: "Maju bosses" })).toBeNull(); });
    expect(lists.at(-1), "the list stays as it was").toEqual({ limit: 100, q: "maju", role: "hiring_manager", owner: ["me"], sort: "name" });
  });

  it("light up one at a time: the one pressed, where two hold the same", async () => {
    serve({ saved: [view("My HR", { filters: { role: "hr" } }), view("Sales", { q: "sales", filters: {} })] });
    await openList();
    await screen.findByRole("button", { name: /^My HR/ });
    fireEvent.click(chip(/^HR/));
    expect(onNow()).toEqual(["HR"]);
    fireEvent.click(chip(/^My HR/));
    expect(onNow()).toEqual(["My HR"]);
    fireEvent.click(chip(/^All/));
    expect(onNow()).toEqual(["All"]);
    fireEvent.change(screen.getByRole("textbox", { name: "Search contacts" }), { target: { value: "sales" } });
    expect(onNow(), "the words typed are what it keeps").toEqual(["Sales"]);
  });

  it("offer no saving over one's own once all was cleared: what is chosen next is a new search", async () => {
    serve({ saved: [view("Bosses", { filters: { role: "hiring_manager", status: "active" } })] });
    await openList();
    fireEvent.click(await screen.findByRole("button", { name: /^Bosses/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Clear all" }));
    expect(onNow()).toEqual(["All"]);
    choose("Role", "hr");
    expect(onNow()).toEqual(["HR"]);
    expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
  });

  it("whose folder is gone cannot be opened, and say why", async () => {
    const { counted } = serve({ saved: [view("In KL", { filters: {}, folder: FOLDER })] });
    await openList();
    const gone = await screen.findByRole<HTMLButtonElement>("button", { name: /^In KL/ });
    await waitFor(() => { expect(gone.disabled).toBe(true); });
    expect(gone.title).toContain("folder was deleted");
    expect(counted.at(-1)?.at(-1)).toEqual({ folder: FOLDER });
    expect(strip().querySelector(".view-more"), "it can still be deleted").not.toBeNull();
  });
});
