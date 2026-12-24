import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { focusManager } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Permission, type Schemas } from "../api/client";
import { failure, ok, RECRUITER, renderWithClient, sentBody, testMe } from "../test-utils";
import { ApplicationOffers, OfferForm, OfferItem } from "./Offers";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const me = testMe(RECRUITER); // usr_01jbz6w0m0k8q9x2r3s4t5v6w7
const offer = (over: Partial<Schemas["Offer"]> = {}): Schemas["Offer"] => ({
  id: "ofr_1", version: 2, applicationId: "appl_1", candidateId: "cand_1", candidateName: "Siti Aisyah", jobId: "jo_1",
  jobTitle: "Accountant", companyName: "Contoh Berhad", status: "draft", salary: { amount: "9000.00", currency: "MYR", period: "month" },
  startDate: "2026-12-01", expiresOn: "2026-11-15", terms: "Medical", requestedBy: null, requestedByName: null,
  decidedBy: null, decidedByName: null, decidedAt: null, decisionNote: null, sentAt: null, answeredAt: null,
  restrictedFields: [], createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z",
  ...over,
});
const reads = (items: Schemas["Offer"][]) =>
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/me" ? me : { items }))) as never);

const manage = ["offers:read", "offers:manage", "offers.salary:read", "offers.salary:update"] as const;

describe("offers", () => {
  it("asks for the salaries only where it shows them (each such list is counted as a salary shown)", async () => {
    const get = reads([offer({ status: "pending_approval", requestedBy: "usr_rec" })]);
    renderWithClient(<ApplicationOffers applicationId="appl_1" stage="offer" permissions={[...manage]} />);
    await waitFor(() => { expect(screen.getAllByText(/MYR 9,000.00 a month/)).toHaveLength(1); });
    const queries = get.mock.calls.map((c) => c as unknown[]).filter((c) => c[0] === "/v1/offers").map((c) => c[1]);
    expect(queries).toContainEqual({ params: { query: { applicationId: "appl_1", includeSalary: true } } });
    // Back to the window: not read again (each read with salaries is counted as shown).
    const before = get.mock.calls.filter((c) => c[0] === "/v1/offers").length;
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    await new Promise((r) => setTimeout(r, 50));
    expect(get.mock.calls.filter((c) => c[0] === "/v1/offers")).toHaveLength(before);
    focusManager.setFocused(undefined);
  });

  it("saves a new offer with its salary; there is nothing to remove yet", async () => {
    reads([]);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(offer()));
    renderWithClient(<ApplicationOffers applicationId="appl_1" stage="interview" permissions={[...manage]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Make offer" }));
    fireEvent.change(screen.getByLabelText("Salary"), { target: { value: "9,000" } });
    fireEvent.change(screen.getByLabelText("Start date"), { target: { value: "2026-12-01" } });
    expect(screen.queryByRole("button", { name: "Remove offer" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save offer" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(sentBody(post)).toEqual({ startDate: "2026-12-01", salary: { amount: "9000", currency: "MYR", period: "month" } });
  });

  it("is the figure alone: no Mark as sent, no Withdraw and no Draft, whoever looks", () => {
    reads([]);
    for (const status of ["draft", "pending_approval", "approved", "sent"] as const) {
      for (const more of [[], ["offers:approve"]] as const) {
        renderWithClient(<OfferItem offer={offer({ status })} permissions={[...manage, ...more]} />);
        const card = screen.getByRole("article", { name: "Offer to Siti Aisyah" });
        expect(card.textContent).not.toMatch(/Mark as sent|Withdraw|Draft/);
        expect(screen.getByRole("button", { name: "Edit offer" }), status).toBeTruthy();
        expect(card.querySelector(".badge")?.textContent, status).toBe({ draft: undefined, pending_approval: "Waiting for approval", approved: "Approved", sent: "Sent" }[status]);
        cleanup();
      }
    }
    for (const status of ["accepted", "declined", "withdrawn"] as const) {
      renderWithClient(<OfferItem offer={offer({ status })} permissions={[...manage, "offers:approve"]} />);
      expect(screen.queryAllByRole("button"), status).toHaveLength(0);
      cleanup();
    }
  });

  it("changes an offer marked as sent before, or takes its answer", async () => {
    reads([]);
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok(offer()));
    renderWithClient(<OfferItem offer={offer({ status: "sent", sentAt: "2026-11-02T00:00:00Z" })} permissions={[...manage]} />);
    expect(screen.getByRole("button", { name: "Accepted" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Declined" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Edit offer" }));
    expect(screen.getByText("Once changed, the offer is no longer marked as sent.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Salary"), { target: { value: "9,500" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(patch).toHaveBeenCalled(); });
    expect(sentBody(patch)).toMatchObject({ version: 2, salary: { amount: "9500", currency: "MYR", period: "month" } });
    await screen.findByRole("article");
  });

  it("says what a change takes away, and to ask again only to who must", () => {
    reads([]);
    const said = (status: Schemas["OfferStatus"], ...more: Permission[]) => {
      renderWithClient(<OfferForm applicationId="appl_1" offer={offer({ status })} permissions={[...manage, ...more]} onDone={vi.fn()} />);
      const text = document.querySelector(".warning")?.textContent;
      cleanup();
      return text;
    };
    expect(said("draft")).toBeUndefined();
    expect(said("pending_approval")).toBe("Once changed, the offer is no longer waiting for approval: ask for approval again.");
    expect(said("approved")).toBe("Once changed, the offer is no longer approved: ask for approval again.");
    expect(said("approved", "offers:approve")).toBe("Once changed, the offer is no longer approved.");
  });

  it("removes an offer from its form, once asked, and Make offer is there again", async () => {
    let items = [offer()];
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/me" ? me : { items }))) as never);
    const post = vi.spyOn(api, "POST").mockImplementation((() => { items = [offer({ status: "withdrawn" })]; return Promise.resolve(ok(items[0])); }) as never);
    const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
    renderWithClient(<ApplicationOffers applicationId="appl_1" stage="offer" permissions={[...manage]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit offer" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove offer" }));
    expect(ask).toHaveBeenCalledExactlyOnceWith("Remove the offer to Siti Aisyah for Accountant? Their stage on the job stays as it is.");
    expect(post, "not when they say no").not.toHaveBeenCalled();
    ask.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Remove offer" }));
    expect(await screen.findByRole("button", { name: "Make offer" })).toBeTruthy();
    expect(sentBody(post)).toEqual({ version: 2, step: "withdraw" });
    expect(screen.queryByRole("form")).toBeNull();
    expect(screen.queryByText(/MYR 9,000.00/)).toBeNull();
  });

  it("after a teammate's change, their version is read: Remove and Save work on it, and one they removed is gone", async () => {
    const theirs = offer({ version: 3, terms: "Medical and dental" });
    let items = [offer()];
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/me" ? me : { items }))) as never);
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const stale = failure("CONFLICT_STALE_VERSION", "This offer was changed by someone else. Reload it and try again.", undefined, 409);
    const post = vi.spyOn(api, "POST").mockImplementation((() => { items = [theirs]; return Promise.resolve(stale); }) as never);
    const patch = vi.spyOn(api, "PATCH").mockImplementation((() => { items = [offer({ version: 4, status: "withdrawn" })]; return Promise.resolve(stale); }) as never);
    renderWithClient(<ApplicationOffers applicationId="appl_1" stage="offer" permissions={[...manage]} />);
    const edit = async () => { fireEvent.click(await screen.findByRole("button", { name: "Edit offer" })); };
    const reload = async () => { fireEvent.click(await screen.findByRole("button", { name: /Reload their version/ })); };
    await edit();
    fireEvent.click(screen.getByRole("button", { name: "Remove offer" }));
    await reload();
    expect(await screen.findByText("Medical and dental"), "the card shows their terms").toBeTruthy();
    await edit();
    fireEvent.click(screen.getByRole("button", { name: "Remove offer" }));
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(2); });
    expect(sentBody(post, 1), "on their version").toEqual({ version: 3, step: "withdraw" });
    await screen.findByRole("button", { name: /Reload their version/ });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(sentBody(patch)).toMatchObject({ version: 3 }); });
    await reload(); // they removed it meanwhile
    expect(await screen.findByRole("button", { name: "Make offer" })).toBeTruthy();
    expect(screen.queryByText(/MYR 9,000.00/)).toBeNull();
  });

  it("recruiters ask for approval", async () => {
    reads([]);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(offer({ status: "pending_approval" })));
    renderWithClient(<OfferItem offer={offer()} permissions={[...manage]} />);
    expect(screen.getByText(/MYR 9,000.00 a month/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Edit offer" }).textContent, "a pencil, not the word").toBe("");
    expect(screen.getByRole("button", { name: "Ask for approval" }).className).toBe("doc-btn");
    fireEvent.click(screen.getByRole("button", { name: "Ask for approval" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(sentBody(post)).toEqual({ version: 2, step: "request_approval" });
  });

  it("an approver approves someone else's request, with a note", async () => {
    reads([]);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(offer({ status: "approved" })));
    renderWithClient(<OfferItem offer={offer({ status: "pending_approval", requestedBy: "usr_rec", requestedByName: "Aina" })} permissions={["offers:read", "offers:approve", "offers.salary:read"]} />);
    expect(screen.getByText("Approval asked by Aina.")).toBeTruthy();
    fireEvent.change(await screen.findByLabelText("Note"), { target: { value: "Within band" } });
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(sentBody(post)).toEqual({ version: 2, approve: true, note: "Within band" });
    expect(screen.queryByRole("button", { name: "Edit offer" })).toBeNull(); // approvers who cannot manage only decide
  });

  it("does not offer a decision on your own request", async () => {
    reads([]);
    renderWithClient(<OfferItem offer={offer({ status: "pending_approval", requestedBy: me.user.id })} permissions={["offers:read", "offers:approve"]} />);
    await waitFor(() => { expect(screen.queryByRole("button", { name: "Approve" })).toBeNull(); });
  });
});
