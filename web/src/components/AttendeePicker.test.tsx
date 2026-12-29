// Who else joined a client meeting or internal interview (1.155.0): picked on
// the page, kept through a reload, sent with the note, shown on the saved
// note and changeable there; credited to each, and once in a team's total.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Note, type Schemas } from "../api/client";
import { setToken } from "../auth";
import { ContactCall } from "../pages/ContactCall";
import { CandidateCall } from "../pages/ReferenceCheck";
import { A_SAVE_KEY, ok, renderWithClient, sentBody, testCandidate, testFieldSettings } from "../test-utils";
import { ACTIVITIES, sumRows } from "./ActivityProgress";
import { RESTORED } from "./callDraft";
import { Timeline } from "./Timeline";

const ME = "usr_01aina0000000000000000000a";
const tokenOf = (sub: string) => `h.${btoa(JSON.stringify({ tid: "tnt_1", sub, jti: `sess_${sub}`, exp: 4_000_000_000 })).replace(/=+$/, "")}.s`;
const person = (n: number, name: string, seesSensitive = true) => ({ id: `usr_01team00000000000000000${String(n).padStart(3, "0")}`, name, seesSensitive });
const TEAM = [
  { id: ME, name: "Aina Zulkifli", seesSensitive: true }, // the writer: credited already
  person(1, "Ben Lee"), person(2, "Chong Wei Ming"), person(3, "Daniel Tan", false), person(4, "Farah Aziz"),
];
const contact = { id: "cont_01jbz6w0m0k8q9x2r3s4t5v6w7", fullName: "Aisyah Rahman", companyName: "Maju Foods", version: 1 };
const candidate = testCandidate({ fullName: "Nurul Huda" });

function mockGets(team = TEAM) {
  return vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/settings/fields" ? testFieldSettings() : path === "/v1/notes/mentionable" ? { items: team }
      : path.startsWith("/v1/contacts") ? contact : candidate,
  ))) as never);
}

const picker = () => screen.getByRole("combobox", { name: "Colleagues who joined" });
const options = () => within(screen.getByRole("listbox", { name: "Colleagues to add" })).getAllByRole("option").map((o) => o.textContent);
async function pick(name: string) {
  fireEvent.focus(picker());
  fireEvent.change(picker(), { target: { value: name.split(" ")[0] } });
  fireEvent.mouseDown(await screen.findByRole("option", { name: new RegExp(name) }));
}

beforeEach(() => { setToken(tokenOf(ME)); });
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  sessionStorage.clear();
  window.location.hash = "";
});

describe("who joined a client meeting", () => {
  it("picks three colleagues, never the writer, and saves them with the meeting", async () => {
    mockGets();
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "note_1" }));
    renderWithClient(<ContactCall contactId={contact.id} type="meeting" permissions={["notes:create"]} />);
    fireEvent.focus(await screen.findByRole("combobox", { name: "Colleagues who joined" }));
    await waitFor(() => { expect(options()).toEqual(["BLBen Lee", "CWChong Wei Ming", "DTDaniel Tan", "FAFarah Aziz"]); });
    expect(screen.queryByText(/told in their bell/), "nobody picked yet").toBeNull();
    await pick("Ben Lee");
    expect(screen.getByText("Whoever you add is told in their bell once it is saved, and it counts on their dashboard too.")).toBeTruthy();
    await pick("Farah Aziz");
    await pick("Chong Wei Ming");
    expect(screen.getAllByRole("button", { name: /^Remove / }).map((b) => b.getAttribute("aria-label")))
      .toEqual(["Remove Ben Lee", "Remove Farah Aziz", "Remove Chong Wei Ming"]);
    fireEvent.focus(picker());
    fireEvent.change(picker(), { target: { value: "" } });
    expect(options(), "picked: not offered again").toEqual(["DTDaniel Tan"]);
    fireEvent.change(screen.getByLabelText("Who attended"), { target: { value: "Aisyah and their finance director" } });
    fireEvent.click(screen.getByRole("button", { name: "Save the client meeting" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(sentBody(post)).toEqual({ saveKey: A_SAVE_KEY,
      subjectType: "contact", subjectId: contact.id, kind: "client_meeting", sensitive: false,
      body: "Who attended: Aisyah and their finance director", attendees: [TEAM[1]?.id, TEAM[4]?.id, TEAM[2]?.id],
    });
  });

  it("takes someone off, and allows at most ten", async () => {
    const many = Array.from({ length: 11 }, (_, i) => person(i + 10, `Colleague ${String(i + 1).padStart(2, "0")}`));
    mockGets([TEAM[0] as never, ...many]);
    renderWithClient(<ContactCall contactId={contact.id} type="meeting" permissions={["notes:create"]} />);
    fireEvent.focus(await screen.findByRole("combobox", { name: "Colleagues who joined" }));
    for (let i = 0; i < 10; i += 1) fireEvent.mouseDown((await screen.findAllByRole("option"))[0] as HTMLElement);
    expect(picker()).toHaveProperty("disabled", true);
    expect(picker().getAttribute("placeholder")).toBe("At most 10");
    fireEvent.click(screen.getByRole("button", { name: "Remove Colleague 01" }));
    expect(picker()).toHaveProperty("disabled", false);
    expect(screen.getAllByRole("button", { name: /^Remove / })).toHaveLength(9);
  });

  it("is not on a business development call", async () => {
    mockGets();
    renderWithClient(<ContactCall contactId={contact.id} type="bd" permissions={["notes:create"]} />);
    await screen.findByLabelText("Other notes");
    expect(screen.queryByRole("combobox", { name: "Colleagues who joined" })).toBeNull();
  });
});

describe("who joined an internal interview", () => {
  it("is kept through a reload of the page, until saved", async () => {
    mockGets();
    renderWithClient(<CandidateCall candidateId={candidate.id} type="interview" permissions={["notes:create"]} />);
    await screen.findByRole("combobox", { name: "Colleagues who joined" });
    await pick("Ben Lee");
    await pick("Daniel Tan");
    cleanup(); // the page goes, as on a reload

    renderWithClient(<CandidateCall candidateId={candidate.id} type="interview" permissions={["notes:create"]} />);
    await waitFor(() => { expect(screen.getAllByRole("button", { name: /^Remove / })).toHaveLength(2); });
    expect(screen.getByRole("status").textContent).toBe(RESTORED);
    expect(await screen.findByRole("button", { name: "Remove Daniel Tan" }), "by name").toBeTruthy();
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "note_1" }));
    fireEvent.change(screen.getByLabelText("Other notes"), { target: { value: "Strong on data pipelines" } });
    fireEvent.click(screen.getByRole("button", { name: "Save the internal interview" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(sentBody(post)).toMatchObject({ kind: "internal_interview", attendees: [TEAM[1]?.id, TEAM[3]?.id] });
  });

  it("offers only who may read it when it is sensitive", async () => {
    mockGets();
    renderWithClient(<CandidateCall candidateId={candidate.id} type="interview" permissions={["notes:create", "notes.sensitive:read"]} />);
    await screen.findByRole("combobox", { name: "Colleagues who joined" });
    await pick("Daniel Tan");
    fireEvent.click(screen.getByLabelText(/Sensitive note/));
    expect(screen.getByRole("alert").textContent).toBe("Daniel Tan cannot read sensitive notes: remove them, or untick Sensitive.");
    fireEvent.focus(picker());
    fireEvent.change(picker(), { target: { value: "" } });
    expect(options()).not.toContain("DTDaniel Tan");
  });
});

describe("the saved meeting", () => {
  const meeting: Note = {
    id: "note_01jbz6w0m0k8q9x2r3s4t5v6w7", subjectType: "contact", subjectId: contact.id, kind: "client_meeting",
    body: "Agenda: next year's hiring", sensitive: false, authorId: ME, authorName: "Aina Zulkifli", createdAt: "2026-12-08T03:00:00Z",
    version: 1, mentions: [], attendees: [{ id: TEAM[1]?.id ?? "", name: "Ben Lee" }, { id: TEAM[2]?.id ?? "", name: "Chong Wei Ming" }],
  };
  const reads = (notes: Note[]) => vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/notes" ? { items: notes, hiddenSensitive: 0 } : path === "/v1/notes/mentionable" ? { items: TEAM } : { items: [] },
  ))) as never);

  it("says who joined it", async () => {
    reads([meeting]);
    renderWithClient(<Timeline subjectType="contact" subjectId={contact.id} permissions={["notes:read"]} />);
    const reader = await screen.findByRole("article", { name: "Note" });
    expect(reader.textContent).toContain("With Ben Lee, Chong Wei Ming");
    expect(within(reader).queryByRole("button", { name: "Change colleagues who joined" }), "only its writer, an owner or admin").toBeNull();
    // In the list, "+2" names them to a screen reader too (a title is not read reliably, nor shown on a phone).
    expect(screen.getByRole("button", { name: /^Client meeting· Aina, with Ben Lee, Chong Wei Ming/ })).toBeTruthy();
  });

  it("lets its writer change who joined", async () => {
    reads([meeting]);
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok({ ...meeting, attendees: [] }));
    renderWithClient(<Timeline subjectType="contact" subjectId={contact.id} permissions={["notes:read", "notes:create", "notes:update"]} />);
    const reader = await screen.findByRole("article", { name: "Note" });
    fireEvent.click(within(reader).getByRole("button", { name: "Change colleagues who joined" }));
    fireEvent.click(within(reader).getByRole("button", { name: "Remove Ben Lee" }));
    await pick("Farah Aziz");
    fireEvent.click(within(reader).getByRole("button", { name: "Save colleagues who joined" }));
    await waitFor(() => { expect(put).toHaveBeenCalled(); });
    expect(put.mock.calls[0]?.[0]).toBe("/v1/notes/{noteId}/attendees");
    expect(sentBody(put)).toEqual({ attendees: [TEAM[2]?.id, TEAM[4]?.id] });
  });

  it("is not changeable by someone else who may only write notes", async () => {
    reads([{ ...meeting, authorId: "usr_01someone000000000000000z" }]);
    renderWithClient(<Timeline subjectType="contact" subjectId={contact.id} permissions={["notes:read", "notes:create", "notes:update"]} />);
    const reader = await screen.findByRole("article", { name: "Note" });
    expect(reader.textContent).toContain("With Ben Lee, Chong Wei Ming");
    expect(within(reader).queryByRole("button", { name: "Change colleagues who joined" })).toBeNull();
  });
});

describe("a team's numbers", () => {
  const counts = (clientMeetings: number): Schemas["ActivityCounts"] =>
    ({ calls: 0, clientCalls: 0, clientMeetings, internalInterviews: 0, cvsSent: 0, interviews: 0, placements: 0, categories: {} });
  const row = (userId: string, n: number): Schemas["ActivityRow"] => ({ userId, userName: userId, done: counts(n), target: null });

  it("count a meeting several joined once, however many of them are added up", () => {
    const rows = [row("usr_a", 2), row("usr_b", 1), row("usr_c", 1), row("usr_d", 0)];
    const shared: Schemas["SharedActivity"][] = [{ activity: "clientMeetings", userIds: ["usr_a", "usr_b", "usr_c"] }];
    expect(sumRows(rows, "Whole team", shared).done.clientMeetings, "two meetings, one of them with three people").toBe(2);
    expect(sumRows(rows.slice(1, 3), "Together", shared).done.clientMeetings, "two who were at the same one").toBe(1);
    expect(sumRows([rows[1] as never, rows[3] as never], "Together", shared).done.clientMeetings, "only one of them among those added").toBe(1);
    expect(sumRows(rows, "Whole team").done.clientMeetings, "without it, once per person").toBe(4);
    expect(ACTIVITIES.map(([k]) => k)).toContain("clientMeetings");
  });
});
