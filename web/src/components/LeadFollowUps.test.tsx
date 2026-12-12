import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { ok, renderWithClient, sentBody } from "../test-utils";
import { daysAfter, followUpCount, LeadFollowUps, LeadFollowUpsDue, sinceLine } from "./LeadFollowUps";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const lead: Schemas["JobLead"] = {
  id: "lead_1", version: 5, sourceId: null, sourceKind: null, companyName: "Maju Foods", companyId: "comp_1", companyLinkedinUrl: null,
  title: "Finance Manager", location: null, url: null, postedAt: null, firstSeenAt: "2026-12-01T00:00:00Z", lastSeenAt: "2026-12-01T00:00:00Z",
  closedAt: null, status: "contacted", notes: null, origin: "manual", portal: null, followUpOn: "2026-12-12", favorite: false, foundFor: [],
};
const due: Schemas["LeadFollowUpList"] = { day: "2026-12-12", items: [{
  lead, since: "2026-12-08T03:00:00Z", nudges: 0, people: 2,
  draft: { subject: "Following up: Finance Manager", body: "Hi,\n\nI am following up on my note about the Finance Manager role at Maju Foods." },
}] };
const contact = (id: string, fullName: string, email: string | null) => ({ id, fullName, email });

const mockAll = (list: Schemas["LeadFollowUpList"], contacts = [contact("cont_1", "Aisyah Tan", "aisyah@maju.example"), contact("cont_2", "Ravi Kumar", null)]) => {
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/contacts" ? { items: contacts, nextCursor: null } : list,
  ))) as never);
  const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ ...lead, status: "follow_up" }));
  const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok(lead));
  return { post, patch };
};

const manage = ["leads:read", "leads:manage", "contacts:read"] as const;

describe("lead follow-ups", () => {
  it("shows each follow-up due with its drafted note, to email to the company's contact, change, and mark sent", async () => {
    const { post, patch } = mockAll(due);
    renderWithClient(<LeadFollowUps permissions={[...manage]} />);
    const card = await screen.findByRole("listitem", { name: "Follow-up: Finance Manager at Maju Foods" });
    expect(within(card).getByText(/follow-up 1 of 3/)).toBeTruthy();
    const note = within(card).getByRole("textbox", { name: "Note" });
    expect((note as HTMLTextAreaElement).value).toContain("Finance Manager role at Maju Foods");
    fireEvent.change(note, { target: { value: "Hi Aisyah, any news on the Finance Manager role?" } });
    const email = await within(card).findByRole("link", { name: "Email Aisyah Tan" });
    expect(email.getAttribute("href"), "the note as changed, to the one contact with an email, the address as it is")
      .toBe("mailto:aisyah@maju.example?subject=Following%20up%3A%20Finance%20Manager&body=Hi%20Aisyah%2C%20any%20news%20on%20the%20Finance%20Manager%20role%3F");

    fireEvent.click(within(card).getByRole("button", { name: "Sent: Finance Manager at Maju Foods" }));
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(1); });
    expect(post.mock.calls[0]?.[0]).toBe("/v1/job-leads/{jobLeadId}/nudges");
    expect(sentBody(post)).toEqual({ version: 5 });
    fireEvent.click(within(card).getByRole("button", { name: "Later: Finance Manager at Maju Foods" }));
    await waitFor(() => { expect(patch).toHaveBeenCalledTimes(1); });
    expect(sentBody(patch)).toEqual({ version: 5, followUpOn: "2026-12-14" });
    fireEvent.click(within(card).getByRole("button", { name: "Stop following up: Finance Manager at Maju Foods" }));
    await waitFor(() => { expect(patch).toHaveBeenCalledTimes(2); });
    expect(sentBody(patch, 1)).toEqual({ version: 5, followUpOn: null });
  });

  it("says when there is nobody to email, and offers no actions to those who only read leads", async () => {
    mockAll(due, []);
    renderWithClient(<LeadFollowUps permissions={["leads:read", "contacts:read"]} />);
    const card = await screen.findByRole("listitem", { name: "Follow-up: Finance Manager at Maju Foods" });
    expect(await within(card).findByText("No contact with an email at this company yet.")).toBeTruthy();
    expect(within(card).getByRole("button", { name: "Copy" })).toBeTruthy();
    expect(within(card).queryByRole("button", { name: /Sent/ })).toBeNull();
  });

  it("shows nothing on Today when none is due, and says so on the dashboard", async () => {
    mockAll({ day: "2026-12-12", items: [] });
    renderWithClient(<><LeadFollowUps permissions={[...manage]} /><LeadFollowUpsDue /></>);
    expect(await screen.findByText("None due today.")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Follow-ups due" })).toBeNull();
  });

  it("lists them in short on the dashboard, opening Today", async () => {
    mockAll(due);
    renderWithClient(<LeadFollowUpsDue />);
    expect((await screen.findByRole("link", { name: "Send the follow-up (drafted for you)" })).getAttribute("href")).toBe("#/leads/today");
    expect(screen.getByText("Finance Manager")).toBeTruthy();
  });

  it("says when it could not copy the note (1.180.1)", async () => {
    mockAll(due);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: () => Promise.reject(new Error("denied")) } });
    renderWithClient(<LeadFollowUps permissions={[...manage]} />);
    const card = await screen.findByRole("listitem", { name: "Follow-up: Finance Manager at Maju Foods" });
    fireEvent.click(within(card).getByRole("button", { name: "Copy" }));
    expect((await within(card).findByRole("alert")).textContent).toBe("Could not copy: select the note and copy it.");
  });

  it("says which follow-up it is, past the three set too (1.180.1)", () => {
    expect(followUpCount(0)).toBe("follow-up 1 of 3");
    expect(followUpCount(2)).toBe("follow-up 3 of 3");
    expect(followUpCount(3)).toBe("follow-up 4");
  });

  it("says when the company was last written to", () => {
    const now = Date.parse("2026-12-12T08:00:00Z");
    expect(sinceLine(due.items[0] as Schemas["LeadFollowUp"], now)).toBe("Contacted 4 days ago");
    expect(sinceLine({ ...(due.items[0] as Schemas["LeadFollowUp"]), nudges: 1, since: "2026-12-11T09:00:00Z" }, now)).toBe("Last followed up yesterday");
    expect(daysAfter("2026-12-30", 2)).toBe("2027-01-01");
  });
});
