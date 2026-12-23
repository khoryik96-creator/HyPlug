import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import type { TodayFinished } from "../components/today/todayModel";
import { ok, RECRUITER, renderWithClient, testMe } from "../test-utils";
import { TodayArchive } from "./TodayArchive";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const thing = (n: number, day: string, more: Partial<TodayFinished> = {}): TodayFinished => ({
  key: `mention:note_${String(n)}`, kind: "mention", label: "You were mentioned", title: [{ text: "Mei Tan", strong: true }, { text: ` tagged you in a note on Dana Lim ${String(n)}`, strong: false }],
  how: "done", doneAt: `${day}T06:31:00Z`, day, href: "#/candidates/cand_dana", gone: false, canPutBack: false, ...more,
});
const ITEMS = [
  thing(1, "2026-12-23", { canPutBack: true }),
  thing(2, "2026-12-23", { key: "lead_follow_up:lead_1", kind: "lead_follow_up", label: "Follow up", how: "sent", title: [{ text: "Follow-up on Accountant · Northwind Trading", strong: false }], href: "#/leads?lead=lead_1" }),
  thing(3, "2026-12-22", { key: "new_applicant:app_1", kind: "new_applicant", label: "New applicant", how: "not_a_fit", title: [{ text: "Arif Rahman", strong: true }, { text: " applied for Accountant", strong: false }] }),
  thing(4, "2026-12-18", { title: [{ text: "A note no longer in HyPlug", strong: false }], href: undefined, gone: true }),
];

/** The Archive from a server that keeps two pages of what was done. */
function serve(items: TodayFinished[], perPage = 50) {
  let kept = [...items];
  const get = vi.spyOn(api, "GET").mockImplementation(((path: string, init?: { params?: { query?: { cursor?: string } } }) => {
    if (path === "/v1/me") return Promise.resolve(ok(testMe([...RECRUITER, "today:read"])));
    const from = Number(init?.params?.query?.cursor ?? 0);
    const count = new Map<string, number>();
    for (const it of kept) count.set(it.day, (count.get(it.day) ?? 0) + 1);
    const page: Schemas["TodayArchive"] = { items: kept.slice(from, from + perPage), total: kept.length, keptDays: 30, today: "2026-12-23",
      days: [...count].map(([day, n]) => ({ day, count: n })), nextCursor: from + perPage < kept.length ? String(from + perPage) : null };
    return Promise.resolve(ok(page));
  }) as never);
  const del = vi.spyOn(api, "DELETE").mockImplementation(((_path: string, init: { params: { query: { key: string } } }) => {
    kept = kept.filter((it) => it.key !== init.params.query.key);
    return Promise.resolve({ data: undefined, error: undefined, response: new Response(null, { status: 204 }) });
  }) as never);
  return { get, del };
}

describe("the Today list's Archive", () => {
  it("lists what was done by day with how many, each with its tag, when, its own word and a link to its record", async () => {
    serve(ITEMS);
    renderWithClient(<TodayArchive />);
    const today = await screen.findByRole("region", { name: "Today" });
    expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Today 2 done", "Yesterday 1 done", "Fri 18 Dec 1 done"]);
    expect(screen.getByText(/^What you finished from your Today list\. Done items are kept for 30 days\.$/)).toBeTruthy();
    const [mention, lead] = within(today).getAllByRole("listitem");
    await waitFor(() => { expect(mention?.textContent).toContain("2:31 PM"); }); // the agency's clock
    expect(within(mention as HTMLElement).getByText("You were mentioned").className).toBe("td-kind k-you");
    expect(within(mention as HTMLElement).getByRole("link").getAttribute("href")).toBe("#/candidates/cand_dana");
    expect(lead?.textContent).toContain("Sent · 2:31 PM");
    expect(within(screen.getByRole("region", { name: "Yesterday" })).getByRole("listitem").textContent).toContain("Not a fit · 2:31 PM");
    const gone = within(screen.getByRole("region", { name: "Fri 18 Dec" })).getByRole("listitem");
    expect(gone.textContent).toContain("A note no longer in HyPlug");
    expect(within(gone).queryByRole("link")).toBeNull();
    expect(screen.getAllByRole("button", { name: /^Put back:/ }), "only where it can be").toHaveLength(1);
    expect(screen.getByRole("link", { name: "← Today" }).getAttribute("href")).toBe("#/");
  });

  it("Put back returns a row to Today: it leaves the Archive, and the page says so", async () => {
    const { del } = serve(ITEMS);
    renderWithClient(<TodayArchive />);
    fireEvent.click(await screen.findByRole("button", { name: /^Put back: Mei Tan tagged you/ }));
    await waitFor(() => { expect(del).toHaveBeenCalledWith("/v1/today/marks", { params: { query: { key: "mention:note_1" } } }); });
    expect((await screen.findByRole("status")).textContent).toBe("Back on your Today list: Mei Tan tagged you in a note on Dana Lim 1.");
    await waitFor(() => { expect(screen.getByRole("heading", { name: "Archive 3" })).toBeTruthy(); });
    expect(screen.queryByText(/Dana Lim 1$/)).toBeNull();
  });

  it("a double click on Put back returns one row, not the next that came up under the pointer", async () => {
    const { del } = serve(ITEMS.map((it) => ({ ...it, canPutBack: !it.gone })));
    renderWithClient(<TodayArchive />);
    const backs = () => screen.getAllByRole<HTMLButtonElement>("button", { name: /^Put back:/ });
    fireEvent.click((await screen.findAllByRole("button", { name: /^Put back:/ }))[0] as HTMLElement);
    await waitFor(() => { expect(backs()).toHaveLength(2); });
    await new Promise((r) => setTimeout(r, 250));
    fireEvent.click(backs()[0] as HTMLElement); // the second click, where the first was
    await new Promise((r) => setTimeout(r, 50));
    expect(del).toHaveBeenCalledTimes(1);
    await waitFor(() => { expect(backs()[0]?.disabled).toBe(false); });
  });

  it("shows a page at a time, a day going on over the next", async () => {
    const { get } = serve(ITEMS, 3);
    renderWithClient(<TodayArchive />);
    const more = await screen.findByRole("button", { name: "Show more (1 left)" });
    expect(screen.queryByRole("region", { name: "Fri 18 Dec" })).toBeNull();
    fireEvent.click(more);
    expect(await screen.findByRole("region", { name: "Fri 18 Dec" })).toBeTruthy();
    expect(get).toHaveBeenCalledWith("/v1/today/archive", { params: { query: { cursor: "3" } } });
    expect(screen.queryByRole("button", { name: /^Show more/ })).toBeNull();
  });

  it("says how it fills when nothing was done yet", async () => {
    serve([]);
    renderWithClient(<TodayArchive />);
    expect(await screen.findByText("Nothing here yet.")).toBeTruthy();
    expect(screen.getByText(/Done items are kept for 30 days/)).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Archive" })).toBeTruthy();
  });
});
