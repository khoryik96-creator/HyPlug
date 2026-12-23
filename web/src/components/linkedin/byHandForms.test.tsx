// The forms LinkedIn fills in, when it is slow, fails or answers late: one
// message, the form never locked, nothing typed replaced.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Company, type Schemas } from "../../api/client";
import { fakeCompanion, ok, renderWithClient, testFieldSettings } from "../../test-utils";
import { CompanyForm } from "../CompanyForm";
import { ContactForm } from "../ContactForm";
import { LeadCompanyChoice } from "../LeadCompanyChoice";
import { CompanyLinkedin } from "../LeadCompanyLinkedin";
import { AddCompanyDialog } from "../QuickAddDialog";
import { GIVE_UP_MS } from "./linkedinAsk";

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
const failing = (error: string) => {
  const fake = fakeCompanion((action) => (action === "cancel" ? { result: true } : { error }), "1.20.0");
  stopCompanion = fake.stop;
  return fake;
};
const change = (label: string, value: string) => { fireEvent.change(screen.getByLabelText(label), { target: { value } }); };
const value = (label: string) => screen.getByLabelText<HTMLInputElement>(label).value;
const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const messages = () => [...document.querySelectorAll(".by-hand")].map((m) => m.querySelector("strong")?.textContent);
const contoh = "https://www.linkedin.com/company/contoh-logistik/";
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

describe("Add company, when LinkedIn does not help", () => {
  it("a slow search says so, the form stays open to typing, and it is given up and stopped", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    serve();
    const fake = silent();
    renderWithClient(<CompanyForm company={null} onDone={vi.fn()} />);
    fireEvent.change(await screen.findByLabelText("Find on LinkedIn"), { target: { value: "Contoh Logistik" } });
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    await pass(5_000);
    expect(messages(), "an ordinary wait: as before").toEqual([]);
    await pass(5_500);
    expect(messages()).toEqual(["LinkedIn is slow just now."]);
    expect([...screen.getByRole("form").querySelectorAll<HTMLInputElement>("input, select, textarea")].filter((el) => el.disabled), "never locked").toEqual([]);
    change("Name", "Contoh Logistik Sdn Bhd");
    await pass(GIVE_UP_MS.search);
    expect(messages()).toEqual(["LinkedIn could not look this company up just now."]);
    expect(value("Name")).toBe("Contoh Logistik Sdn Bhd");
    expect(fake.asked.map((a) => a.action)).toEqual(["companySearch", "cancel"]);
    fireEvent.click(screen.getByRole("button", { name: "Fill it in by hand" }));
    expect(document.activeElement, "the first box still empty").toBe(screen.getByLabelText("Website"));
    expect(messages()).toEqual([]);
    fake.reply(fake.asked[0]?.id ?? "", { result: { companies: [{ url: contoh, name: "Contoh Logistik", subtitle: "" }] } });
    await pass(1_000);
    expect(screen.queryByRole("list", { name: "Found on LinkedIn" }), "too late: nothing pops up").toBeNull();
  });

  it("the name typed on while LinkedIn looks for it: the search goes on, and what it finds is shown to pick from", async () => {
    serve();
    const fake = silent();
    renderWithClient(<CompanyForm company={null} onDone={vi.fn()} />);
    await screen.findByLabelText("Find on LinkedIn");
    change("Name", "Contoh");
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    await waitFor(() => { expect(fake.asked).toHaveLength(1); });
    change("Name", "Contoh Logistik Sdn Bhd");
    fake.reply(fake.asked[0]?.id ?? "", { result: { companies: [{ url: contoh, name: "Contoh Logistik", subtitle: "" }] } });
    expect(await screen.findByRole("list", { name: "Found on LinkedIn" })).toBeTruthy();
    expect(fake.asked.map((a) => a.action), "never stopped").toEqual(["companySearch"]);
    expect([value("Find on LinkedIn"), value("Name")]).toEqual(["Contoh", "Contoh Logistik Sdn Bhd"]);
  });

  it("by hand after a search takes the name looked for along, and their page given later still corrects it", async () => {
    serve();
    const fake = fakeCompanion((action) => (action === "companySearch" ? { result: { companies: [] } } : action === "companyAbout"
      ? { result: { company_url: contoh, name: "Contoh Logistik Sdn Bhd", industry: "", size: "", website: "", headquarters: "", about: "" } } : { result: true }), "1.20.0");
    stopCompanion = fake.stop;
    renderWithClient(<CompanyForm company={null} onDone={vi.fn()} />);
    fireEvent.change(await screen.findByLabelText("Find on LinkedIn"), { target: { value: " Contoh Logistic " } });
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    await waitFor(() => { expect(messages()).toEqual(["LinkedIn found no company by this name."]); });
    expect(value("Name")).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Fill it in by hand" }));
    expect(value("Name"), "not typed twice").toBe("Contoh Logistic");
    expect(document.activeElement).toBe(screen.getByLabelText("Name"));
    change("LinkedIn page", contoh);
    await waitFor(() => { expect(value("Name")).toBe("Contoh Logistik Sdn Bhd"); }, { timeout: 3000 });
  });

  it("a page read in time while they type fills only the boxes still empty", async () => {
    serve();
    const fake = silent();
    renderWithClient(<CompanyForm company={null} onDone={vi.fn()} />);
    change("LinkedIn page", contoh);
    await waitFor(() => { expect(fake.asked).toHaveLength(1); }, { timeout: 3000 });
    change("Name", "Contoh Logistik (KL)");
    change("City", "Klang");
    fake.reply(fake.asked[0]?.id ?? "", { result: { company_url: contoh, name: "Contoh Logistik", industry: "", size: "", website: "https://contoh.example.com", headquarters: "Ipoh, Perak", about: "" } });
    await waitFor(() => { expect(value("Website")).toBe("https://contoh.example.com"); });
    expect([value("Name"), value("City")]).toEqual(["Contoh Logistik (KL)", "Klang"]);
  });

  it("a page taken out while it is read fills nothing in, and another is read at once", async () => {
    serve();
    const fake = silent();
    renderWithClient(<CompanyForm company={null} onDone={vi.fn()} />);
    change("LinkedIn page", contoh);
    await waitFor(() => { expect(fake.asked).toHaveLength(1); }, { timeout: 3000 });
    change("LinkedIn page", "https://www.linkedin.com/company/bluewater-logistics/");
    await waitFor(() => { expect(fake.asked.map((a) => a.action)).toEqual(["companyAbout", "cancel", "companyAbout"]); }, { timeout: 3000 });
    fake.reply(fake.asked[0]?.id ?? "", { result: { company_url: contoh, name: "Contoh Logistik", industry: "", size: "", website: "https://contoh.example.com", headquarters: "", about: "" } });
    await new Promise((r) => { setTimeout(r, 30); });
    expect(value("Website")).toBe("");
  });

  it("the job form's dialog: its own search failing leaves one message, and by hand goes to the first empty box", async () => {
    serve();
    failing("LinkedIn did not finish loading. Check again.");
    renderWithClient(<AddCompanyDialog name="Northwind Trading" onClose={vi.fn()} onSaved={vi.fn()} />);
    await waitFor(() => { expect(messages()).toEqual(["LinkedIn could not look this company up just now."]); }, { timeout: 3000 });
    expect(document.querySelector("[role=alert]")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Fill it in by hand" }));
    expect(document.activeElement, "not the LinkedIn page, which LinkedIn could not find").toBe(screen.getByLabelText("Website"));
    expect(value("Name")).toBe("Northwind Trading");
    expect(document.querySelector("details")?.open).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    await waitFor(() => { expect(messages(), "asked for again: it may answer again").toHaveLength(1); });
  });

  it("an answer to a page read after they went on by hand is left out", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    serve();
    const fake = silent();
    renderWithClient(<CompanyForm company={null} onDone={vi.fn()} />);
    change("LinkedIn page", contoh);
    await waitFor(() => { expect(fake.asked).toHaveLength(1); }, { timeout: 3000 }); // only then does the wait begin
    await pass(11_000);
    fireEvent.click(screen.getByRole("button", { name: "Fill it in by hand" }));
    await pass(10);
    expect(fake.asked.map((a) => a.action)).toEqual(["companyAbout", "cancel"]);
    fake.reply(fake.asked[0]?.id ?? "", { result: { company_url: contoh, name: "Contoh Logistik Berhad", industry: "", size: "", website: "https://contoh.example.com", headquarters: "", about: "" } });
    await pass(1_000);
    expect(value("Website")).toBe("");
    expect(messages()).toEqual([]);
  });
});

describe("a new contact, when their profile cannot be read", () => {
  it("says so once, and by hand goes to the first empty box", async () => {
    serve();
    const fake = failing("LinkedIn showed no name on this profile.");
    renderWithClient(<ContactForm contact={null} company={{ id: "comp_1", name: "Contoh Logistik" }} onDone={vi.fn()} />);
    change("LinkedIn profile", "linkedin.com/in/mei-tan");
    await waitFor(() => { expect(messages()).toEqual(["LinkedIn did not show their profile just now."]); }, { timeout: 3000 });
    expect(document.querySelector("[role=alert]")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => { expect(fake.asked).toHaveLength(2); });
    await waitFor(() => { expect(messages()).toHaveLength(1); });
    fireEvent.click(screen.getByRole("button", { name: "Fill it in by hand" }));
    expect(document.activeElement).toBe(screen.getByLabelText("First name"));
    expect(messages()).toEqual([]);
  });

  it("closed while it is read: the companion is freed", async () => {
    serve();
    const fake = silent();
    renderWithClient(<ContactForm contact={null} onDone={vi.fn()} />);
    change("LinkedIn profile", "linkedin.com/in/mei-tan");
    await waitFor(() => { expect(fake.asked).toHaveLength(1); }, { timeout: 3000 });
    cleanup();
    await waitFor(() => { expect(fake.asked.map((a) => a.action)).toEqual(["profile", "cancel"]); });
  });
});

describe("a lead's company, when LinkedIn does not help", () => {
  const lead: Schemas["JobLead"] = {
    id: "lead_1", version: 4, sourceId: null, sourceKind: null, companyName: "Northwind Trading", companyId: null, companyLinkedinUrl: null,
    title: "HR Executive", location: "Petaling Jaya, MY", url: null, postedAt: null,
    firstSeenAt: "2026-11-01T00:00:00Z", lastSeenAt: "2026-11-03T00:00:00Z", closedAt: null, status: "new", notes: null,
    origin: "manual", portal: null, followUpOn: null, favorite: false, foundFor: [],
  };
  const all = ["leads:read", "leads:manage", "companies:read", "companies:create", "contacts:read"] as const;
  const served = () => vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/settings/fields" ? testFieldSettings([{ form: "company", field: "city" }]) : { items: [], nextCursor: null }))) as never);

  it("one message, whether the search or the page read fails, and the form stays usable", async () => {
    served();
    failing("LinkedIn did not finish loading. Check again.");
    renderWithClient(<LeadCompanyChoice lead={lead} permissions={[...all]} onLinked={vi.fn()} />);
    const form = await screen.findByRole("form", { name: "New company" });
    await waitFor(() => { expect(messages()).toEqual(["LinkedIn could not look this company up just now."]); }, { timeout: 3000 });
    fireEvent.change(within(form).getByLabelText("LinkedIn page"), { target: { value: "linkedin.com/company/northwind-trading" } });
    await waitFor(() => { expect(messages()).toEqual(["LinkedIn did not show this company’s page just now."]); }, { timeout: 3000 });
    fireEvent.click(within(form).getByRole("button", { name: "Fill it in by hand" }));
    expect(document.activeElement).toBe(within(form).getByLabelText("City"));
    expect(messages()).toEqual([]);
  });

  it("its search failing with nothing else to fill in: by hand goes to Add and link, not to the LinkedIn page", async () => {
    serve();
    answering({ companySearch: [none] });
    renderWithClient(<LeadCompanyChoice lead={lead} permissions={[...all]} onLinked={vi.fn()} />);
    const form = await screen.findByRole("form", { name: "New company" });
    await waitFor(() => { expect(messages()).toEqual(["LinkedIn found no company by this name."]); }, { timeout: 3000 });
    press("Fill it in by hand");
    expect(document.activeElement).toBe(within(form).getByRole("button", { name: "Add and link" }));
  });

  it("a lead that came with a wrong page: a search that finds none is said", async () => {
    serve();
    answering({ companyAbout: [{ error: "LinkedIn did not finish loading. Check again." }], companySearch: [none] });
    renderWithClient(<LeadCompanyChoice lead={{ ...lead, companyLinkedinUrl: contoh }} permissions={[...all]} onLinked={vi.fn()} />);
    await waitFor(() => { expect(messages()).toEqual(["LinkedIn did not show this company’s page just now."]); }, { timeout: 3000 });
    press("Find on LinkedIn");
    await waitFor(() => { expect(messages()).toEqual(["LinkedIn found no company by this name."]); });
  });

  it("a linked company's page: found none, the cursor goes to the page's box, whatever is in it", async () => {
    serve();
    answering({ companySearch: [none] });
    renderWithClient(<CompanyLinkedin company={{ ...contohInHyplug, linkedinUrl: null }} canUpdate />);
    change("LinkedIn page", "linkedin.com/company/contoh");
    fireEvent.click(await screen.findByRole("button", { name: "Find on LinkedIn" }));
    await waitFor(() => { expect(messages()).toEqual(["LinkedIn found no company by this name."]); });
    press("Paste its page");
    expect(document.activeElement).toBe(screen.getByLabelText("LinkedIn page"));
  });
});
