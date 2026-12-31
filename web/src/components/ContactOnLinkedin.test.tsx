// A contact's Employment check (1.307.0): they are found on LinkedIn with the
// search Add contact has; the one picked is on the contact at once, and checked.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Contact, type Permission } from "../api/client";
import { contactsKey } from "../api/keys";
import { ContactDetail } from "../pages/ContactDetail";
import { failure, invalidField, ok, renderWithClient } from "../test-utils";
import { box, closeForm, companion, DANA, DANA_TWO, found, NORTHWIND, type Reply, rows, serve } from "./contactPeopleTestKit";

afterEach(async () => { await closeForm(); sessionStorage.clear(); localStorage.clear(); });

const SEARCH = "Search LinkedIn for the contact";
const contact: Contact = {
  ownerId: null, ownerName: null, id: "cont_1", version: 3, companyId: "comp_1", companyName: "Northwind Trading Sdn Bhd",
  firstName: "Dana", lastName: "Lim", fullName: "Dana Lim", title: "HR Manager", email: null, emailCheck: null, phone: null, mobile: null,
  linkedinUrl: null, status: "active", role: null, notes: null, employment: null, mailboxCheck: null, linkedinCheck: null,
  createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z",
};
const checked = (joined: string): NonNullable<Contact["linkedinCheck"]> => ({
  id: "clc_1", contactId: "cont_1", status: "observed", joined, left: null, current: true, markedLeft: false, matchedByName: false, movedTo: [], error: null,
  createdAt: "2026-12-01T00:00:00Z", checkedAt: "2026-12-01T00:00:00Z",
});

/** HyPlug with the contact: what is saved on them is given back, and a check is answered with what the companion read. */
function hyplug(over: Partial<Contact> = {}) {
  serve();
  const held = { contact: { ...contact, ...over } };
  const others = vi.mocked(api.GET).getMockImplementation() as unknown as (path: string, init?: unknown) => Promise<unknown>;
  vi.mocked(api.GET).mockImplementation(((path: string, init?: unknown) =>
    path === "/v1/contacts/{contactId}" ? Promise.resolve(ok(held.contact)) : others(path, init)) as never);
  const patch = vi.spyOn(api, "PATCH").mockImplementation(((_: string, init: { body: { version: number; linkedinUrl: string } }) => {
    held.contact = { ...held.contact, linkedinUrl: init.body.linkedinUrl, version: held.contact.version + 1, linkedinCheck: null };
    return Promise.resolve(ok(held.contact));
  }) as never);
  const post = vi.spyOn(api, "POST").mockImplementation(((path: string, init: { body: { joined: string } }) => {
    if (path !== "/v1/contacts/linkedin-checks") {
      held.contact = { ...held.contact, linkedinCheck: checked(init.body.joined) };
      return Promise.resolve(ok(held.contact.linkedinCheck));
    }
    return Promise.resolve(ok({ companyId: "comp_1", companyUrl: NORTHWIND, companyName: "Northwind Trading Sdn Bhd", skipped: [],
      checks: [{ id: "clc_1", contactId: "cont_1", contactName: "Dana Lim", profileUrl: held.contact.linkedinUrl }] }));
  }) as never);
  const sent = () => (patch.mock.calls as unknown as [string, { body: unknown }][]).map(([, init]) => init.body);
  return { held, patch, post, sent };
}
/** The companion, which reads of each profile that they joined in the month given. */
const reads = (joined: Record<string, string>, more: Record<string, (args: Record<string, unknown>) => Reply> = {}) => companion({
  employment: (args) => ({ result: { url: args.url, company_url: args.company_url, company_id: args.company_id, joined: joined[String(args.url)] ?? "", left: "", current: true } }),
  ...more,
});
/** The Contacts list as read earlier, and whether it is to be read again. */
const LIST = [...contactsKey, "earlier"];
let listIsOld: () => boolean | undefined = () => undefined;
/** How often HyPlug was asked for others who may be the same person. */
const similarAsked = () => (vi.mocked(api.GET).mock.calls as unknown[][]).filter(([path]) => path === "/v1/contacts/{contactId}/similar").length;
/** Their page, on Employment check. */
async function open(permissions: Permission[] = ["contacts:read", "contacts:update"]) {
  const { client } = renderWithClient(<ContactDetail id="cont_1" permissions={permissions} />);
  client.setQueryData(LIST, []);
  listIsOld = () => client.getQueryState(LIST)?.isInvalidated;
  fireEvent.click(await screen.findByRole("tab", { name: "Employment check" }));
  return within(await screen.findByRole("region", { name: "LinkedIn check" }));
}

describe("a contact without a LinkedIn profile", () => {
  it("is searched for by their name at their company; the one picked is kept, and checked at once", async () => {
    const { held, post, sent } = hyplug();
    const fake = reads({ [DANA.url]: "2024-02" });
    const panel = await open();
    expect(box(SEARCH).value).toBe("Dana Lim");
    expect(await panel.findByText(/The people LinkedIn finds at Northwind Trading Sdn Bhd are listed here: pick the right one and it is kept on the contact/)).toBeTruthy();
    expect(document.querySelector("input[type=file]"), "no PDF to drop").toBeNull();

    fireEvent.click(panel.getByRole("button", { name: "Search" }));
    const list = await found();
    expect(rows(list)[0]).toBe("Dana LimHR Manager at Northwind Trading · Kuala Lumpur");
    fireEvent.click(list.getByRole("button", { name: /HR Manager at/ }));

    expect(await panel.findByText("Still there, since Feb 2024", { exact: false })).toBeTruthy();
    expect(sent()).toEqual([{ version: 3, linkedinUrl: DANA.url }]);
    expect(held.contact.linkedinUrl).toBe(DANA.url);
    expect(fake.asked.map((a) => a.action)).toEqual(["peoplePage", "employment"]);
    expect(fake.asked[1]?.args.url).toBe(DANA.url);
    expect((post.mock.calls as unknown[][])[0]?.[1]).toEqual({ body: { contactId: "cont_1" } });
    expect(panel.getByRole("link", { name: "dana-lim ↗" }).getAttribute("href")).toBe(DANA.url);
    expect(screen.queryByLabelText(SEARCH)).toBeNull();
    // Said once: what was just read, not the contact's latest check beside it.
    await waitFor(() => { expect(panel.getAllByText(/Still there, since Feb 2024/)).toHaveLength(1); });
  });

  it("without the companion: LinkedIn's own search in a new tab, and the link of their profile pasted here", async () => {
    const { post, sent } = hyplug();
    const panel = await open();
    expect(panel.getByRole("link", { name: "Search" }).getAttribute("href")).toBe("https://www.linkedin.com/search/results/people/?keywords=Dana+Lim+Northwind+Trading");
    expect(panel.getByText("LinkedIn's people search opens in a new tab: copy their profile's link there and paste it in this box.")).toBeTruthy();
    expect(panel.queryByRole("button", { name: "Save" })).toBeNull();
    expect(box(SEARCH).maxLength, "room for a link with all LinkedIn puts behind it").toBe(500);

    fireEvent.change(box(SEARCH), { target: { value: " https://my.linkedin.com/in/dana-lim/?trk=people " } });
    expect(panel.queryByRole("link", { name: "Search" })).toBeNull();
    const asked = similarAsked();
    expect([asked > 0, listIsOld()]).toEqual([true, false]);
    fireEvent.click(panel.getByRole("button", { name: "Save" }));
    expect(await panel.findByRole("link", { name: "dana-lim ↗" })).toBeTruthy();
    expect(sent()).toEqual([{ version: 3, linkedinUrl: DANA.url }]);
    expect(similarAsked(), "someone else here may have the same profile").toBe(asked + 1);
    expect(listIsOld()).toBe(true);
    // Nothing can read LinkedIn here: no check is begun, and nobody is told to install something they did not ask for.
    await act(async () => { await new Promise((r) => { setTimeout(r, 30); }); });
    expect(post).not.toHaveBeenCalled();
    expect(panel.queryByText(/Install the HyPlug LinkedIn Companion/)).toBeNull();
    fireEvent.click(panel.getByRole("button", { name: "Check on LinkedIn now" }));
    expect(panel.getByText(/Install the HyPlug LinkedIn Companion first/)).toBeTruthy();
  });

  it("is kept once however often Enter is pressed", async () => {
    const { patch } = hyplug();
    patch.mockImplementation((() => new Promise(() => undefined)) as never);
    const panel = await open();
    fireEvent.change(box(SEARCH), { target: { value: "linkedin.com/in/dana-lim" } });
    fireEvent.keyDown(box(SEARCH), { key: "Enter" });
    expect((await panel.findByRole<HTMLButtonElement>("button", { name: "Saving…" })).disabled).toBe(true);
    fireEvent.keyDown(box(SEARCH), { key: "Enter" });
    await act(async () => { await new Promise((r) => { setTimeout(r, 20); }); });
    expect(patch).toHaveBeenCalledOnce();
  });

  it("someone changed the contact meanwhile: it is said, and the same link is saved on what they made of it", async () => {
    const { held, patch, sent } = hyplug();
    patch.mockResolvedValueOnce(failure("CONFLICT_STALE_VERSION", "Someone else changed this contact.", {}, 409));
    const panel = await open();
    fireEvent.change(box(SEARCH), { target: { value: "linkedin.com/in/dana-lim" } });
    held.contact = { ...held.contact, version: 4, title: "Head of HR" };
    fireEvent.click(panel.getByRole("button", { name: "Save" }));
    expect((await panel.findByRole("alert")).textContent).toMatch(/Someone else changed this contact/);
    expect(await screen.findByText(/Head of HR at/)).toBeTruthy(); // read again
    expect(box(SEARCH).value).toBe("linkedin.com/in/dana-lim");
    fireEvent.click(panel.getByRole("button", { name: "Save" }));
    expect(await panel.findByRole("link", { name: "dana-lim ↗" })).toBeTruthy();
    expect(sent()).toEqual([{ version: 3, linkedinUrl: DANA.url }, { version: 4, linkedinUrl: DANA.url }]);
    expect(panel.queryByRole("alert")).toBeNull();
  });

  it("nobody found: the way on is their profile's link, in the search box", async () => {
    hyplug();
    reads({}, { peoplePage: () => ({ result: { people: [], has_next: false } }) });
    const panel = await open();
    fireEvent.click(await panel.findByRole("button", { name: "Search" }));
    expect((await panel.findByText(/HyPlug found nobody by this name at this company/, {}, { timeout: 3000 })).closest("p")?.textContent)
      .toBe("HyPlug found nobody by this name at this company on LinkedIn. Try another spelling, or paste their profile’s link in the search box.");
    fireEvent.click(panel.getByRole("button", { name: "Paste their profile’s link" }));
    expect(document.activeElement).toBe(box(SEARCH));
  });

  it("LinkedIn could not look them up: another spelling is not what helps", async () => {
    hyplug();
    reads({}, { peoplePage: () => ({ error: "LinkedIn did not answer." }) });
    const panel = await open();
    fireEvent.click(await panel.findByRole("button", { name: "Search" }));
    expect(await panel.findByText(/You can paste their profile’s link in the search box/, {}, { timeout: 3000 })).toBeTruthy();
    expect(panel.queryByText(/Try another spelling/)).toBeNull();
    expect(panel.getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("their company has no LinkedIn page here: the profile is kept, and it says what the check still needs", async () => {
    const { held, post } = hyplug();
    post.mockResolvedValue(invalidField("companyId", "add the company's LinkedIn page first (linkedin.com/company/...)"));
    reads({});
    const panel = await open();
    await panel.findByText(/The people LinkedIn finds at/); // the companion is there
    fireEvent.change(box(SEARCH), { target: { value: DANA.url } });
    fireEvent.click(panel.getByRole("button", { name: "Save" }));
    expect((await panel.findByText(/To see whether they still work there/)).textContent)
      .toBe("To see whether they still work there, HyPlug needs Northwind Trading Sdn Bhd’s LinkedIn page: add it on the company.");
    expect(panel.getByRole("link", { name: "add it on the company" }).getAttribute("href")).toBe("#/companies/comp_1");
    expect(panel.queryByRole("alert")).toBeNull(); // nothing went wrong with what they did
    expect(panel.getByRole("link", { name: "dana-lim ↗" })).toBeTruthy();
    expect(held.contact.linkedinUrl).toBe(DANA.url);
  });
});

describe("a contact with a LinkedIn profile", () => {
  const known = { linkedinUrl: DANA_TWO.url, linkedinCheck: checked("2020-05") };

  it("shows it with the latest check; not them: searched for again, or kept", async () => {
    const { patch, sent } = hyplug(known);
    reads({ [DANA.url]: "2024-02" });
    const panel = await open();
    expect(panel.getByRole("link", { name: "dana-lim-mei-ling ↗" }).getAttribute("href")).toBe(DANA_TWO.url);
    expect(panel.getByText(/Still there, since May 2020/)).toBeTruthy();
    expect(panel.getByRole("button", { name: "Check on LinkedIn now" })).toBeTruthy();
    expect(screen.queryByLabelText(SEARCH)).toBeNull();

    fireEvent.click(panel.getByRole("button", { name: "Not them? Search again" }));
    expect(panel.queryByText(/Still there/)).toBeNull(); // it was read from a profile that may not be theirs
    expect(panel.queryByRole("button", { name: "Check on LinkedIn now" })).toBeNull();
    fireEvent.click(panel.getByRole("button", { name: "Keep this one" }));
    expect(screen.queryByLabelText(SEARCH)).toBeNull();
    expect(panel.getByText(/Still there, since May 2020/)).toBeTruthy();

    fireEvent.click(panel.getByRole("button", { name: "Not them? Search again" }));
    patch.mockResolvedValueOnce(failure("FORBIDDEN", "You may not change contacts.", {}, 403));
    fireEvent.change(box(SEARCH), { target: { value: DANA.url } });
    fireEvent.click(panel.getByRole("button", { name: "Save" }));
    expect((await panel.findByRole("alert")).textContent).toMatch(/You may not change contacts/);
    fireEvent.click(panel.getByRole("button", { name: "Keep this one" }));
    expect(panel.queryByRole("alert")).toBeNull(); // it is kept as it was: nothing is wrong
    patch.mockClear();

    fireEvent.click(panel.getByRole("button", { name: "Not them? Search again" }));
    fireEvent.click(await panel.findByRole("button", { name: "Search" }));
    const list = await found();
    expect(rows(list)).toHaveLength(3); // the one it was is among them, not alone as if just picked
    fireEvent.click(list.getByRole("button", { name: /HR Manager at/ }));
    expect(await panel.findByText(/Still there, since Feb 2024/)).toBeTruthy();
    expect(sent()).toEqual([{ version: 3, linkedinUrl: DANA.url }]);
    expect(panel.getByRole("link", { name: "dana-lim ↗" })).toBeTruthy();
    expect(screen.queryByLabelText(SEARCH)).toBeNull();
    expect(panel.getByRole("button", { name: "Not them? Search again" })).toBeTruthy();
  });

  it("who may not change contacts sees it, and searches for nobody", async () => {
    hyplug(known);
    let panel = await open(["contacts:read"]);
    expect(panel.getByRole("link", { name: "dana-lim-mei-ling ↗" })).toBeTruthy();
    expect(panel.getByText(/Still there, since May 2020/)).toBeTruthy();
    expect(panel.queryAllByRole("button")).toEqual([]);
    cleanup();
    hyplug();
    panel = await open(["contacts:read"]);
    expect(panel.getByText("Their LinkedIn profile is not on HyPlug yet.")).toBeTruthy();
    expect(screen.queryByLabelText(SEARCH)).toBeNull();
    expect(panel.queryAllByRole("button")).toEqual([]);
  });
});
