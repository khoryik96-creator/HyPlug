import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import type { Permission } from "../../api/client";
import { failure, leaveFilePicker, RECRUITER, renderWithClient, sentBody } from "../../test-utils";
import { localDay } from "../noteDates";
import { FACT, ROWS, serveToday } from "./todayFixtures";
import { TodayList } from "./TodayList";

beforeAll(() => { // jsdom has no modal dialogs
  if (typeof HTMLDialogElement.prototype.showModal !== "function") {
    Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value(this: HTMLDialogElement) { this.open = true; } });
  }
  if (typeof HTMLDialogElement.prototype.close !== "function") {
    Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value(this: HTMLDialogElement) { this.open = false; } });
  }
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });

const PERMS: Permission[] = [...RECRUITER, "today:read", "emails:send", "notes:create", "pipeline:update", "leads:manage"];
const row = (name: RegExp) => screen.getByRole("listitem", { name });
/** Its row in the list itself (a done one is beside it, under Done today). */
const listed = (name: RegExp) => within(screen.getByRole("region", { name: "Today" })).queryByRole("listitem", { name });
const filter = (name: RegExp) => screen.getByRole("button", { name });
const marks = (post: ReturnType<typeof serveToday>["post"]) =>
  (post.mock.calls as unknown[][]).filter((c) => c[0] === "/v1/today/marks").map((c) => (c[1] as { body: unknown }).body);

const dones = () => screen.getAllByRole<HTMLButtonElement>("button", { name: /^Done:/ });
/** Once the rows can be pressed again after a press. */
const settled = () => waitFor(() => { expect(dones()[0]?.disabled).toBe(false); });

async function shown(perms = PERMS) {
  const server = serveToday(perms);
  renderWithClient(<TodayList permissions={perms} />);
  await screen.findByRole("heading", { name: /^Today/ });
  return server;
}

describe("the Today list", () => {
  it("shows one Done for a task on no record (Bola's Remind me), whose main button is Done", async () => {
    const own = { key: "task:task_9", kind: "task", category: "tasks", label: "Task", at: "2026-12-13T01:00:00Z", due: "2026-12-13",
      title: [{ text: "15:00 Talk to the team about the Q1 plan", strong: false }], why: "Due today",
      fact: FACT, action: { kind: "done", label: "Done", href: "#/" }, choices: ["done", "later"], refs: { taskId: "task_9" } } as (typeof ROWS)[number];
    const { post } = serveToday(PERMS, [own]);
    renderWithClient(<TodayList permissions={PERMS} />);
    const mine = await screen.findByRole("listitem", { name: /Q1 plan/ });
    expect(within(mine).getAllByRole("button", { name: /^Done/ })).toHaveLength(1);
    expect(within(mine).getByRole("button", { name: /^Later:/ })).toBeTruthy();
    const done = within(mine).getByRole("button", { name: /^Done:/ });
    expect(done.className, "its main button, where every row has its Done").toBe("td-main td-finish");
    fireEvent.click(done);
    await waitFor(() => { expect(marks(post)).toEqual([{ key: "task:task_9", mark: "done", fact: FACT }]); });
  });

  it("lists what needs you best first, with each row's tag, words, draft and buttons, and filters it by kind", async () => {
    const { get } = await shown();
    expect(screen.getByRole("heading", { name: "Today 9" })).toBeTruthy();
    expect(screen.getByText(/^Best first · updated just now$/)).toBeTruthy();
    expect(filter(/^All 9$/).getAttribute("aria-pressed")).toBe("true");
    expect(["Candidates 4", "Clients 3", "Approvals 1", "Tasks 1"].map((n) => filter(new RegExp(`^${n}$`)).getAttribute("aria-pressed"))).toEqual(["false", "false", "false", "false"]);

    const names = screen.getAllByRole("listitem").map((li) => li.getAttribute("aria-label"));
    expect(names[0]).toBe("Nurul Huda's offer for Finance Manager · Maju Foods Bhd ends tomorrow");
    expect(names).toHaveLength(9);
    const offer = row(/Nurul Huda's offer/);
    expect(within(offer).getByText("Offer ends").className).toBe("td-kind k-urgent");
    expect(within(offer).getByText("tomorrow").tagName, "what matters in bold").toBe("B");
    expect(within(offer).getByRole("button", { name: "Call Nurul" })).toBeTruthy();
    expect(within(offer).getByRole("button", { name: /^Done:/ })).toBeTruthy();
    expect(within(offer).getByRole("button", { name: /^Later:/ }).textContent).toBe("Later ▾");

    const answer = row(/approved Farid Hassan/);
    expect(within(answer).getByText("Client answered").className).toContain("k-client");
    expect(within(answer).getByText(/^Message to Farid ready: "Hi Farid, Good news: Maju Foods Bhd would like/).className).toBe("td-draft");
    expect(within(row(/Mei Tan/)).getByText(/^Chaser drafted: "Hi Mei, Any thoughts/)).toBeTruthy();
    expect(within(row(/Mei Tan/)).getByRole("button", { name: /^Stop:/ })).toBeTruthy();
    expect(within(row(/Aisyah Rahman/)).getByRole("button", { name: /^Not a fit:/ })).toBeTruthy();
    expect(within(row(/Priya Nair/)).getByText(/^Interview \d/), "an interview's tag says when").toBeTruthy();
    expect(within(row(/Priya Nair/)).getByRole("link", { name: "Open" }).getAttribute("href")).toBe("#/candidates/cand_priya");
    expect(within(row(/emails from/)).getByRole("link", { name: "Review" }).getAttribute("href")).toBe("#/automations");
    expect(within(row(/Sinar Kapital/)).getByRole("link", { name: "Follow up" }).getAttribute("href")).toBe("#/leads/today");
    expect(within(row(/Sinar Kapital/)).queryByText(/drafted/), "a lead's note is drafted on Leads › Today").toBeNull();

    const side = screen.getByRole("complementary", { name: "Done today" });
    expect(side.textContent).toContain("6 of 15");
    expect(within(side).getByRole("progressbar").getAttribute("aria-valuenow")).toBe("40");
    expect(side.textContent).toContain("2 put off until tomorrow");

    fireEvent.click(filter(/^Clients 3$/));
    await waitFor(() => { expect(screen.getAllByRole("listitem")).toHaveLength(3); });
    expect(get).toHaveBeenCalledWith("/v1/today", { params: { query: { category: "clients" } } });
    expect(filter(/^Clients 3$/).getAttribute("aria-pressed")).toBe("true");
    expect(filter(/^All 9$/), "the counts stay the whole list's").toBeTruthy();
  });

  it("Done, Later and Stop mark the row: it leaves at once, the counts follow, and Undo brings it back", async () => {
    const { post, del } = await shown();
    fireEvent.click(within(row(/Nurul Huda's offer/)).getByRole("button", { name: /^Done:/ }));
    await waitFor(() => { expect(listed(/Nurul Huda's offer/)).toBeNull(); });
    expect(filter(/^All 8$/)).toBeTruthy();
    expect(filter(/^Candidates 3$/)).toBeTruthy();
    expect(screen.getByRole("complementary", { name: "Done today" }).textContent).toContain("7 of 15");
    await waitFor(() => { expect(marks(post)).toEqual([{ key: "offer_ends:off_1", mark: "done", fact: FACT }]); });
    expect(screen.getByRole("status").textContent).toContain("Done: Nurul Huda's offer");

    await settled();
    fireEvent.click(within(row(/Aisyah Rahman/)).getByRole("button", { name: /^Later:/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Tomorrow" }));
    await waitFor(() => { expect(screen.queryByRole("listitem", { name: /Aisyah Rahman/ })).toBeNull(); });
    await waitFor(() => { expect(marks(post)[1]).toEqual({ key: "new_applicant:appl_aisyah", mark: "later", later: "tomorrow" }); });
    await waitFor(() => { expect(screen.getByRole("complementary", { name: "Done today" }).textContent).toContain("3 put off until tomorrow"); });
    expect(filter(/^All 7$/)).toBeTruthy();

    await settled();
    fireEvent.click(within(row(/Mei Tan/)).getByRole("button", { name: /^Stop:/ }));
    await waitFor(() => { expect(marks(post)[2]).toEqual({ key: "client_quiet:link_1", mark: "stop" }); });
    await waitFor(() => { expect(filter(/^Clients 2$/)).toBeTruthy(); });

    await settled();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => { expect(del).toHaveBeenCalledWith("/v1/today/marks", { params: { query: { key: "client_quiet:link_1" } } }); });
    expect(await screen.findByRole("listitem", { name: /Mei Tan/ })).toBeTruthy();
  });

  it("has a Done on every row, last and in the same place, with a mouse or the keyboard", async () => {
    await shown();
    for (const li of screen.getAllByRole("listitem")) {
      const act = li.querySelector(".td-act");
      expect(within(li).getAllByRole("button", { name: /^Done:/ }), li.getAttribute("aria-label") ?? "").toHaveLength(1);
      expect(act?.lastElementChild?.textContent).toBe("Done");
      expect(act?.lastElementChild?.className).toContain("td-finish");
    }
    // From the keyboard (a click with no pointer), the focus goes on to the next row's Done.
    const [first, second] = screen.getAllByRole("button", { name: /^Done:/ });
    first?.focus();
    if (first) fireEvent.click(first, { detail: 0 });
    await waitFor(() => { expect(listed(/Nurul Huda's offer/)).toBeNull(); });
    await waitFor(() => { expect(document.activeElement?.getAttribute("aria-label")).toBe(second?.getAttribute("aria-label")); });
    // Enter held down there presses again and again: one press is one row.
    const next = document.activeElement as HTMLElement;
    expect(fireEvent.keyDown(next, { key: "Enter", repeat: true }), "it does nothing").toBe(false);
    expect(fireEvent.keyDown(next, { key: "Enter" })).toBe(true);
  });

  it("a double click on Done marks one row, not the next that came up under the pointer", async () => {
    const { get, post } = await shown();
    const reads = () => (get.mock.calls as unknown[][]).filter((c) => c[0] === "/v1/today").length;
    fireEvent.click(dones()[0] as HTMLElement);
    await waitFor(() => { expect(listed(/Nurul Huda's offer/)).toBeNull(); });
    await waitFor(() => { expect(reads()).toBe(2); }); // the server has answered and the list is read again
    await new Promise((r) => setTimeout(r, 250));
    fireEvent.click(dones()[0] as HTMLElement); // the second click, where the first was
    await new Promise((r) => setTimeout(r, 50));
    expect(marks(post)).toEqual([{ key: "offer_ends:off_1", mark: "done", fact: FACT }]);
    expect(listed(/approved Farid Hassan/)).toBeTruthy();
    await settled();
    fireEvent.click(dones()[0] as HTMLElement); // a press of its own
    await waitFor(() => { expect(marks(post)).toHaveLength(2); });
    expect(marks(post)[1]).toMatchObject({ key: "client_answer:ans_1" });
  });

  it("says after Done what is still to do elsewhere, with Undo, and never asks first", async () => {
    const { post, del } = await shown();
    fireEvent.click(within(row(/emails from/)).getByRole("button", { name: /^Done:/ }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect((await screen.findByRole("status")).textContent).toBe('Off your list. The 3 emails from "Not progressing" still wait for your OK. Undo');
    await waitFor(() => { expect(marks(post)).toEqual([{ key: "automation_approval:aut_1:job_1", mark: "done", fact: FACT }]); });
    const undo = screen.getByRole("button", { name: "Undo" });
    await waitFor(() => { expect((undo as HTMLButtonElement).disabled).toBe(false); });
    fireEvent.click(undo);
    await waitFor(() => { expect(del).toHaveBeenCalledWith("/v1/today/marks", { params: { query: { key: "automation_approval:aut_1:job_1" } } }); });
  });

  it("lists what was done today beside the list, newest first, and Put back returns it", async () => {
    const { del } = await shown();
    const side = () => screen.getByRole("complementary", { name: "Done today" });
    expect(within(side()).queryAllByRole("listitem")).toHaveLength(0);
    const press = async (name: RegExp, button: RegExp, left: number) => {
      fireEvent.click(within(row(name)).getByRole("button", { name: button }));
      await waitFor(() => { expect(filter(new RegExp(`^All ${String(left)}$`))).toBeTruthy(); });
      await waitFor(() => { expect((screen.getAllByRole("button", { name: /^Done:/ })[0] as HTMLButtonElement).disabled).toBe(false); });
    };
    await press(/Nurul Huda's offer/, /^Done:/, 8);
    await press(/Aisyah Rahman/, /^Not a fit:/, 7);
    await press(/Sinar Kapital/, /^Done:/, 6);
    const done = within(side()).getAllByRole("listitem");
    expect(done.map((li) => li.getAttribute("aria-label"))).toEqual(["Follow up Sinar Kapital about Accountant", "Aisyah Rahman applied for Finance Manager · Maju Foods Bhd",
      "Nurul Huda's offer for Finance Manager · Maju Foods Bhd ends tomorrow"]);
    expect(side().textContent).toContain("9 of 15");
    expect(done[0]?.textContent, "a lead's Sent in its own word").toContain("Sent · ");
    expect(done[1]?.textContent).toContain("Not a fit · ");
    expect(within(done[2] as HTMLElement).getByRole("link").getAttribute("href")).toBe("#/candidates/cand_nurul");
    expect(done.map((li) => within(li).queryAllByRole("button", { name: /^Put back:/ }).length), "only where it can be").toEqual([0, 0, 1]);

    fireEvent.click(within(side()).getByRole("button", { name: /^Put back: Nurul Huda's offer/ }));
    await waitFor(() => { expect(del).toHaveBeenCalledWith("/v1/today/marks", { params: { query: { key: "offer_ends:off_1" } } }); });
    await waitFor(() => { expect(within(side()).getAllByRole("listitem")).toHaveLength(2); });
    expect(await screen.findByRole("listitem", { name: /Nurul Huda's offer/ })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Archive" }).getAttribute("href")).toBe("#/today/archive");
  });

  it("puts a row back, and says why, when its Done did not go through", async () => {
    const { post } = await shown();
    post.mockResolvedValueOnce(failure("CONFLICT_STALE_VERSION", "Someone changed this lead since you opened it.", undefined, 409));
    fireEvent.click(within(row(/Sinar Kapital/)).getByRole("button", { name: /^Done:/ }));
    expect(await screen.findByText(/Someone changed this lead/)).toBeTruthy();
    await waitFor(() => { expect(row(/Sinar Kapital/).className).toBe("td-row"); });
    expect(screen.queryByRole("status"), "nothing was done").toBeNull();
  });

  it("Not a fit closes the application; a lead's Done is its follow-up sent, and its In 2 days and Stop are its own", async () => {
    const { post, patch } = await shown();
    fireEvent.click(within(row(/Aisyah Rahman/)).getByRole("button", { name: /^Not a fit:/ }));
    await waitFor(() => { expect(marks(post)).toEqual([{ key: "new_applicant:appl_aisyah", mark: "not_a_fit", version: 1 }]); });
    expect(screen.queryByRole("button", { name: "Undo" }), "the application is closed: opened again on its job").toBeNull();
    const lead = row(/Sinar Kapital/);
    await waitFor(() => { expect(within(lead).getByRole<HTMLButtonElement>("button", { name: /^Later:/ }).disabled).toBe(false); });
    fireEvent.click(within(lead).getByRole("button", { name: /^Later:/ }));
    await waitFor(() => { expect(sentBody(patch)).toEqual({ version: 4, followUpOn: localDay(2, new Date(), "Asia/Kuala_Lumpur") }); });
    expect(marks(post), "its Later is not a mark").toHaveLength(1);
    cleanup(); vi.restoreAllMocks();

    const again = await shown();
    fireEvent.click(within(row(/Sinar Kapital/)).getByRole("button", { name: /^Done:/ }));
    await waitFor(() => { expect(marks(again.post)).toEqual([{ key: "lead_follow_up:lead_1", mark: "done", fact: FACT, version: 4 }]); });
    expect(screen.getByRole("status").textContent.trim()).toBe("The follow-up to Sinar Kapital counts as sent.");
  });

  it("a lead's In 2 days counts from the agency's day, as Leads › Today does, whatever this computer's day", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-13T20:00:00Z")); // 13 Dec here (UTC), already 4am on the 14th in Kuala Lumpur
    const at = ROWS.map((r) => (r.kind === "interview" ? { ...r, at: "2026-12-13T21:00:00Z" } : r));
    const { patch } = serveToday(PERMS, at);
    renderWithClient(<TodayList permissions={PERMS} />);
    await within(await screen.findByRole("listitem", { name: /Priya Nair/ })).findByText(/^Interview 5:00/); // the agency's zone is known
    fireEvent.click(within(row(/Sinar Kapital/)).getByRole("button", { name: /^Later:/ }));
    await waitFor(() => { expect(sentBody(patch)).toEqual({ version: 4, followUpOn: "2026-12-16" }); });
  });

  it("Call copies the person's number first and never dials", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    const { get } = await shown();
    fireEvent.click(within(row(/Nurul Huda's offer/)).getByRole("button", { name: "Call Nurul" }));
    const numbers = await screen.findByRole("group", { name: "Numbers for Nurul Huda" });
    await waitFor(() => { expect(writeText).toHaveBeenCalledWith("+60 12-345 6789"); });
    expect(get).toHaveBeenCalledWith("/v1/candidates/{candidateId}", { params: { path: { candidateId: "cand_nurul" } } });
    expect(within(numbers).getByRole("status").textContent).toBe("Copied: paste it in your phone");
    expect(within(numbers).getByRole("button", { name: "+60 12-345 6789: copy phone number" })).toBeTruthy();
    expect(document.querySelector('a[href^="tel:"]'), "no tap-to-call").toBeNull();
  });

  it("Send chaser opens the email composer to the client's contact with the draft in it; once sent, the row is put off", async () => {
    const { post } = await shown();
    fireEvent.click(within(row(/Mei Tan/)).getByRole("button", { name: "Send chaser" }));
    const dialog = await screen.findByRole("dialog", { name: "Email Mei Tan" });
    const form = await within(dialog).findByRole("form", { name: "Write email" });
    expect(within(form).getByRole<HTMLInputElement>("textbox", { name: "Subject" }).value).toBe("Finance Manager: the shortlist I sent");
    expect(within(form).getByText(/Any thoughts on the 3 profiles/)).toBeTruthy();
    expect(marks(post), "nothing sent or marked by opening it").toEqual([]);
    leaveFilePicker(dialog);
    await new Promise((resolve) => { setTimeout(resolve, 30); });
    expect(dialog.isConnected, "Cancel in the file picker leaves it open").toBe(true);
    fireEvent.click(within(form).getByRole("button", { name: "Send" }));
    await waitFor(() => { expect(post).toHaveBeenCalledWith("/v1/emails", expect.anything()); });
    expect(sentBody(post, (post.mock.calls as unknown[][]).findIndex((c) => c[0] === "/v1/emails"))).toMatchObject({ contactId: "cont_mei", to: ["mei.tan@maju.example"] });
    await waitFor(() => { expect(marks(post)).toEqual([{ key: "client_quiet:link_1", mark: "later", later: "tomorrow" }]); });
  });

  it("Tell offers the candidate's email or WhatsApp with the message filled in", async () => {
    await shown();
    fireEvent.click(within(row(/approved Farid Hassan/)).getByRole("button", { name: "Tell Farid" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "By email" }));
    const form = await within(await screen.findByRole("dialog", { name: /^Email / })).findByRole("form", { name: "Write email" });
    expect(within(form).getByRole<HTMLInputElement>("textbox", { name: "Subject" }).value).toBe("Good news about the Finance Manager role");
    cleanup();

    await shown(PERMS.filter((p) => p !== "emails:send"));
    const answer = row(/approved Farid Hassan/);
    expect(within(answer).queryByRole("button", { name: /Tell/ }), "who may not send opens the candidate").toBeNull();
    expect(within(answer).getByRole("link", { name: "Open" }).getAttribute("href")).toBe("#/candidates/cand_farid");
  });

  it("says calmly when nothing needs you", async () => {
    serveToday(PERMS, []);
    renderWithClient(<TodayList permissions={PERMS} />);
    expect(await screen.findByText("Nothing needs you right now.")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Today" })).toBeTruthy();
    expect(screen.getByRole("complementary", { name: "Done today" }).textContent).toContain("6 of 6");
    expect(ROWS.length).toBe(9);
  });
});
