import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { Permission } from "../api/client";
import { findTarget } from "../components/bola/guide/findTarget";
import type { WrittenTour } from "../components/bola/guide/guideTypes";
import { TOURS } from "../components/bola/guide/tours";
import { companyOf, contactOf, MAY, serveRecords } from "../components/list/beside/recordsTestApi";
import { renderWithClient } from "../test-utils";
import { CompanyList } from "./CompanyList";
import { ContactList } from "./ContactList";

beforeEach(() => { document.body.className = "shell-page"; }); // the page's place in the app
afterEach(() => {
  cleanup();
  document.body.className = "";
  vi.restoreAllMocks();
  localStorage.clear();
});

/** The tour as Bola takes it: what it opens is opened; what is not there and may be missing is passed by. */
async function lost(tour: WrittenTour): Promise<string[]> {
  const gone: string[] = [];
  for (const step of tour.steps) {
    if ("way" in step || !step.at) continue;
    const el = findTarget(step.at, document, () => true);
    if (!el) { if (!step.maybe) gone.push(`${tour.id}: ${String(step.at.name)}`); continue; }
    if (step.press) { fireEvent.click(el); await Promise.resolve(); }
  }
  return gone;
}

const ALL: Permission[] = [...MAY, "contacts:merge", "companies:merge", "contacts:export", "companies:export", "companies:create"];

it.each([["contacts", "table"], ["contacts", "details"], ["companies", "table"], ["companies", "details"]] as const)("Bola's tours of %s find what they name with its %s shown", async (list, look) => {
  const here = TOURS.filter((t) => t.on === `#/${list}`);
  expect(here.map((t) => t.id)).toEqual(expect.arrayContaining([`export-${list}`, `merge-${list}`, `columns-${list}`, list === "contacts" ? "add-contact" : "add-company"]));
  const gone: string[] = [];
  for (const tour of here) {
    localStorage.setItem(`hiringplug.${list}.look`, look);
    serveRecords({ contacts: [contactOf("cont_1", "Mei Tan")], companies: [companyOf("comp_1", "Contoh Berhad")], permissions: ALL });
    renderWithClient(list === "contacts" ? <ContactList canCreate canExport canEmail permissions={ALL} /> : <CompanyList canCreate canExport permissions={ALL} />);
    await (look === "table" ? screen.findByRole("link", { name: list === "contacts" ? "Mei Tan" : "Contoh Berhad" }) : screen.findByRole("region", { name: /^Details of/ }));
    gone.push(...await lost(tour));
    cleanup();
  }
  expect(gone).toEqual([]);
});
