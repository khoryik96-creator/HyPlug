import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Permission } from "../../api/client";
import { ok, renderWithClient } from "../../test-utils";
import { BolaSearch } from "./BolaSearch";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const boolean = '"business analyst" OR "business analysis"';
const NAMES = ["Dana Lim", "Arif Rahman", "Mei Tan", "Farah Aziz", "Bea Lim", "Aina Yusof", "Cara Tan", "Siti Noor", "Raj Kumar", "Lee Wei", "Tan Hui", "Nur Iman"];
const hit = (id: number, name: string, currentTitle: string, fit: unknown) => ({
  candidate: { id: `cand_${String(id)}`, fullName: name, currentTitle, currentCompany: "Northwind Trading", tags: [] },
  matchedIn: ["cv"], cvSnippet: "worked with the [[business]] [[analyst]] team", fit,
});
const fits = NAMES.map((n, i) => hit(i, n, "Business Analyst", { held: "now", title: "Business Analyst", when: "now", apart: false }));
const HEAD = hit(90, "Hana Lee", "Head of Business Analysis", { held: "past", title: "Business Analyst", when: "until 2010", apart: true, mismatch: "Far more senior" });
const NURSE = hit(91, "Nora Ismail", "Staff Nurse", { held: "mentioned", apart: true, mismatch: "Another job function" });
const ranking = (more: object = {}) => ({ role: "business analyst", fits: fits.length, apart: 2, more: false, meaning: "ready", ...more });

type Body = Record<string, unknown>;
/** The API's answers to the searches, and to saving in a new folder. */
function posts(search: (body: Body) => unknown) {
  return vi.spyOn(api, "POST").mockImplementation(((path: string, init: { body: Body }) => {
    if (path === "/v1/candidates/search") return Promise.resolve(ok(search(init.body)));
    if (path === "/v1/folders") return Promise.resolve(ok({ id: "fld_1", kind: "candidate", name: init.body.name }));
    if (path === "/v1/folders/{folderId}/items") return Promise.resolve(ok({}));
    return Promise.reject(new Error(`unexpected POST ${path}`));
  }) as never);
}
const bodies = (post: ReturnType<typeof posts>, path: string) => post.mock.calls.filter((c) => c[0] === path).map((c) => (c[1] as { body: Body }).body);

const permissions: Permission[] = ["candidates:read", "folders:use"];
function show(spec: { boolean: string; role?: string } = { boolean, role: "business analyst" }) {
  vi.spyOn(api, "GET").mockResolvedValue(ok({ items: [] }));
  renderWithClient(<BolaSearch turn="asa_1 0" spec={spec} name="Business analysts" permissions={permissions} onSaved={() => undefined} />);
  return screen.getByLabelText("Who Bola found");
}

describe("Bola's search for a role (1.254.4)", () => {
  it("lists the top 10 of those it fits, and folds the far more senior and other roles into one line, each with why", async () => {
    const post = posts(() => ({ items: [...fits, HEAD, NURSE], nextCursor: null, terms: [], ranking: ranking() }));
    const card = show();
    expect(await within(card).findByText("Found 12 for business analyst; top 10:")).toBeTruthy();
    expect(bodies(post, "/v1/candidates/search")).toEqual([{ limit: 51, skillsMatch: "all", role: "business analyst", boolean }]);
    expect(within(card).getAllByRole("listitem")).toHaveLength(10);
    expect(within(card).queryByText("Hana Lee")).toBeNull();

    const line = within(card).getByRole("button", { name: "2 more senior or in another role: show" });
    expect(line.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(line);
    const apart = within(card).getByRole("list", { name: "At another level or in another role" });
    expect(within(apart).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Hana Lee · Head of Business Analysis at Northwind TradingFar more senior\u00a0· was Business Analyst until 2010",
      "Nora Ismail · Staff Nurse at Northwind TradingAnother job function",
    ]);
    fireEvent.click(within(card).getByRole("button", { name: "2 more senior or in another role: hide" }));
    expect(within(card).queryByText("Hana Lee")).toBeNull();
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("saves only those it fits: all found is all of them, never those apart", async () => {
    const post = posts(() => ({ items: [...fits, HEAD, NURSE], nextCursor: null, terms: [], ranking: ranking() }));
    const card = show();
    fireEvent.click(await within(card).findByRole("button", { name: "Save to folder" }));
    expect(within(card).getAllByRole("option").map((o) => o.textContent)).toEqual(["Top 10", "All 12"]);
    fireEvent.change(within(card).getByLabelText("How many"), { target: { value: "12" } });
    fireEvent.click(within(card).getByRole("button", { name: "Save 12" }));
    expect(await within(card).findByText(/Saved 12 to Business analysts/)).toBeTruthy();
    expect(bodies(post, "/v1/folders/{folderId}/items")).toEqual([{ itemIds: NAMES.map((_, i) => `cand_${String(i)}`) }]);
  });

  it("with more fits than the search brings, fetches those apart when their line is opened", async () => {
    const many = Array.from({ length: 51 }, (_, i) => hit(i, `Person ${String(i)}`, "Business Analyst", { held: "now", title: "Business Analyst", when: "now", apart: false }));
    const post = posts((body) => (body.offset === 63 ? { items: [HEAD, NURSE], nextCursor: null, terms: [], ranking: ranking({ fits: 63 }) }
      : { items: many, nextCursor: null, terms: [], ranking: ranking({ fits: 63 }) }));
    const card = show();
    expect(await within(card).findByText("Found 63 for business analyst; top 10:")).toBeTruthy();
    fireEvent.click(within(card).getByRole("button", { name: "Save to folder" }));
    expect(within(card).getAllByRole("option").map((o) => o.textContent)).toEqual(["Top 10", "Top 20", "Top 50"]);
    fireEvent.click(within(card).getByRole("button", { name: "2 at another level or in another role: show" }));
    expect(await within(card).findByText("Hana Lee")).toBeTruthy();
    expect(bodies(post, "/v1/candidates/search")[1]).toEqual({ limit: 10, offset: 63, skillsMatch: "all", role: "business analyst", boolean });
    expect(within(card).getByRole("button", { name: "2 more senior or in another role: hide" })).toBeTruthy();
  });

  it("says plainly when nobody found fits, and shows them at once with nothing to save", async () => {
    posts(() => ({ items: [HEAD, NURSE], nextCursor: null, terms: [], ranking: ranking({ fits: 0 }) }));
    const card = show();
    expect(await within(card).findByText("Found 2, but none is a fit for business analyst.")).toBeTruthy();
    expect(within(card).getByText("2 more senior or in another role:")).toBeTruthy();
    expect(within(card).getByText("Far more senior · was Business Analyst until 2010")).toBeTruthy();
    expect(within(card).queryByRole("button", { name: "Save to folder" })).toBeNull();
  });

  it("a role Bola left out is read from its words, and Open in search keeps it", async () => {
    const post = posts(() => ({ items: fits.slice(0, 2), nextCursor: null, terms: [], ranking: ranking({ fits: 2, apart: 0 }) }));
    const card = show({ boolean: "business analyst*" });
    expect(await within(card).findByText("Found 2 for business analyst:")).toBeTruthy();
    expect(bodies(post, "/v1/candidates/search")).toEqual([{ limit: 51, skillsMatch: "all", findRole: true, boolean: "business analyst*" }]);
    expect(within(card).getByRole("link", { name: "Open in search" }).getAttribute("href")).toBe("#/candidates?boolean=business+analyst*&role=business+analyst");
    expect(within(card).queryByRole("button", { name: /another role/ })).toBeNull();
  });

  it("asked the same again, searches again: each answer keeps its own list", async () => {
    let found = fits.slice(0, 1);
    const post = posts(() => ({ items: found, nextCursor: null, terms: [], ranking: ranking({ fits: found.length, apart: 0 }) }));
    vi.spyOn(api, "GET").mockResolvedValue(ok({ items: [] }));
    const spec = { boolean, role: "business analyst" };
    const card = (turn: string) => <BolaSearch key={turn} turn={turn} spec={spec} name="Business analysts" permissions={permissions} onSaved={() => undefined} />;
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const chat = (...turns: string[]) => <QueryClientProvider client={client}>{turns.map(card)}</QueryClientProvider>;
    const { rerender } = render(chat("asa_1"));
    expect(await screen.findByText("Found 1 for business analyst:")).toBeTruthy();
    found = fits.slice(0, 2); // a colleague adds one
    rerender(chat("asa_1", "asa_2"));
    expect(await screen.findByText("Found 2 for business analyst:")).toBeTruthy();
    expect(screen.getByText("Found 1 for business analyst:")).toBeTruthy();
    expect(bodies(post, "/v1/candidates/search")).toHaveLength(2);
  });
});
