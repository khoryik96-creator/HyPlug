import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { ok, renderWithClient, sentBody } from "../test-utils";
import { LeadInbox } from "./LeadInbox";
import { morningLine } from "./LeadMorning";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const lead = (id: string, companyName: string, title: string): Schemas["JobLead"] => ({
  id, version: 2, sourceId: null, sourceKind: null, companyName, companyId: null, companyLinkedinUrl: null, title, location: "Kuala Lumpur",
  url: `https://my.jobstreet.com/job/${id}`, postedAt: null, firstSeenAt: "2026-12-12T00:00:00Z", lastSeenAt: "2026-12-12T00:00:00Z", closedAt: null,
  status: "new", notes: null, origin: "web", portal: "jobstreet", followUpOn: null, favorite: false, foundFor: [],
});
const morning = (m: Partial<Schemas["LeadMorning"]> = {}): Schemas["LeadMorning"] => ({
  enabled: false, region: "Malaysia", state: "off", titles: [], found: 0, added: 0, note: null, ...m,
});
const inbox = (m: Partial<Schemas["LeadMorning"]> = {}): Schemas["LeadInbox"] => ({
  day: "2026-12-12", more: 4, atLeast: false, morning: morning(m), items: [
    { lead: lead("lead_1", "Maju Foods", "Finance Manager"), why: ["A client", "Posted today"], people: 2 },
    { lead: lead("lead_2", "Kenanga Analytics", "Data Engineer"), why: ["Hiring 3 roles"], people: 0 },
  ],
});
const people: Schemas["LeadPeopleList"] = { items: [
  { leadId: "lead_1", finding: false, people: [{ candidateId: "cand_1", name: "Aina Rahman", currentTitle: "Accountant" },
    { candidateId: "cand_2", name: "Daniel Lim", currentTitle: null }] },
  { leadId: "lead_2", finding: false, people: [] },
] };

const mockAll = (data: Schemas["LeadInbox"]) => {
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/job-leads/follow-ups" ? { day: "2026-12-12", items: [] } : data,
  ))) as never);
  const post = vi.spyOn(api, "POST").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/job-leads/people" ? people : morning({ enabled: true, state: "queued", titles: ["Finance Manager"] }),
  ))) as never);
  const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok(lead("lead_1", "Maju Foods", "Finance Manager")));
  const put = vi.spyOn(api, "PUT").mockResolvedValue(ok(morning({ enabled: true, state: "due" })));
  return { post, patch, put };
};

const manage = ["leads:read", "leads:manage", "candidates:read"] as const;

describe("Leads › Today", () => {
  it("lists today's leads best first, each with why now and its candidates, to act on at once", async () => {
    const { patch } = mockAll(inbox());
    renderWithClient(<LeadInbox permissions={[...manage]} candidateId="" />);
    const list = await screen.findByRole("list", { name: "Today's leads" });
    const cards = within(list).getAllByRole("listitem", { name: /at/ });
    const [first, second] = [cards[0] as HTMLElement, cards[1] as HTMLElement];
    expect(cards.map((c) => c.getAttribute("aria-label"))).toEqual(["Finance Manager at Maju Foods", "Data Engineer at Kenanga Analytics"]);
    expect(screen.getByText("6 fresh leads nobody has looked at yet: the best 2 first. A lead leaves Today once it has a status, closes, or is over a week old.")).toBeTruthy();
    expect(within(screen.getByRole("list", { name: "Why now: Finance Manager at Maju Foods" })).getAllByRole("listitem").map((li) => li.textContent))
      .toEqual(["A client", "Posted today"]);
    expect(await screen.findByRole("button", { name: /2 of your candidates fit: Aina Rahman, Daniel Lim/ })).toBeTruthy();
    expect(within(second).queryByRole("button", { name: /candidates fit/ }), "none fit").toBeNull();
    expect(within(first).getByRole("link", { name: "Finance Manager" }).getAttribute("href")).toBe("#/leads?lead=lead_1");

    fireEvent.click(screen.getByRole("button", { name: "To contact: Finance Manager at Maju Foods" }));
    await waitFor(() => { expect(patch).toHaveBeenCalledTimes(1); });
    expect(sentBody(patch)).toEqual({ version: 2, status: "to_contact" });
    fireEvent.click(screen.getByRole("button", { name: "Not for us: Data Engineer at Kenanga Analytics" }));
    await waitFor(() => { expect(patch).toHaveBeenCalledTimes(2); });
    expect(sentBody(patch, 1)).toEqual({ version: 2, status: "ignored" });
  });

  it("says at least how many when there are more fresh leads than are weighed (1.180.1)", async () => {
    mockAll({ ...inbox(), more: 290, atLeast: true });
    renderWithClient(<LeadInbox permissions={[...manage]} candidateId="" />);
    expect(await screen.findByText(/^292\+ fresh leads nobody has looked at yet/)).toBeTruthy();
  });

  it("offers no actions or candidates to those who only read leads", async () => {
    mockAll(inbox());
    renderWithClient(<LeadInbox permissions={["leads:read"]} candidateId="" />);
    await screen.findByRole("list", { name: "Today's leads" });
    expect(screen.queryByRole("button", { name: /To contact/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /candidates fit/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Turn on" })).toBeNull();
  });

  it("starts the morning search by itself when it is due, once, for those who manage leads", async () => {
    const { post } = mockAll(inbox({ enabled: true, state: "due", titles: ["Finance Manager"] }));
    renderWithClient(<LeadInbox permissions={[...manage]} candidateId="" />);
    await waitFor(() => { expect(post.mock.calls.filter((c) => c[0] === "/v1/job-leads/inbox/morning-search")).toHaveLength(1); });
    cleanup();
    vi.restoreAllMocks();
    const reader = mockAll(inbox({ enabled: true, state: "due", titles: ["Finance Manager"] }));
    renderWithClient(<LeadInbox permissions={["leads:read"]} candidateId="" />);
    expect(await screen.findByText("Searching JobStreet in Malaysia for Finance Manager starts now.")).toBeTruthy();
    expect(reader.post.mock.calls.filter((c) => c[0] === "/v1/job-leads/inbox/morning-search"), "only those who manage leads start it").toHaveLength(0);
  });

  it("turns the morning search on, saying where it looks", async () => {
    const { put } = mockAll(inbox());
    renderWithClient(<LeadInbox permissions={[...manage]} candidateId="" />);
    expect(await screen.findByText("The morning search is off.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Turn on" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Where" }), { target: { value: "Singapore" } });
    fireEvent.click(within(screen.getByRole("region", { name: "Morning search" })).getAllByRole("button", { name: "Turn on" })[0] as HTMLElement);
    await waitFor(() => { expect(put).toHaveBeenCalledTimes(1); });
    expect(sentBody(put)).toEqual({ enabled: true, region: "Singapore" });
  });

  it("says how today's morning search stands", () => {
    expect(morningLine(morning({ state: "done", region: "Kuala Lumpur", titles: ["Finance Manager", "Data Engineer"], found: 5, added: 3 })))
      .toBe("This morning's search of JobStreet in Kuala Lumpur for Finance Manager, Data Engineer found 5 ads (3 new).");
    expect(morningLine(morning({ state: "done", titles: ["Clerk"], found: 1, added: 0 }))).toBe("This morning's search of JobStreet in Malaysia for Clerk found 1 ad (none new).");
    expect(morningLine(morning({ state: "unavailable", note: "There are no open jobs to search JobStreet for." }))).toBe("There are no open jobs to search JobStreet for.");
    expect(morningLine(morning({ state: "failed", note: "The key was refused." }))).toBe("This morning's search did not finish: The key was refused.");
  });
});
