import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Permission } from "../../api/client";
import { companyOf, contactOf, jobOf, MAY, type Records, serveRecords } from "../../components/list/beside/recordsTestApi";
import { renderWithClient } from "../../test-utils";
import { CompanyList } from "../CompanyList";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});
beforeEach(() => { localStorage.setItem("hiringplug.companies.look", "details"); });

const contoh = companyOf("comp_1", "Contoh Berhad", { category: "signed_client", industry: "Manufacturing", city: "Shah Alam", website: "https://www.contoh.example/" });
const maju = companyOf("comp_2", "Maju Foods Bhd");
const facts = (id: string, more: Partial<Records["facts"][number]> = {}): Records["facts"][number] => ({ id, openJobs: { count: 0, titles: [] }, placed: 0, jobAds: 0, fee: null, ...more });
const world = (more: Partial<Records> = {}): Partial<Records> => ({
  companies: [contoh, maju],
  jobs: [jobOf("jo_1", "Senior Accountant"), jobOf("jo_2", "Credit Controller")],
  stages: { jo_1: { screening: 3, interview: 1, placed: 1 }, jo_2: { applied: 2 } },
  facts: [facts("comp_1", { openJobs: { count: 2, titles: ["Senior Accountant", "Credit Controller"] }, placed: 1, fee: { lowest: "18", highest: "25" } }), facts("comp_2", { jobAds: 2 })],
  last: [{ id: "comp_1", at: new Date(Date.now() - 86_400_000).toISOString(), how: "client_meeting" }],
  contacts: [
    contactOf("cont_1", "Mei Tan", { email: "mei@contoh.example", mobile: "+60 12-345 6789" }), contactOf("cont_2", "Ali Hassan", { status: "left" }),
    contactOf("cont_3", "Farah Aziz", { companyId: "comp_2", companyName: "Maju Foods Bhd" }),
  ],
  ...more,
});
const open = (permissions: Permission[] = MAY) => renderWithClient(<CompanyList canCreate permissions={permissions} />);
const card = (name: string) => screen.findByRole("region", { name: `Details of ${name}` });
const inList = (name: string) => within(screen.getByRole("list", { name: "Companies" })).getByRole("button", { name: new RegExp(`^${name}`) });
const fact = (box: HTMLElement, name: string) => [...(within(box).getByText(name, { selector: "dt" }).parentElement?.querySelectorAll("dd") ?? [])].map((d) => d.textContent);

describe("a company beside the list", () => {
  it("is chosen with a switch that is remembered", async () => {
    localStorage.clear();
    serveRecords(world());
    open();
    await screen.findByRole("link", { name: "Contoh Berhad" });
    fireEvent.click(within(screen.getByRole("group", { name: "How companies are shown" })).getByRole("button", { name: "Details" }));
    expect(localStorage.getItem("hiringplug.companies.look")).toBe("details");
    await card("Contoh Berhad");
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await card("Maju Foods Bhd")).toBeTruthy();
  });

  it("says how things stand with it, its open jobs and its people", async () => {
    serveRecords(world());
    open();
    const box = await card("Contoh Berhad");
    expect(within(box).getByRole("link", { name: "contoh.example" }).getAttribute("href")).toBe("https://www.contoh.example/");
    await waitFor(() => { expect(fact(box, "Open jobs"), "the one placed is in process no more").toEqual(["2", "6 candidates in process"]); });
    expect(fact(box, "Placed")).toEqual(["1", "person so far"]);
    expect(fact(box, "Terms")).toEqual(["18% to 25%", "of a year's pay"]);
    expect(fact(box, "Last contact")).toEqual(["Yesterday", "Meeting"]);
    expect(within(box).getAllByTitle("Open the job's pipeline").map((j) => j.getAttribute("href"))).toEqual(["#/jobs/jo_1", "#/jobs/jo_2"]);
    const people = (await within(box).findByRole("link", { name: "Mei Tan" })).closest("li");
    if (!people) throw new Error("nobody");
    expect(people.textContent).toContain("HR Manager, HR");
    expect(within(people).getByRole("button", { name: /Email Mei Tan/ })).toBeTruthy();
    expect(within(box).queryByRole("link", { name: "Ali Hassan" }), "has left").toBeNull();
    expect(inList("Contoh Berhad").textContent).toContain("2 open jobs");

    // A client who hires elsewhere: worth a call.
    fireEvent.click(inList("Maju Foods Bhd"));
    const other = await card("Maju Foods Bhd");
    await waitFor(() => { expect(fact(other, "Open jobs")).toEqual(["0", "2 job ads out, none with us"]); });
    expect(await within(other).findByRole("link", { name: "Farah Aziz" })).toBeTruthy();
    expect(fact(other, "Terms")).toEqual(["–", "No terms saved"]);
  });

  it("opens a new job and Find HR on the company's own page", async () => {
    serveRecords(world());
    open();
    const box = await card("Contoh Berhad");
    expect(within(box).getByRole("link", { name: "Create job" }).getAttribute("href")).toBe("#/companies/comp_1?tab=jobs&add=job");
    expect(within(box).getByRole("link", { name: "Find HR" }).getAttribute("href")).toBe("#/companies/comp_1?tab=find-hr");
    expect(within(box).getByRole("link", { name: "Open" }).getAttribute("href")).toBe("#/companies/comp_1");
  });

  it("writes an email to one of its people", async () => {
    serveRecords(world());
    open();
    fireEvent.click(await within(await card("Contoh Berhad")).findByRole("button", { name: /Email Mei Tan/ }));
    expect(await screen.findByText("Email 1 person separately")).toBeTruthy();
  });

  it("asks for and shows nothing they may not see", async () => {
    const { reads, writes } = serveRecords(world({ permissions: ["companies:read"], facts: [facts("comp_1", { openJobs: null, placed: null, jobAds: null, fee: null })] }));
    open(["companies:read"]);
    const box = await card("Contoh Berhad");
    expect(within(box).queryByRole("link", { name: "Create job" })).toBeNull();
    expect(within(box).queryByRole("link", { name: "Find HR" })).toBeNull();
    expect(within(box).queryByRole("heading", { name: "People there" })).toBeNull();
    expect(within(box).queryByRole("heading", { name: "Open jobs" })).toBeNull();
    expect(fact(box, "Open jobs")).toEqual(["–"]);
    expect(fact(box, "Placed")).toEqual(["–"]);
    const used = [...reads.mock.calls, ...writes.mock.calls].map((c) => c[0] as string);
    expect(used.filter((p) => /jobs|contacts|matches|notes|activity/.test(p))).toEqual([]);
  });
});
