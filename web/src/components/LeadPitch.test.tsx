import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { api, type Permission, type Schemas } from "../api/client";
import { JobList } from "../pages/JobList";
import { failure, leaveFilePicker, ok, renderWithClient, sentBody, testFieldSettings, testMe } from "../test-utils";
import { takeLead } from "./jdHandover";
import { JobLeads } from "./JobLeads";
import { pitchedLine } from "./LeadPeople";
import { allowDialogs } from "./whatsAppTestApi";

beforeAll(allowDialogs);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  takeLead();
  window.location.hash = "";
});

const PERMS: Permission[] = ["leads:read", "leads:manage", "candidates:read", "contacts:read", "companies:read", "documents:read", "emails:send", "jobs:create", "jobs:read", "pipeline:update"];
const lead: Schemas["JobLead"] = {
  id: "lead_1", version: 3, sourceId: null, sourceKind: null, origin: "web", portal: "jobstreet", companyName: "Northwind Trading", companyId: null,
  companyLinkedinUrl: null, title: "Senior Accountant", location: "Shah Alam", url: null, postedAt: null,
  firstSeenAt: "2026-12-25T00:00:00Z", lastSeenAt: "2026-12-26T00:00:00Z", closedAt: null, status: "new", followUpOn: null, notes: null, favorite: false, foundFor: [],
};
const person = (id: string, name: string, pitch: Schemas["LeadPitch"]): Schemas["LeadPerson"] => ({ candidateId: id, name, currentTitle: "Accountant", pitch });
const PEOPLE = [
  person("cand_aina", "Aina Yusof", { state: "ok" }),
  person("cand_bea", "Bea Lim", { state: "works_there" }),
  person("cand_cara", "Cara Tan", { state: "on_their_job" }),
  person("cand_mei", "Mei Tan", { state: "pitched", at: "2026-12-20T03:00:00Z", byName: "Farah Aziz", forTitle: "Accounts Executive" }),
];
const contact = (id: string, fullName: string, over: Partial<Schemas["ContactSummary"]> = {}) => ({
  id, fullName, title: null, companyId: "comp_1", companyName: "Northwind Trading Sdn Bhd", email: `${id}@northwind.example`, status: "active", role: null, ...over,
});
const DRAFT: Schemas["LeadPitchDraft"] = {
  candidateName: "Aina Yusof", companyId: "comp_1", subject: "Senior Accountant: a candidate who could suit you",
  body: "Hi,\n\nI saw that Northwind Trading is hiring for its Senior Accountant role (Shah Alam). I have someone who could suit it.\n\nBest regards,",
};

function serve({ people = PEOPLE, openJob, contacts = [contact("cont_ravi", "Ravi Kumar"), contact("cont_siti", "Siti Aisyah", { role: "hr", title: "HR Manager" }), contact("cont_left", "Arif Rahman", { status: "left" })],
  theirs = ok({ items: contacts, nextCursor: null }), draft = ok(DRAFT), pitches = () => ok({ ...lead, status: "contacted", version: 4 }), permissions = PERMS, companyId = null,
  onJob = () => ok({ added: [], alreadyOn: [], notFound: [] }) }: {
  companyId?: string | null; people?: Schemas["LeadPerson"][]; openJob?: Schemas["LeadPeople"]["openJob"]; contacts?: unknown[]; theirs?: never; draft?: never; pitches?: () => never; onJob?: () => never; permissions?: Permission[];
} = {}) {
  const shown = { ...lead, companyId };
  const get = vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(
    path === "/v1/me" ? ok(testMe(permissions))
      : path === "/v1/settings/fields" ? ok(testFieldSettings())
        : path === "/v1/job-leads/{jobLeadId}/pitch-draft" ? draft
          : path === "/v1/job-leads/{jobLeadId}" ? ok({ ...shown, ad: null })
            : path === "/v1/contacts" ? theirs
              : path === "/v1/job-leads" ? ok({ items: [shown], nextCursor: null })
                : path === "/v1/email-templates" ? ok({ items: [], fields: [{ token: "[First name]", label: "First name" }] })
                  : ok({ items: [], nextCursor: null }),
  )) as never);
  const post = vi.spyOn(api, "POST").mockImplementation(((path: string, init?: { body?: { contactId?: string } }) => Promise.resolve(
    path === "/v1/job-leads/people" ? ok({ items: [{ leadId: lead.id, finding: false, people, ...(openJob ? { openJob } : {}) }] })
      : path === "/v1/job-leads/{jobLeadId}/pitches" ? pitches()
        : path === "/v1/email-previews" ? ok({ subject: "", bodyHtml: "", missing: [], fieldValues: init?.body?.contactId === "cont_siti" ? { "[First name]": "Siti" } : {}, withheldFields: [] })
          : path === "/v1/jobs/{jobId}/applications/batch" ? onJob()
            : ok({ id: "jo_1" }),
  )) as never);
  return { get, post, calls: (path: string) => (post.mock.calls as unknown[][]).filter((c) => c[0] === path) };
}

const panel = async () => {
  fireEvent.click(await screen.findByRole("button", { name: "Senior Accountant" }));
  return within(await screen.findByRole("region", { name: "Your candidates for this ad" }));
};

describe("pitching a lead's candidates to its company (1.283.0)", () => {
  it("says of each candidate whether they can be pitched, or why not, and who pitched them", async () => {
    serve();
    renderWithClient(<JobLeads permissions={PERMS} titleId="t" />);
    const list = await panel();
    expect(await list.findByRole("button", { name: "Pitch Aina Yusof to Northwind Trading" })).toBeTruthy();
    expect(list.getAllByRole("button", { name: /^Pitch / }), "only who can be").toHaveLength(1);
    expect(list.getByText("Works there")).toBeTruthy();
    expect(list.getByText("Was on a job of theirs")).toBeTruthy();
    expect(list.getByText("Pitched 20 Dec 2026 by Farah Aziz for Accounts Executive")).toBeTruthy();
    expect(pitchedLine({ state: "pitched" })).toBe("Pitched");
    cleanup();

    serve();
    renderWithClient(<JobLeads permissions={PERMS.filter((p) => p !== "leads:manage")} titleId="t" />);
    const read = await panel();
    await read.findByText("Works there");
    expect(read.queryByRole("button", { name: /^Pitch / }), "not for who may only read leads").toBeNull();
    cleanup();

    serve({ openJob: { id: "jo_9", title: "Senior Accountant (KL)" } });
    renderWithClient(<JobLeads permissions={PERMS} titleId="t" />);
    const has = await panel();
    expect((await has.findByRole("link", { name: "Senior Accountant (KL)" })).getAttribute("href")).toBe("#/jobs/jo_9");
    expect(has.queryByRole("button", { name: /^Pitch / }), "put on the job there is").toBeNull();
  });

  it("opens the email to the company's HR contact with the draft in it, and once sent keeps the pitch on the lead", async () => {
    const { calls } = serve();
    renderWithClient(<JobLeads permissions={PERMS} titleId="t" />);
    fireEvent.click(await (await panel()).findByRole("button", { name: "Pitch Aina Yusof to Northwind Trading" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Pitch Aina Yusof to Northwind Trading" }));
    const to = await dialog.findByLabelText<HTMLSelectElement>("Send to");
    expect([...to.options].map((o) => o.textContent)).toEqual(["Siti Aisyah, HR Manager · cont_siti@northwind.example", "Ravi Kumar · cont_ravi@northwind.example", "Another way (copy the message)"]);
    const form = within(await dialog.findByRole("form", { name: "Write email" }));
    expect(form.getByRole<HTMLInputElement>("textbox", { name: "Subject" }).value).toBe(DRAFT.subject);
    const message = form.getByRole("textbox", { name: "Message" });
    await waitFor(() => { expect(message.textContent).toMatch(/^Hi Siti\u200b?,/); });
    expect(form.getByText("Candidates and CVs (1)"), "their CV can go with it").toBeTruthy();
    expect(calls("/v1/job-leads/{jobLeadId}/pitches"), "nothing kept by opening it").toHaveLength(0);
    leaveFilePicker(screen.getByRole("dialog"));
    await new Promise((resolve) => { setTimeout(resolve, 30); });
    expect(screen.queryByRole("dialog"), "Cancel in the file picker leaves it open").toBeTruthy();
    fireEvent.click(form.getByRole("button", { name: "Send" }));
    await waitFor(() => { expect(calls("/v1/emails")).toHaveLength(1); });
    const sent = (calls("/v1/emails")[0]?.[1] as { body: Record<string, unknown> }).body;
    expect(sent).toMatchObject({ contactId: "cont_siti", to: ["cont_siti@northwind.example"], candidates: [{ candidateId: "cand_aina" }], cvs: [] });
    expect(JSON.stringify(sent), "never their name").not.toContain("Aina");
    await waitFor(() => { expect(screen.queryByRole("dialog")).toBeNull(); });
    expect(calls("/v1/job-leads/{jobLeadId}/pitches")).toEqual([["/v1/job-leads/{jobLeadId}/pitches", { params: { path: { jobLeadId: lead.id } }, body: { candidateId: "cand_aina" } }]]);
  });

  it("sent but not kept on the lead (the connection, say), it says so and keeps it when asked, sending nothing again", async () => {
    let up = false;
    const { calls } = serve({ pitches: () => (up ? ok(lead) : failure("INTERNAL", "Something went wrong.")) });
    renderWithClient(<JobLeads permissions={PERMS} titleId="t" />);
    fireEvent.click(await (await panel()).findByRole("button", { name: "Pitch Aina Yusof to Northwind Trading" }));
    const send = await screen.findByRole<HTMLButtonElement>("button", { name: "Send" });
    await waitFor(() => { expect(send.disabled, "their CVs are listed").toBe(false); });
    fireEvent.click(send);
    const again = await screen.findByRole("button", { name: "Note it on the lead" });
    expect(screen.getByText("The message went out, but the lead does not say so yet.")).toBeTruthy();
    expect(screen.queryByRole("form", { name: "Write email" }), "sent once").toBeNull();
    up = true;
    fireEvent.click(again);
    await waitFor(() => { expect(screen.queryByRole("dialog")).toBeNull(); });
    expect(calls("/v1/emails")).toHaveLength(1);
  });

  it("with nobody to write to, offers Find HR, or the message to copy and mark as sent", async () => {
    const { calls } = serve({ contacts: [] });
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    renderWithClient(<JobLeads permissions={PERMS} titleId="t" />);
    fireEvent.click(await (await panel()).findByRole("button", { name: "Pitch Aina Yusof to Northwind Trading" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Pitch Aina Yusof to Northwind Trading" }));
    expect(await dialog.findByText("No one at Northwind Trading has an email in HyPlug yet. Find HR, or send it another way.")).toBeTruthy();
    fireEvent.click(dialog.getByRole("button", { name: "Copy" }));
    await waitFor(() => { expect(writeText).toHaveBeenCalledWith(`${DRAFT.body}\n${testMe(PERMS).user.name}`); });
    fireEvent.click(await dialog.findByRole("button", { name: "I sent it" }));
    await waitFor(() => { expect(screen.queryByRole("dialog")).toBeNull(); });
    expect(calls("/v1/job-leads/{jobLeadId}/pitches")).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: "Pitch Aina Yusof to Northwind Trading" }));
    fireEvent.click(await within(await screen.findByRole("dialog", { name: "Pitch Aina Yusof to Northwind Trading" })).findByRole("button", { name: "Find HR" }));
    expect(await screen.findByRole("complementary", { name: "Find HR for Northwind Trading" })).toBeTruthy();
  });

  it("someone whose role cannot send emails is told so, not that there is nobody to write to", async () => {
    const permissions = PERMS.filter((p) => p !== "emails:send");
    serve({ permissions });
    renderWithClient(<JobLeads permissions={permissions} titleId="t" />);
    fireEvent.click(await (await panel()).findByRole("button", { name: "Pitch Aina Yusof to Northwind Trading" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Pitch Aina Yusof to Northwind Trading" }));
    expect(await dialog.findByText("Your role cannot send emails from HyPlug: copy the message, and send it another way.")).toBeTruthy();
    expect(dialog.queryByRole("button", { name: "Find HR" })).toBeNull();
    expect(dialog.getByRole("button", { name: "Copy" })).toBeTruthy();
  });

  it("closed, the address no longer asks for it (a reload shows the lead alone), and the same link opens it again", async () => {
    serve();
    const asks = "#/leads?lead=lead_1&pitch=cand_aina";
    window.location.hash = asks;
    renderWithClient(<JobLeads permissions={PERMS} titleId="t" />);
    const name = "Pitch Aina Yusof to Northwind Trading";
    const dialog = within(await screen.findByRole("dialog", { name }));
    expect(dialog.queryByText(/^Already pitched/)).toBeNull();
    fireEvent.click(dialog.getByRole("button", { name: "Close" }));
    await waitFor(() => { expect(screen.queryByRole("dialog", { name })).toBeNull(); });
    expect(window.location.hash).toBe("#/leads?lead=lead_1");
    window.location.hash = asks;
    expect(await screen.findByRole("dialog", { name })).toBeTruthy();
  });

  it("asked for again by an old link once they were pitched, it says so over the email, and when and by whom", async () => {
    serve({ people: [person("cand_aina", "Aina Yusof", { state: "pitched", at: "2026-12-20T03:00:00Z", byName: "Farah Aziz" }), ...PEOPLE.slice(1)] });
    window.location.hash = "#/leads?lead=lead_1&pitch=cand_aina";
    renderWithClient(<JobLeads permissions={PERMS} titleId="t" />);
    const dialog = within(await screen.findByRole("dialog", { name: "Pitch Aina Yusof to Northwind Trading" }));
    expect(await dialog.findByText("Already pitched to Northwind Trading on 20 Dec 2026 by Farah Aziz. Send this only if you mean to write again.")).toBeTruthy();
    expect(await dialog.findByRole("button", { name: "Send" }), "it is theirs to say").toBeTruthy();
  });

  it("when the company's contacts do not load it says that, not that there is nobody", async () => {
    serve({ theirs: failure("INTERNAL", "Something went wrong.") });
    renderWithClient(<JobLeads permissions={PERMS} titleId="t" />);
    fireEvent.click(await (await panel()).findByRole("button", { name: "Pitch Aina Yusof to Northwind Trading" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Pitch Aina Yusof to Northwind Trading" }));
    expect(await dialog.findByText("The contacts at Northwind Trading did not load: close this and try again, or send it another way.")).toBeTruthy();
    expect(dialog.queryByText(/^No one at/)).toBeNull();
  });

  it("opens from Today's address, and says why someone can no longer be pitched", async () => {
    serve({ draft: failure("JOB_LEAD_PITCH_OFF", "Northwind Trading has this job open in HyPlug: put Aina Yusof on it instead.", { reason: "has_job", jobId: "jo_9" }, 422) });
    window.location.hash = "#/leads?lead=lead_1&pitch=cand_aina";
    renderWithClient(<JobLeads permissions={PERMS} titleId="t" />);
    const dialog = within(await screen.findByRole("dialog", { name: /^Pitch / }));
    expect(await dialog.findByText(/has this job open in HyPlug: put Aina Yusof on it instead/)).toBeTruthy();
    expect(dialog.getByRole("link", { name: "Open the job" }).getAttribute("href")).toBe("#/jobs/jo_9");
    expect(dialog.queryByRole("form")).toBeNull();
    fireEvent.click(dialog.getByRole("button", { name: "Close" }));
    await waitFor(() => { expect(screen.queryByRole("dialog")).toBeNull(); });
    expect(screen.getByRole("complementary", { name: "Lead: Senior Accountant at Northwind Trading" }), "the lead stays open").toBeTruthy();
  });

  it("a job made from the lead takes whom its company was pitched, unless unticked", async () => {
    const pitched = [person("cand_aina", "Aina Yusof", { state: "pitched", at: "2026-12-26T03:00:00Z" }), person("cand_ravi", "Ravi Kumar", { state: "pitched" }), ...PEOPLE.slice(1)];
    const { calls } = serve({ people: pitched, companyId: "comp_1" });
    renderWithClient(<JobLeads permissions={PERMS} titleId="t" />);
    await (await panel()).findByRole("link", { name: "Aina Yusof" });
    const create = screen.getByRole("button", { name: "Create job from this lead" });
    await waitFor(() => { expect(create.hasAttribute("disabled")).toBe(false); });
    fireEvent.click(create);
    expect(window.location.hash).toBe("#/jobs");
    cleanup();

    renderWithClient(<JobList canCreate />);
    const form = within(await screen.findByRole("form", { name: "Add job" }));
    const ticks = await form.findByRole("group", { name: "Whom you pitched for it" });
    expect(within(ticks).getAllByRole("checkbox"), "not Mei, pitched for another ad").toHaveLength(2);
    fireEvent.click(within(ticks).getByRole("checkbox", { name: /Put Ravi Kumar on it/ }));
    fireEvent.click(form.getByRole("button", { name: "Add job" }));
    await waitFor(() => { expect(calls("/v1/jobs/{jobId}/applications/batch")).toEqual([["/v1/jobs/{jobId}/applications/batch", { params: { path: { jobId: "jo_1" } }, body: { candidateIds: ["cand_aina"] } }]]); });
    expect(sentBody({ mock: { calls: calls("/v1/jobs") } })).toMatchObject({ jobLeadId: lead.id, companyId: "comp_1", title: "Senior Accountant" });
    await waitFor(() => { expect(window.location.hash).toBe("#/jobs/jo_1"); });
  });

  it("a job added whose people could not go on it says whom to add by hand, and is not added twice", async () => {
    const { calls } = serve({ people: [person("cand_aina", "Aina Yusof", { state: "pitched" })], companyId: "comp_1", onJob: () => failure("INTERNAL", "Something went wrong.") });
    const told = vi.spyOn(window, "alert").mockImplementation(() => undefined);
    renderWithClient(<JobLeads permissions={PERMS} titleId="t" />);
    await (await panel()).findByRole("link", { name: "Aina Yusof" });
    const create = screen.getByRole("button", { name: "Create job from this lead" });
    await waitFor(() => { expect(create.hasAttribute("disabled")).toBe(false); });
    fireEvent.click(create);
    cleanup();
    renderWithClient(<JobList canCreate />);
    const form = within(await screen.findByRole("form", { name: "Add job" }));
    await form.findByRole("group", { name: "Whom you pitched for it" });
    fireEvent.click(form.getByRole("button", { name: "Add job" }));
    await waitFor(() => { expect(told).toHaveBeenCalledWith("The job is added, but Aina Yusof could not be put on it. Add them on the job's page."); });
    await waitFor(() => { expect(window.location.hash).toBe("#/jobs/jo_1"); });
    expect(calls("/v1/jobs")).toHaveLength(1);
  });
});
