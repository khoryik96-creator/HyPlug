// By hand after LinkedIn, or while it is slow: a name looked for again is not
// typed twice, how a new search went is always said, and Update from LinkedIn
// never replaces what is typed while it reads.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Company, type Contact } from "../../api/client";
import { fakeCompanion, ok, renderWithClient, testFieldSettings } from "../../test-utils";
import { CompanyForm } from "../CompanyForm";
import { ContactForm } from "../ContactForm";
import { AddCompanyDialog } from "../QuickAddDialog";

// jsdom has no dialogs of its own.
if (typeof HTMLDialogElement.prototype.showModal !== "function") {
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value(this: HTMLDialogElement) { this.open = true; } });
  Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value(this: HTMLDialogElement) { this.open = false; } });
}

let stopCompanion: (() => void) | undefined;
afterEach(async () => {
  vi.useRealTimers();
  cleanup();
  await new Promise((r) => { setTimeout(r, 5); }); // what closing the form told the companion reaches this one, not the next
  stopCompanion?.();
  vi.restoreAllMocks();
});

const serve = () => vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
  path === "/v1/settings/fields" ? testFieldSettings() : { items: [], nextCursor: null }))) as never);
/** A companion that finds, reads or says nothing until told to. */
const silent = () => {
  const fake = fakeCompanion((action) => (action === "cancel" ? { result: true } : null), "1.20.0");
  stopCompanion = fake.stop;
  return fake;
};
const change = (label: string, value: string) => { fireEvent.change(screen.getByLabelText(label), { target: { value } }); };
const value = (label: string) => screen.getByLabelText<HTMLInputElement>(label).value;
const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const messages = () => [...document.querySelectorAll(".by-hand")].map((m) => m.querySelector("strong")?.textContent);
const contoh = "https://www.linkedin.com/company/contoh-logistik/";
/** A company as its LinkedIn page says it. */
const about = (more: object = {}) => ({ company_url: contoh, name: "Contoh Logistik", industry: "", size: "", website: "", headquarters: "", about: "", ...more });
const found = (url: string, name: string) => ({ result: { companies: [{ url, name, subtitle: "" }] } });
/** A companion answering each search and read in turn, the last answer again after that. */
const answering = (answers: Record<string, object[]>) => {
  const fake = fakeCompanion((action) => {
    const next = answers[action] ?? [{ result: true }];
    return (next.length > 1 ? next.shift() : next[0]) as { result?: unknown; error?: string };
  }, "1.20.0");
  stopCompanion = fake.stop;
  return fake;
};
const none = { result: { companies: [] } };
const press = (name: string) => { fireEvent.click(screen.getByRole("button", { name })); };
const contohInHyplug: Company = {
  ownerId: null, ownerName: null, id: "comp_1", version: 2, name: "Contoh Logistik", type: "client", category: null, linkedinUrl: contoh,
  website: "https://old.contoh.example.com", industry: null, size: "small", phone: null, address: null, city: "Ipoh", country: "MY", registrationNumber: null,
  about: null, createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z",
};

describe("Add company: a name looked for again", () => {
  it("the spelling corrected in the job form's search goes into Name, by hand", async () => {
    serve();
    answering({ companySearch: [none] });
    renderWithClient(<AddCompanyDialog name="Bluewatr Logistics" onClose={vi.fn()} onSaved={vi.fn()} />);
    await waitFor(() => { expect(messages()).toEqual(["LinkedIn found no company by this name."]); }, { timeout: 3000 });
    change("Search LinkedIn for the company", "Bluewater Logistics");
    press("Search");
    await waitFor(() => { expect(messages()).toHaveLength(1); });
    press("Fill it in by hand");
    expect(value("Name")).toBe("Bluewater Logistics");
    expect(document.activeElement).toBe(screen.getByLabelText("Website"));
  });

  it("a second spelling replaces the first one looked for, not a name typed in the form", async () => {
    serve();
    answering({ companySearch: [{ error: "LinkedIn did not finish loading. Check again." }, none] });
    renderWithClient(<CompanyForm company={null} onDone={vi.fn()} />);
    const look = async (name: string) => {
      fireEvent.change(await screen.findByLabelText("Find on LinkedIn"), { target: { value: name } });
      press("Find");
      await waitFor(() => { expect(messages()).toHaveLength(1); });
      press("Fill it in by hand");
    };
    await look("Northwnd Tradng");
    expect(value("Name")).toBe("Northwnd Tradng");
    await look("Northwind Trading");
    expect(value("Name")).toBe("Northwind Trading");
    change("Name", "Northwind Trading (KL)");
    await look("Northwind");
    expect(value("Name"), "typed: theirs").toBe("Northwind Trading (KL)");
  });

  it("after a wrong pick: how the new search went is said, and by hand is for the company looked for", async () => {
    serve();
    answering({ companySearch: [found(contoh, "Contoh Logistik"), none], companyAbout: [{ result: about({ website: "https://contoh.example.com", headquarters: "Ipoh, Perak" }) }] });
    renderWithClient(<AddCompanyDialog name="Contoh" onClose={vi.fn()} onSaved={vi.fn()} />);
    fireEvent.click(within(await screen.findByRole("list", { name: "Found on LinkedIn" }, { timeout: 3000 })).getByRole("button", { name: "Contoh Logistik" }));
    await waitFor(() => { expect(value("Website")).toBe("https://contoh.example.com"); });
    expect(messages(), "the search before the pick went well").toEqual([]);
    change("Search LinkedIn for the company", "Bluewater Logistics");
    press("Search");
    await waitFor(() => { expect(messages()).toEqual(["LinkedIn found no company by this name."]); });
    press("Fill it in by hand");
    expect(["Name", "LinkedIn page", "Website", "City"].map(value), "never one company's name on another's details").toEqual(["Bluewater Logistics", "", "", ""]);
    expect(document.activeElement).toBe(screen.getByLabelText("Website"));
  });

  it("with a page there already, a search LinkedIn cannot do is said too, and takes the place of what was said of the page", async () => {
    serve();
    answering({ companyAbout: [{ error: "LinkedIn did not finish loading. Check again." }], companySearch: [{ error: "LinkedIn needs you to sign in or complete a check. Nothing was read." }] });
    renderWithClient(<CompanyForm company={null} onDone={vi.fn()} />);
    change("LinkedIn page", contoh);
    await waitFor(() => { expect(messages()).toEqual(["LinkedIn did not show this company’s page just now."]); }, { timeout: 3000 });
    fireEvent.change(await screen.findByLabelText("Find on LinkedIn"), { target: { value: "Bluewater Logistics" } });
    press("Find");
    await waitFor(() => { expect(messages()).toEqual(["LinkedIn could not look this company up just now."]); });
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(document.querySelector(".by-hand")?.textContent).toContain("first sign in to it");
  });
});

describe("Update from LinkedIn, on a company or contact in HyPlug", () => {
  it("a company: what is typed while LinkedIn is slow stays, the rest is updated", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    serve();
    const fake = silent();
    renderWithClient(<CompanyForm company={contohInHyplug} onDone={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Update from LinkedIn" }));
    await pass(10_500);
    expect(document.querySelector(".by-hand")?.textContent).toContain("nothing you type is replaced");
    change("Website", "https://new.contoh.example.com");
    change("City", "Klang");
    change("About", "Runs 40 shops.");
    fake.reply(fake.asked[0]?.id ?? "", { result: about({ website: "https://www.contoh.example.com", headquarters: "Singapore", about: "Freight.", size: "201-500 employees" }) });
    await pass(100);
    expect(value("Size")).toBe("large");
    expect(["Website", "City", "Country", "About"].map(value)).toEqual(["https://new.contoh.example.com", "Klang", "MY", "Runs 40 shops."]);
    expect(screen.getByText(/Updated from LinkedIn: size\. Save to keep it\. What you typed meanwhile stays\./)).toBeTruthy();
    // Asked again: what is there now is what they mean to replace.
    press("Update from LinkedIn");
    await pass(100);
    fake.reply(fake.asked[1]?.id ?? "", { result: about({ website: "https://www.contoh.example.com" }) });
    await pass(100);
    expect(value("Website")).toBe("https://www.contoh.example.com");
  });

  it("a company: what was typed before LinkedIn failed stays when it is tried again", async () => {
    serve();
    const fake = silent();
    renderWithClient(<CompanyForm company={contohInHyplug} onDone={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Update from LinkedIn" }));
    await waitFor(() => { expect(fake.asked).toHaveLength(1); });
    change("Website", "https://new.contoh.example.com");
    fake.reply(fake.asked[0]?.id ?? "", { error: "LinkedIn did not finish loading. Check again." });
    await waitFor(() => { expect(document.querySelector(".by-hand")?.textContent).toContain("nothing you typed is lost"); });
    press("Try again");
    await waitFor(() => { expect(fake.asked).toHaveLength(2); });
    fake.reply(fake.asked[1]?.id ?? "", { result: about({ website: "https://www.contoh.example.com", size: "201-500 employees" }) });
    await waitFor(() => { expect(value("Size")).toBe("large"); });
    expect(value("Website")).toBe("https://new.contoh.example.com");
  });

  it("a contact: the job title typed while LinkedIn is read stays, also when it is tried again", async () => {
    serve();
    const fake = silent();
    const mei = { id: "ct_1", version: 1, companyId: null, companyName: null, firstName: "Mei", lastName: "Tan", fullName: "Mei Tan", title: "HR Executive", email: null,
      phone: null, mobile: null, linkedinUrl: "https://www.linkedin.com/in/mei-tan", status: "active", role: "hr", notes: null } as unknown as Contact;
    renderWithClient(<ContactForm contact={mei} onDone={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Update from LinkedIn" }));
    await waitFor(() => { expect(fake.asked).toHaveLength(1); });
    change("Job title", "Head of People");
    fake.reply(fake.asked[0]?.id ?? "", { error: "LinkedIn did not finish loading. Check again." });
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await waitFor(() => { expect(fake.asked).toHaveLength(2); });
    fake.reply(fake.asked[1]?.id ?? "", { result: { url: "https://www.linkedin.com/in/mei-tan", name: "Mei Tan", roles: [{ company_url: contoh, company_name: "Contoh Logistik", title: "HR Lead", since: "2025-01" }] } });
    expect(await screen.findByText("The job title you typed meanwhile stays.")).toBeTruthy();
    expect(value("Job title")).toBe("Head of People");
  });
});
