import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { ok, renderWithClient } from "../test-utils";
import { ApolloLookupDialog } from "./FindHRApollo";
import { ApolloEmailAction } from "./FindHRApolloRow";

type Lookup = Schemas["ApolloLookup"];
type LookupRequest = Schemas["ApolloLookupRequest"];
const person = { url: "https://www.linkedin.com/in/farah", name: "Farah Aziz", title: "Recruiter" } as Schemas["HrScanPerson"];
const confirmation = "a".repeat(64);

beforeAll(() => {
  if (typeof HTMLDialogElement.prototype.showModal !== "function") {
    Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value(this: HTMLDialogElement) { this.open = true; } });
    Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value(this: HTMLDialogElement) { this.open = false; } });
  }
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function serve(answer: (body: LookupRequest, call: number) => Lookup) {
  let calls = 0;
  return vi.spyOn(api, "POST").mockImplementation(((_path: string, init: { body: LookupRequest }) =>
    Promise.resolve(ok(answer(init.body, ++calls)))) as never);
}

function open(who: Schemas["HrScanPerson"] = person, onUnlock = vi.fn()) {
  renderWithClient(<ApolloLookupDialog companyId="comp_1" companyName="Maju Bank" person={who} onClose={vi.fn()} openConnection={vi.fn()} onUnlock={onUnlock} />);
}

describe("Apollo work email", () => {
  it("offers a fresh confirmation when a status check finds the lookup never reached Apollo", async () => {
    const post = serve((body) => body.action === "check" ? { state: "cancelled", reason: "retryable_limit" }
      : body.action === "preview" && post.mock.calls.length > 2 ? { state: "cancelled", reason: "retryable_limit", confirmation }
        : { state: "unconfirmed" });
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Check lookup status" }));
    expect(await screen.findByRole("button", { name: "Confirm credit use" })).toBeTruthy();
  });

  it("says which refusal Apollo gave when it limits a lookup", async () => {
    serve(() => ({ state: "limited", reason: "plan_not_allowed" }));
    open();
    expect(await screen.findByText(/its plan may not allow email lookups through other apps/)).toBeTruthy();
    expect(screen.queryByText(/Check your plan, credits, and account activity/)).toBeNull();
    cleanup();
    serve(() => ({ state: "limited" })); // an older broker gives no reason
    open();
    expect(await screen.findByText(/Check your plan, credits, and account activity/)).toBeTruthy();
  });

  it("saves a found work email to the person's contact", async () => {
    const post = serve((body) => body.action === "save"
      ? { state: "existing", email: "farah@maju.example" }
      : { state: "found", email: "farah@maju.example", emailStatus: "verified" });
    open();
    // Unlocked: plainly so, in green, before it is saved.
    expect((await screen.findByText("Email unlocked")).closest(".hr-apollo-box")?.className).toContain("done");
    fireEvent.click(await screen.findByRole("button", { name: "Save to contact" }));
    expect(await screen.findByText("Saved to their contact")).toBeTruthy();
    expect(screen.queryByText("Already in HyPlug. No Apollo credit used."), "saved just now, not found in HyPlug").toBeNull();
    expect(post.mock.calls.some((c) => (c[1] as { body: LookupRequest }).body.action === "save")).toBe(true);
    expect(screen.queryByRole("button", { name: "Save to contact" })).toBeNull();
  });

  it("asks before replacing an email the contact already has", async () => {
    const post = serve((body) => body.action === "save" && !body.replace
      ? { state: "found", email: "farah@maju.example", emailStatus: "verified", contactEmail: "farah.aziz@gmail.com" }
      : body.action === "save" ? { state: "existing", email: "farah@maju.example" }
        : { state: "found", email: "farah@maju.example", emailStatus: "verified" });
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Save to contact" }));
    expect(await screen.findByText(/Replace it with farah@maju.example\?/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Keep farah.aziz@gmail.com" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Replace" }));
    expect(await screen.findByText("Saved to their contact")).toBeTruthy();
    const replaced = post.mock.calls.map((c) => (c[1] as { body: LookupRequest }).body).find((b) => b.replace);
    expect(replaced?.replace).toBe("farah.aziz@gmail.com");
  });

  it("keeps checking a lookup confirmed after the dialog has been open a while", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let state: Lookup["state"] = "ready";
    const post = serve((body) => {
      if (body.action === "unlock") state = "queued";
      return state === "ready" ? { state, confirmation } : { state };
    });
    open();
    const confirm = await screen.findByRole("button", { name: "Confirm credit use" });
    await act(async () => { await vi.advanceTimersByTimeAsync(80_000); }); // read, thought it over
    fireEvent.click(confirm);
    await screen.findByText(/Queued/);
    const before = post.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(3_000); });
    await waitFor(() => { expect(post.mock.calls.length).toBeGreaterThan(before); });
    expect(screen.queryByRole("button", { name: "Refresh status" })).toBeNull();
  });

  it("shows the lookup going, with the seconds, and tells the row it was sent", async () => {
    let state: Lookup["state"] = "ready";
    serve((body) => {
      if (body.action === "unlock") state = "sending";
      return state === "ready" ? { state, confirmation } : { state };
    });
    const onUnlock = vi.fn();
    open(person, onUnlock);
    fireEvent.click(await screen.findByRole("button", { name: "Confirm credit use" }));
    const going = await screen.findByText("Apollo is looking up their work email…");
    const box = going.closest(".hr-apollo-box") as HTMLElement;
    expect(box.getAttribute("role")).toBe("status");
    expect(box.querySelector(".hr-apollo-spinner")).toBeTruthy();
    expect(box.textContent).toMatch(/\d+s/);
    expect(box.textContent).toContain("their row shows when it is done");
    expect(onUnlock).toHaveBeenCalledWith(true); // sent from here: the row watches it afresh
    expect(screen.queryByRole("button", { name: "Confirm credit use" })).toBeNull();
  });

  it("says who in HyPlug may be them, with their email, before a credit is used", async () => {
    serve(() => ({ state: "ready", confirmation }));
    open({ ...person, match: { kind: "similar_name", contactId: "ct_2", name: "Nur Farah binti Aziz", title: null, companyId: "comp_9",
      companyName: "Contoh Holdings", sameCompany: false, email: "farah@contoh.example", emailCheckStatus: "valid", emailPersonal: false, left: true, more: 1 } });
    const note = await screen.findByRole("note", { name: "May be in HyPlug already" });
    expect(note.textContent).toContain("May be in HyPlug already (similar name)");
    expect(note.textContent).toContain("at Contoh Holdings");
    expect(note.textContent).toContain("left");
    expect(note.textContent).toContain("1 more contact may be them");
    expect(note.textContent).toContain("Check them before using a credit.");
    expect(screen.getByRole("link", { name: "Nur Farah binti Aziz" }).getAttribute("href")).toBe("#/contacts/ct_2");
    expect(screen.getByRole("button", { name: "farah@contoh.example: copy email" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Unlock anyway (uses a credit)" })).toBeTruthy();
    cleanup();
    serve(() => ({ state: "ready", confirmation }));
    open(); // no one like them in HyPlug
    expect(await screen.findByRole("button", { name: "Confirm credit use" })).toBeTruthy();
    expect(screen.queryByRole("note")).toBeNull();
  });

  it("tells the row about a lookup still going when the window is opened on it again", async () => {
    serve(() => ({ state: "queued" }));
    const onUnlock = vi.fn();
    open(person, onUnlock);
    await screen.findByText("Queued for Apollo…");
    expect(onUnlock).toHaveBeenCalledWith(false); // found going, not sent from here
  });
});

describe("a Find HR row's work email button", () => {
  it("turns again for a lookup sent again after the last one's watch ran out", async () => {
    serve(() => ({ state: "queued" }));
    const props = { companyId: "comp_1", person, onOpen: vi.fn() };
    const { rerender } = renderWithClient(<ApolloEmailAction {...props} sentAt={Date.now() - 4 * 60_000} />);
    const button = await screen.findByRole("button", { name: "Work email for Farah Aziz" });
    await waitFor(() => { expect(button.getAttribute("data-tip")).toBe("Find their work email"); }); // watched long enough
    rerender(<ApolloEmailAction {...props} sentAt={Date.now()} />);
    await waitFor(() => { expect(screen.getByRole("button", { name: "Work email for Farah Aziz" }).getAttribute("aria-busy")).toBe("true"); });
  });

  it("is amber only when someone else in HyPlug may be them, or has an email for them", () => {
    const own = { kind: "profile", contactId: "ct_1", name: "Farah Aziz", title: null, companyId: "comp_1", companyName: "Maju Bank",
      sameCompany: true, email: null, emailCheckStatus: null, emailPersonal: false, left: false, more: 0 } as const;
    renderWithClient(<ApolloEmailAction companyId="comp_1" person={{ ...person, match: own }} sentAt={undefined} onOpen={vi.fn()} />);
    expect(screen.getByRole("button").className, "their own contact here, no email yet: nothing to look at first").not.toContain("maybe");
    cleanup();
    renderWithClient(<ApolloEmailAction companyId="comp_1" person={{ ...person, match: { ...own, email: "farah@gmail.com", emailPersonal: true } }}
      sentAt={undefined} onOpen={vi.fn()} />);
    expect(screen.getByRole("button").className, "a personal address is worth a look").toContain("maybe");
    cleanup();
    renderWithClient(<ApolloEmailAction companyId="comp_1" person={{ ...person, match: { ...own, kind: "same_name", contactId: "ct_7" } }}
      sentAt={undefined} onOpen={vi.fn()} />);
    expect(screen.getByRole("button").className).toContain("maybe");
  });
});
