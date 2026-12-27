import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Permission } from "../../api/client";
import { companyOf, contactOf, jobOf, MAY, type Records, serveRecords, suggested } from "../../components/list/beside/recordsTestApi";
import { renderWithClient } from "../../test-utils";
import { ContactList } from "../ContactList";
import { noteOn } from "../candidates/cvsTestApi";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  localStorage.clear();
  sessionStorage.clear();
});
beforeEach(() => { localStorage.setItem("hiringplug.contacts.look", "details"); });

const mei = contactOf("cont_1", "Mei Tan", { email: "mei@contoh.example", mailboxStatus: "accepted", mobile: "+60 12-345 6789", phone: "+60 3-1234 5678" });
const ali = contactOf("cont_2", "Ali Hassan", { title: null, companyId: "comp_2", companyName: "Maju Foods Bhd", role: "hiring_manager", status: "left" });
const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();
const world = (more: Partial<Records> = {}): Partial<Records> => ({
  contacts: [mei, ali],
  companies: [companyOf("comp_1", "Contoh Berhad", { category: "signed_client", industry: "Manufacturing", city: "Shah Alam" }), companyOf("comp_2", "Maju Foods Bhd")],
  jobs: [jobOf("jo_1", "Senior Accountant"), jobOf("jo_2", "Credit Controller", { status: "on_hold" }), jobOf("jo_3", "Tax Lead", { status: "filled" })],
  stages: { jo_1: { screening: 3, interview: 1, placed: 1 } },
  facts: [{ id: "comp_1", openJobs: { count: 2, titles: ["Senior Accountant", "Credit Controller"] }, placed: 1, jobAds: 0, fee: null }],
  last: [{ id: "cont_1", at: ago(3), how: "call" }],
  ...more,
});
const open = (permissions: Permission[] = MAY) => renderWithClient(<ContactList canCreate canEmail={permissions.includes("emails:send")} permissions={permissions} />);
const card = (name: string) => screen.findByRole("region", { name: `Details of ${name}` });
const inList = (name: string) => within(screen.getByRole("list", { name: "Contacts" })).getByRole("button", { name: new RegExp(`^${name}`) });
/** A figure's name, itself and what is under it. */
const fact = (box: HTMLElement, name: string) => [...(within(box).getByText(name, { selector: "dt" }).parentElement?.querySelectorAll("dd") ?? [])].map((d) => d.textContent);

describe("a contact beside the list", () => {
  it("is chosen with a switch that is remembered, and the first of the list is open", async () => {
    localStorage.clear();
    serveRecords(world());
    open();
    await screen.findByRole("link", { name: "Mei Tan" });
    expect(screen.queryByRole("region", { name: /^Details of/ })).toBeNull();
    const looks = screen.getByRole("group", { name: "How contacts are shown" });
    fireEvent.click(within(looks).getByRole("button", { name: "Details" }));
    expect(localStorage.getItem("hiringplug.contacts.look")).toBe("details");
    await card("Mei Tan");
    expect(screen.queryByRole("table")).toBeNull();
    fireEvent.click(inList("Ali Hassan"));
    expect(await card("Ali Hassan")).toBeTruthy();
    expect(screen.getByRole("navigation", { name: "Go through the contacts" }).querySelector("[role=status]")?.textContent).toBe("2 of 2");
  });

  it("says who they are, how to reach them, and how far their company's open jobs are", async () => {
    serveRecords(world());
    open();
    const box = await card("Mei Tan");
    expect(within(box).getByText("Works there")).toBeTruthy();
    expect(within(box).getByRole("link", { name: "Open" }).getAttribute("href")).toBe("#/contacts/cont_1");
    await waitFor(() => { expect(fact(box, "Their company")).toEqual(["Signed client", "Manufacturing, Shah Alam"]); });
    expect(fact(box, "Open jobs with you")).toEqual(["2", "Senior Accountant, Credit Controller"]);
    expect(fact(box, "Email")).toEqual(["Works", "mei@contoh.example"]);
    expect(fact(box, "Mobile")).toEqual(["+60 12-345 6789", "Office +60 3-1234 5678"]);
    // The jobs worked on: not the one filled.
    const jobs = await within(box).findAllByTitle("Open the job's pipeline");
    await waitFor(() => { expect(jobs.map((j) => j.querySelector("span")?.textContent)).toEqual(["Senior Accountant3 in screening, 1 at interview, 1 placed", "Credit ControllerOn hold · Nobody on it yet"]); });
    expect(jobs[0]?.getAttribute("href")).toBe("#/jobs/jo_1");
    expect(inList("Mei Tan").textContent).toContain("3 days ago");

    fireEvent.click(inList("Ali Hassan"));
    const other = await card("Ali Hassan");
    expect(within(other).getByText("Has left")).toBeTruthy();
    expect(within(other).getByRole<HTMLButtonElement>("button", { name: "Email" }).disabled, "no address").toBe(true);
    expect(await within(other).findByText("None now.")).toBeTruthy();
  });

  it("names those the AI's check of an open job found fitting, once each and the best first, when someone rests on the contact", async () => {
    const { asked, writes } = serveRecords(world({
      jobs: [jobOf("jo_1", "Senior Accountant"), jobOf("jo_2", "Credit Controller"), jobOf("jo_4", "Payroll Lead", { status: "on_hold" })],
      suggestions: {
        jo_1: [suggested("cand_1", "Dana Lim", "strong", 80), suggested("cand_2", "Arif Rahman", "possible", 60)],
        jo_2: [suggested("cand_1", "Dana Lim", "strong", 95), suggested("cand_3", "Farah Aziz", "strong", 90)],
      },
    }));
    open();
    const box = await card("Mei Tan");
    await within(box).findByText("Senior Accountant");
    expect(asked("/v1/matches/suggestions"), "not while passing").toEqual([]);
    const list = (await within(box).findByRole("heading", { name: "Candidates you could send them" }, { timeout: 2000 })).parentElement;
    if (!list) throw new Error("no list");
    await waitFor(() => { expect([...list.querySelectorAll("li .who")].map((x) => x.textContent)).toEqual(["Dana LimAccountant, fits Credit Controller", "Farah AzizAccountant, fits Credit Controller"]); });
    expect(asked("/v1/matches/suggestions").map((q) => q["jobId"]).sort(), "not of a job on hold").toEqual(["jo_1", "jo_2"]);
    expect(writes.mock.calls.map((c) => c[0] as string).filter((p) => p.startsWith("/v1/matches")), "no check is started").toEqual([]);
  });

  it("offers nobody to send to someone who has left", async () => {
    const { asked } = serveRecords(world({ contacts: [{ ...mei, status: "left" }], suggestions: { jo_1: [suggested("cand_1", "Dana Lim", "strong", 80)] } }));
    open();
    await within(await card("Mei Tan")).findByText("Senior Accountant");
    await new Promise((done) => { setTimeout(done, 900); });
    expect(asked("/v1/matches/suggestions")).toEqual([]);
    expect(screen.queryByRole("heading", { name: "Candidates you could send them" })).toBeNull();
  });

  it("finds an old job still open behind a hundred that are over", async () => {
    const over = Array.from({ length: 100 }, (_, i) => jobOf(`jo_9${String(i)}`, `Clerk ${String(i)}`, { status: "filled" }));
    serveRecords(world({ jobs: [...over, jobOf("jo_1", "Senior Accountant")] }));
    open();
    expect(await within(await card("Mei Tan")).findByText("Senior Accountant")).toBeTruthy();
  });

  it("does not say there are none when they could not be read", async () => {
    serveRecords(world({ fails: "/v1/contacts" }));
    open();
    expect(await screen.findByText(/Something went wrong/)).toBeTruthy();
    expect(screen.queryByText(/No contacts yet|list is empty|Nobody/)).toBeNull();
  });

  it("shows what was said last, and a note written there is saved on the contact", async () => {
    const at = ago(3);
    const { sent } = serveRecords(world({ last: [{ id: "cont_1", at, how: "bd_call" }], notes: [noteOn("cont_1", "Hiring two accountants in January", { createdAt: at, subjectType: "contact", kind: "bd_call" })] }));
    open();
    const about = within(await card("Mei Tan")).getByRole("complementary", { name: "About Mei Tan" });
    expect(await within(about).findByText("BD call, 3 days ago")).toBeTruthy();
    expect(await within(about).findByText("Hiring two accountants in January")).toBeTruthy();
    const before = sent("/v1/notes/last-contacts").length;
    const note = within(about).getByRole<HTMLTextAreaElement>("textbox");
    fireEvent.change(note, { target: { value: "Wants CVs by Friday" } });
    fireEvent.click(within(about).getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(sent("/v1/notes")[0]).toMatchObject({ subjectType: "contact", subjectId: "cont_1", body: "Wants CVs by Friday" }); });
    await waitFor(() => { expect(sent("/v1/notes/last-contacts").length, "asked again: it is the last contact now").toBeGreaterThan(before); });
  });

  it("writes an email to the one open, and to those chosen by their discs", async () => {
    serveRecords(world({ contacts: [mei, { ...ali, status: "active", email: "ali@maju.example" }] }));
    open();
    fireEvent.click(within(await card("Mei Tan")).getByRole("button", { name: "Email" }));
    expect(await screen.findByText("Email 1 person separately")).toBeTruthy();
    expect(within(await card("Mei Tan")).getByRole<HTMLButtonElement>("button", { name: "Email" }).disabled, "one at a time").toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(await screen.findByRole("button", { name: "Choose Ali Hassan" }));
    fireEvent.click(screen.getByRole("button", { name: "Choose Mei Tan" }));
    const bar = screen.getByRole("group", { name: "What to do with those chosen" });
    expect(within(bar).getByText("2 chosen")).toBeTruthy();
    fireEvent.click(within(bar).getByRole("button", { name: "Email each" }));
    expect(await screen.findByText("Email 2 people separately")).toBeTruthy();
  });

  it("asks for and shows nothing they may not see", async () => {
    const { reads, writes } = serveRecords(world({ permissions: ["contacts:read"] }));
    open(["contacts:read"]);
    const box = await card("Mei Tan");
    expect(fact(box, "Their company"), "its name alone").toEqual(["Contoh Berhad"]);
    expect(within(box).queryByRole("heading", { name: /Open jobs/ })).toBeNull();
    expect(within(box).queryByRole("button", { name: "Email" })).toBeNull();
    expect(within(box).getAllByRole("tab").map((t) => t.textContent)).toEqual(["Details"]);
    const used = [...reads.mock.calls, ...writes.mock.calls].map((c) => c[0] as string);
    expect(used.filter((p) => /jobs|companies|matches|notes|activity/.test(p))).toEqual([]);
  });
});
