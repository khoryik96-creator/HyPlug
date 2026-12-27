import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Contact } from "../api/client";
import * as companion from "../companion";
import { failure, ok, renderWithClient, sentBody, testFieldSettings } from "../test-utils";
import { ContactForm } from "./ContactForm";
import { afterContactAdded } from "./contactLinkedin";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const page = "https://www.linkedin.com/company/maju-bank/";
function serve() {
  vi.spyOn(companion, "useCompanion").mockReturnValue({ ready: true, version: "1.3.0" });
  return vi.spyOn(api, "GET").mockImplementation(((path: string, init?: { params?: { query?: { q?: string } } }) => {
    if (path === "/v1/settings/fields") return Promise.resolve(ok(testFieldSettings()));
    if (path === "/v1/companies") return Promise.resolve(ok({ items: [
      { id: "comp_2", name: "Maju Group", city: null, linkedinUrl: null },
      { id: "comp_1", name: "Maju Bank Berhad", city: "Kuala Lumpur", linkedinUrl: "linkedin.com/company/maju-bank" },
    ], nextCursor: null }));
    if (path === "/v1/contacts") return Promise.resolve(ok({ items: init?.params?.query?.q === "aisha@majubank.my"
      ? [{ id: "ct_7", fullName: "Aisha Rahman", companyName: "Maju Bank Berhad", email: "Aisha@MajuBank.my" }] : [], nextCursor: null }));
    return Promise.resolve(ok({}));
  }) as never);
}

describe("a new contact from LinkedIn", () => {
  it("without the companion, only guesses the email: no LinkedIn check is started", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok({ suggestion: null }));
    const post = vi.spyOn(api, "POST");
    const call = vi.spyOn(companion, "companionCall");
    await afterContactAdded({ id: "ct_9", version: 1, email: null, linkedinUrl: "https://www.linkedin.com/in/farah-aziz" } as Contact, false);
    expect(post).not.toHaveBeenCalled();
    expect(call).not.toHaveBeenCalled();
  });

  it("opened at a company: takes their role there, and says when LinkedIn has them elsewhere", async () => {
    const get = serve();
    get.mockImplementation(((path: string) => Promise.resolve(path === "/v1/settings/fields" ? ok(testFieldSettings())
      : ok({ id: "comp_1", linkedinUrl: "https://www.linkedin.com/company/other-co/" }))) as never);
    vi.spyOn(companion, "companionCall").mockResolvedValue({ url: "https://www.linkedin.com/in/farah-aziz", name: "Farah Aziz", roles: [
      { company_url: page, company_name: "Maju Bank", title: "Head of Talent Acquisition", since: "2023-03" },
    ] });
    renderWithClient(<ContactForm contact={null} company={{ id: "comp_1", name: "Other Co" }} onDone={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("LinkedIn profile"), { target: { value: "linkedin.com/in/farah-aziz" } });
    expect(await screen.findByText(/Not at Other Co on LinkedIn now/)).toBeTruthy();
  });

  it("opened at a company HyPlug cannot look up just now: what LinkedIn gave is filled in all the same", async () => {
    serve().mockImplementation(((path: string) => Promise.resolve(path === "/v1/settings/fields" ? ok(testFieldSettings())
      : path === "/v1/companies/{companyId}" ? failure("INTERNAL", "Something went wrong.", {}, 500) : ok({ items: [], nextCursor: null }))) as never);
    vi.spyOn(companion, "companionCall").mockResolvedValue({ url: "https://www.linkedin.com/in/farah-aziz", name: "Farah Aziz", roles: [
      { company_url: page, company_name: "Maju Bank", title: "Head of Talent Acquisition", since: "2023-03" },
    ] });
    renderWithClient(<ContactForm contact={null} company={{ id: "comp_1", name: "Maju Bank Berhad" }} onDone={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("LinkedIn profile"), { target: { value: "linkedin.com/in/farah-aziz" } });
    expect((await screen.findByRole("status")).textContent).toContain("Head of Talent Acquisition at Maju Bank");
    expect([screen.getByLabelText<HTMLInputElement>("First name").value, screen.getByLabelText<HTMLInputElement>("Job title").value]).toEqual(["Farah", "Head of Talent Acquisition"]);
    expect(screen.queryByRole("button", { name: "Fill it in by hand" }), "LinkedIn did not fail").toBeNull();
  });

  it("fills in their name and title from the profile, and offers their company, the same LinkedIn page first", async () => {
    serve();
    vi.spyOn(companion, "companionCall").mockResolvedValue({ url: "https://www.linkedin.com/in/farah-aziz", name: "Farah binti Aziz",
      roles: [{ company_url: page, company_name: "Maju Bank", title: "Head of Talent Acquisition", since: "2023-03" }] });
    renderWithClient(<ContactForm contact={null} onDone={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("LinkedIn profile"), { target: { value: "linkedin.com/in/farah-aziz/" } });
    expect((await screen.findByRole("status")).textContent).toContain("Head of Talent Acquisition at Maju Bank since Mar 2023");
    expect(screen.getByLabelText<HTMLInputElement>("First name").value).toBe("Farah binti");
    expect(screen.getByLabelText<HTMLInputElement>("Last name").value).toBe("Aziz");
    expect(screen.getByLabelText<HTMLInputElement>("Job title").value).toBe("Head of Talent Acquisition");
    const offered = await screen.findAllByRole("button", { name: /Maju/ });
    expect(offered.map((b) => b.textContent)).toEqual(["Maju Bank Berhad (same LinkedIn page)", "Maju Group"]);
    fireEvent.click(offered[0] as HTMLElement);
    await waitFor(() => { expect(screen.queryByRole("button", { name: "Maju Group" })).toBeNull(); }); // chosen
  });

  it("reads a new contact's profile by itself, once, with no button to click", async () => {
    serve();
    const call = vi.spyOn(companion, "companionCall").mockResolvedValue({ url: "https://www.linkedin.com/in/farah-aziz", name: "Farah Aziz", roles: [] });
    renderWithClient(<ContactForm contact={null} onDone={vi.fn()} />);
    expect(screen.queryByRole("button", { name: /from LinkedIn/ })).toBeNull();
    fireEvent.change(screen.getByLabelText("LinkedIn profile"), { target: { value: "linkedin.com/in/farah-aziz" } });
    expect(await screen.findByText("LinkedIn shows no current role.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("LinkedIn profile"), { target: { value: "https://www.linkedin.com/in/farah-aziz/" } });
    await new Promise((r) => { setTimeout(r, 700); });
    expect(call, "the same profile, not read again").toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText<HTMLInputElement>("First name").value).toBe("Farah");
  });

  it("a role LinkedIn shows and the companion could not read for sure: said so, never as none", async () => {
    serve();
    vi.spyOn(companion, "companionCall").mockResolvedValue({ url: "https://www.linkedin.com/in/farah-aziz", name: "Farah Aziz", roles: [], roles_unread: true });
    renderWithClient(<ContactForm contact={null} onDone={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("LinkedIn profile"), { target: { value: "linkedin.com/in/farah-aziz" } });
    expect(await screen.findByText(/shows a current role, but HyPlug could not read it for sure/)).toBeTruthy();
    expect(screen.queryByText("LinkedIn shows no current role.")).toBeNull();
    expect(screen.getByLabelText<HTMLInputElement>("First name").value).toBe("Farah");
  });

  it("a contact in HyPlug: Update from LinkedIn, on a click only, takes their job title there now and keeps their name", async () => {
    const get = serve();
    get.mockImplementation(((path: string) => Promise.resolve(path === "/v1/settings/fields" ? ok(testFieldSettings())
      : ok({ id: "comp_1", linkedinUrl: page }))) as never);
    const call = vi.spyOn(companion, "companionCall").mockResolvedValue({ url: "https://www.linkedin.com/in/farah-aziz", name: "Farah binti Aziz", roles: [
      { company_url: page, company_name: "Maju Bank", title: "Head of Talent Acquisition", since: "2023-03" },
    ] });
    const contact = { id: "ct_9", version: 1, companyId: "comp_1", companyName: "Maju Bank Berhad", firstName: "Farah", lastName: "Aziz", fullName: "Farah Aziz",
      title: "Talent Manager", email: null, phone: null, mobile: null, linkedinUrl: "https://www.linkedin.com/in/farah-aziz", status: "active", role: "hr", notes: null } as unknown as Contact;
    renderWithClient(<ContactForm contact={contact} onDone={vi.fn()} />);
    const update = screen.getByRole("button", { name: "Update from LinkedIn" });
    await new Promise((r) => { setTimeout(r, 700); });
    expect(call, "never read by itself").not.toHaveBeenCalled();
    fireEvent.click(update);
    expect(await screen.findByText(/Job title updated from LinkedIn: Save to keep it/)).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>("Job title").value).toBe("Head of Talent Acquisition");
    expect(screen.getByLabelText<HTMLInputElement>("First name").value).toBe("Farah");
  });

  it("says at once when the email belongs to a contact already", async () => {
    serve();
    renderWithClient(<ContactForm contact={null} onDone={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "Aisha@majubank.my" } });
    const alert = await screen.findByRole("alert", {}, { timeout: 2000 });
    expect(alert.textContent).toBe("Already a contact: Aisha Rahman at Maju Bank Berhad.");
    expect(screen.getByRole("link", { name: "Aisha Rahman" }).getAttribute("href")).toBe("#/contacts/ct_7");
  });

  it("once saved: guesses the email, then checks their time at the company on LinkedIn", async () => {
    const get = vi.spyOn(api, "GET").mockResolvedValue(ok({ suggestion: { email: "farah.aziz@majubank.my", pattern: "first.last", matches: 3, of: 3 } }));
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok({}));
    const post = vi.spyOn(api, "POST").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/contacts/linkedin-checks"
      ? { companyId: "comp_1", companyUrl: page, checks: [{ id: "lic_1", contactId: "ct_9", contactName: "Farah", profileUrl: "https://www.linkedin.com/in/farah-aziz" }], skipped: [] }
      : {}))) as never);
    vi.spyOn(companion, "companionCall").mockImplementation(((action: string) => Promise.resolve(action === "companyId"
      ? { company_id: "123" }
      : { url: "https://www.linkedin.com/in/farah-aziz", company_url: page, company_id: "123", joined: "2023-03", left: "", current: true })));
    await afterContactAdded({ id: "ct_9", version: 1, email: null, linkedinUrl: "https://www.linkedin.com/in/farah-aziz" } as Contact, true);
    expect(get).toHaveBeenCalledWith("/v1/contacts/{contactId}/email-suggestion", expect.anything());
    expect(sentBody(patch)).toEqual({ version: 1, email: "farah.aziz@majubank.my" });
    expect(sentBody(post, 1)).toEqual({ profileUrl: "https://www.linkedin.com/in/farah-aziz", companyUrl: page, linkedinCompanyId: "123", joined: "2023-03", left: "", current: true });
  });

  // Their role may link to no LinkedIn page: it is then matched by the company's name, LinkedIn's too.
  it.each([
    ["kept with LinkedIn's name for it: at once", "Maju Bank", []],
    ["kept without that name: once the page was read for it", null, ["companyId"]],
  ])("once saved: checks their time by the company's number %s (1.254.9)", async (_, name, first) => {
    vi.spyOn(api, "GET").mockResolvedValue(ok({ kept: { companyUrl: page, linkedinCompanyId: "123", linkedinCompanyName: name, readAt: "2026-12-01T00:00:00Z", due: false } }));
    vi.spyOn(api, "PUT").mockResolvedValue(ok({}));
    vi.spyOn(api, "POST").mockResolvedValue(ok({ companyId: "comp_1", companyUrl: page, companyName: "Maju Bank Berhad",
      checks: [{ id: "lic_1", contactId: "ct_9", contactName: "Farah", profileUrl: "https://www.linkedin.com/in/farah-aziz" }], skipped: [] }));
    const call = vi.spyOn(companion, "companionCall").mockImplementation(((action: string) => Promise.resolve(action === "companyId" ? { company_id: "123", company_name: "Maju Bank" }
      : { url: "https://www.linkedin.com/in/farah-aziz", company_url: page, company_id: "123", joined: "2023-03", left: "", current: true })));
    await afterContactAdded({ id: "ct_9", version: 1, email: "farah.aziz@majubank.my", linkedinUrl: "https://www.linkedin.com/in/farah-aziz" } as Contact, true);
    expect(call.mock.calls.map((c) => c[0])).toEqual([...first, "employment"]);
    expect(call.mock.calls.at(-1)?.[1]).toMatchObject({ company_names: ["Maju Bank Berhad", "Maju Bank"] });
  });
});
