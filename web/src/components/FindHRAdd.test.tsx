// Company › Find HR: adding people as contacts makes each one once, even when a request is refused.
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import * as companion from "../companion";
import { failure, invalidField, ok, renderWithClient } from "../test-utils";
import { FindHR } from "./FindHR";
import { company, match, person, scan, serve, withDialogs } from "./findHRFixtures";

withDialogs();

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Find HR, adding contacts", () => {
  it("makes no contact when the free guess is refused, however often it is tried", async () => {
    vi.spyOn(companion, "useCompanion").mockReturnValue({ ready: true, version: "1.2.0" });
    const taken = person({ emailGuess: { email: "farah.aziz@majubank.my", pattern: "first.last", matches: 2, of: 2 },
      match: match({ kind: "same_name", contactId: "ct_2", name: "Farah Aziz", companyId: "comp_1", companyName: "Maju Bank Berhad", sameCompany: true, email: "farah.aziz@majubank.my" }) });
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/contacts/apollo"
      ? { state: "connected", accountName: "Recruiter", authorizationUrl: null } : { scan: { ...scan, people: [taken] } }))) as never);
    const refused = () => failure("CONTACT_DUPLICATE_EMAIL", "Another contact already has this email.", { existingContactId: "ct_2" }, 409);
    const post = vi.spyOn(api, "POST").mockImplementation(((path: string, init: { body: { email?: string } }) => Promise.resolve(path !== "/v1/contacts"
      ? ok({ state: "ready", confirmation: "a".repeat(64) }) : init.body.email ? refused() : ok({ id: "ct_9", version: 1 }))) as never);
    const patch = vi.spyOn(api, "PATCH").mockImplementation((() => Promise.resolve(refused())) as never);
    renderWithClient(<FindHR company={company} canCreate canUseApollo />);
    fireEvent.click(await screen.findByRole("button", { name: "Work email for Farah Aziz" }));
    fireEvent.click(await screen.findByRole("button", { name: "Add as contact with this email" }));
    expect(await screen.findByText("Another contact already has this email.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add as contact with this email" }));
    const contacts = () => (post.mock.calls as unknown as [string, { body: { email?: string } }][]).filter(([path]) => path === "/v1/contacts");
    await waitFor(() => { expect(contacts()).toHaveLength(2); });
    // The guess goes with the contact: refused, no contact is made without it.
    expect(contacts().map(([, init]) => init.body.email)).toEqual(["farah.aziz@majubank.my", "farah.aziz@majubank.my"]);
    expect(patch).not.toHaveBeenCalled();
  });

  it("keeps who was added when a later one fails, so adding again adds only the rest", async () => {
    serve();
    const post = vi.spyOn(api, "POST").mockImplementation(((_: string, init: { body: { linkedinUrl: string } }) => Promise.resolve(
      init.body.linkedinUrl.endsWith("/daniel") ? invalidField("lastName", "is required here") : ok({ id: "ct_9", version: 1 }))) as never);
    renderWithClient(<FindHR company={company} canCreate canUseApollo={false} />);
    fireEvent.click((await screen.findByText("Farah Aziz")).closest("tr") as HTMLElement);
    fireEvent.click(screen.getByText("Daniel Lee").closest("tr") as HTMLElement);
    const scans = vi.mocked(api.GET).mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Add 2 as contacts" }));
    expect(await screen.findByText("is required here", { exact: false })).toBeTruthy();
    // Farah was added: no longer chosen, and the scan is read again to show her contact.
    expect(screen.getByRole("button", { name: "Add 1 as contacts" })).toBeTruthy();
    await waitFor(() => { expect(vi.mocked(api.GET).mock.calls.length).toBeGreaterThan(scans); });
    const farah = () => (post.mock.calls as unknown as [string, { body: { linkedinUrl: string } }][]).filter(([, i]) => i.body.linkedinUrl.endsWith("/farah"));
    expect(farah()).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Add 1 as contacts" }));
    await waitFor(() => { expect(post.mock.calls.length).toBeGreaterThan(2); });
    expect(farah(), "never added twice").toHaveLength(1);
  });
});
