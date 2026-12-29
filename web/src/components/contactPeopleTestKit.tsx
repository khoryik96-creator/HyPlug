// What the tests of the contact form's LinkedIn search share (ContactPeople and ContactPeopleCompany): HyPlug's
// answers, the companion's, and the form with its search box.
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { vi } from "vitest";

import { api, type Contact } from "../api/client";
import { fakeCompanion, ok, renderWithClient, testFieldSettings } from "../test-utils";
import { ContactForm } from "./ContactForm";

let stopCompanion: (() => void) | undefined;
/** After each test. */
export async function closeForm() {
  vi.useRealTimers();
  cleanup();
  await new Promise((r) => { setTimeout(r, 5); }); // what closing the form told the companion reaches this one, not the next
  stopCompanion?.();
  vi.restoreAllMocks();
}

// Made-up people and companies.
export const NORTHWIND = "https://www.linkedin.com/company/northwind-trading/";
export const person = (slug: string, name: string, title = "HR Manager at Northwind Trading", location = "Kuala Lumpur") =>
  ({ url: `https://www.linkedin.com/in/${slug}`, name, title, location });
export const DANA = person("dana-lim", "Dana Lim"), DANA_TWO = person("dana-lim-mei-ling", "Dana Lim Mei Ling", "Talent Lead", "Penang");
export const FARAH = person("farah-aziz", "Farah Aziz", "Worked with Dana");
export type Reply = { result?: unknown; error?: string } | null;

/** HyPlug with the company (its LinkedIn page, or none) and LinkedIn's number for it (or none kept). until: the company comes only then. */
export function serve({ page = NORTHWIND, kept = true, until }: { page?: string | null; kept?: boolean; until?: Promise<void> } = {}) {
  const put = vi.spyOn(api, "PUT").mockResolvedValue(ok({}));
  vi.spyOn(api, "GET").mockImplementation((async (path: string) => {
    if (path === "/v1/settings/fields") return ok(testFieldSettings());
    if (path === "/v1/companies/{companyId}") {
      await until;
      return ok({ id: "comp_1", name: "Northwind Trading Sdn Bhd", country: "MY", linkedinUrl: page });
    }
    return path === "/v1/companies/{companyId}/linkedin-number"
      ? ok({ kept: kept ? { companyUrl: NORTHWIND, linkedinCompanyId: "1234567", linkedinCompanyName: "Northwind Trading", readAt: "2026-12-01T00:00:00Z", due: false } : null })
      : ok({ items: [], nextCursor: null });
  }) as never);
  return put;
}
/** The company comes from HyPlug only once come() is called. */
export function serveLate() {
  let come: () => void = () => undefined;
  serve({ until: new Promise((r) => { come = r; }) });
  return () => { come(); };
}
/** The companion's answers by action; each profile's read gives its person and their role. */
export function companion(answers: Partial<Record<string, (args: Record<string, unknown>) => Reply>>, version = "1.25.4") {
  const fake = fakeCompanion((action, args) => {
    const answer = answers[action];
    if (answer) return answer(args);
    if (action === "cancel") return { result: true };
    if (action === "companyId") return { result: { company_url: args.company_url, company_id: "1234567", company_name: "Northwind Trading" } };
    if (action === "profile") {
      const who = [DANA, DANA_TWO, FARAH].find((p) => p.url === args.url);
      return { result: { url: args.url, name: who?.name, roles: [{ company_url: NORTHWIND, company_name: "Northwind Trading", title: who === DANA ? "HR Manager" : "Head of Talent", since: "2024-02" }] } };
    }
    return { result: { people: [FARAH, DANA, DANA_TWO], has_next: false } };
  }, version);
  stopCompanion?.(); // one before it in the same test
  stopCompanion = fake.stop;
  return fake;
}
export const at = { id: "comp_1", name: "Northwind Trading Sdn Bhd [MY]" };
export const form = (contact: Contact | null = null, company: typeof at | null = at) => {
  renderWithClient(<ContactForm contact={contact} company={company} onDone={vi.fn()} />);
};
export const box = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
export const change = (label: string, value: string) => { fireEvent.change(box(label), { target: { value } }); };
export const names = () => [box("First name").value, box("Last name").value];
/** Types the name in the search and presses Search, once the companion is there. */
export async function search(name: string) {
  change("Search LinkedIn for the contact", name);
  fireEvent.click(await screen.findByRole("button", { name: "Search" }));
}
export const found = async () => within(await screen.findByRole("list", { name: "Found on LinkedIn" }, { timeout: 3000 }));
export const rows = (list: Awaited<ReturnType<typeof found>>) => list.getAllByRole("button").map((b) => b.textContent);
export const allOfLinkedin = () => screen.getByRole("link", { name: /^search all of LinkedIn$/i });
