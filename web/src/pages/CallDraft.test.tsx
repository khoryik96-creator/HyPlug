// Every call page keeps what was typed through a reload of the page (1.145.0):
// no call is interrupted by a reload, the "new version: Reload" banner, or the
// page opened again.
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Permission } from "../api/client";
import { setToken } from "../auth";
import { RESTORED } from "../components/callDraft";
import { dropPages, PageContext, useKeptPages } from "../components/keptPages";
import { TYPED } from "../components/typedHold";
import { ok, renderWithClient, sentBody, testCandidate, testFieldSettings } from "../test-utils";
import { ContactCall } from "./ContactCall";
import { CandidateCall } from "./ReferenceCheck";

// Who may keep a whole call: sensitive notes, and salaries (the salary talk is in it).
const KEEPER: Permission[] = ["notes:create", "dictations:create", "notes.sensitive:read", "candidates.compensation:read"];
const SPOKEN = "How are the two finance roles going? Our budget is RM9,000 a month.";

// A recorded call, without a browser's sharing: Start hears one minute, and ends unless told to keep recording.
const recording = vi.hoisted(() => ({ state: "idle", ends: true, finish: null as ((seconds: number) => void) | null }));
vi.mock("../components/dictation/useCallRecording", async (original) => ({
  ...await original<typeof import("../components/dictation/useCallRecording")>(),
  canRecordCall: () => true,
  useCallRecording: (onText: (t: string) => void, onDone: (s: number) => void) => ({
    state: recording.state, error: null, seconds: 75, waiting: 0, lost: 0, end: () => undefined, clearError: () => undefined,
    start: () => {
      recording.finish = onDone; // a call kept recording ends when the test says
      if (!recording.ends) recording.state = "recording";
      onText(SPOKEN);
      if (recording.ends) onDone(90);
      return Promise.resolve();
    },
  }),
}));

/** A sign-in token for a person of the tenant. */
const tokenOf = (sub: string) => `h.${btoa(JSON.stringify({ tid: "tnt_1", sub, jti: `sess_${sub}`, exp: 4_000_000_000 })).replace(/=+$/, "")}.s`;
const drafts = () => Object.keys(sessionStorage).filter((k) => k.startsWith("hiringplug.callDraft:"));

const candidate = testCandidate({ fullName: "Nurul Huda" });
const contact = { id: "cont_01jbz6w0m0k8q9x2r3s4t5v6w7", fullName: "Aisyah Rahman", companyName: "Maju Foods", version: 1 };

beforeEach(() => {
  setToken(tokenOf("usr_aina"));
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/settings/fields" ? testFieldSettings() : path.startsWith("/v1/contacts") ? contact : candidate,
  ))) as never);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  sessionStorage.clear();
  window.location.hash = "";
  recording.state = "idle";
  recording.ends = true;
  recording.finish = null;
});

// The six calls written up on the shared call form: a section of each, its save button, and where it goes back to.
const PAGES = [
  { name: "a candidate's reference check", section: "Strengths", save: "Save the reference check", kind: "reference",
    page: () => <CandidateCall candidateId={candidate.id} type="reference" permissions={["notes:create"]} /> },
  { name: "a candidate's update call", section: "Interviews and offers elsewhere", save: "Save the update call", kind: "update_call",
    page: () => <CandidateCall candidateId={candidate.id} type="update" permissions={["notes:create"]} /> },
  { name: "a candidate's internal interview", section: "Fit for the role and culture", save: "Save the internal interview", kind: "internal_interview",
    page: () => <CandidateCall candidateId={candidate.id} type="interview" permissions={["notes:create"]} /> },
  { name: "a contact's business development call", section: "Hiring needs (roles, headcount, seniority)", save: "Save the business development call", kind: "bd_call",
    page: () => <ContactCall contactId={contact.id} type="bd" permissions={["notes:create"]} /> },
  { name: "a contact's update call", section: "Roles update", save: "Save the update call", kind: "update_call",
    page: () => <ContactCall contactId={contact.id} type="update" permissions={["notes:create"]} /> },
  { name: "a contact's client meeting", section: "Who attended", save: "Save the client meeting", kind: "client_meeting",
    page: () => <ContactCall contactId={contact.id} type="meeting" permissions={["notes:create"]} /> },
];

describe.each(PAGES)("$name", ({ section, save, kind, page }) => {
  it("keeps what was typed through a reload of the page, until it is saved", async () => {
    renderWithClient(page());
    fireEvent.change(await screen.findByLabelText(section), { target: { value: "Twenty minutes of answers" } });
    fireEvent.change(screen.getByLabelText("Other notes"), { target: { value: "Calls back Friday" } });
    expect(screen.queryByText(RESTORED)).toBeNull();
    cleanup(); // the page goes, as on a reload

    renderWithClient(page());
    expect((await screen.findByLabelText<HTMLTextAreaElement>(section)).value).toBe("Twenty minutes of answers");
    expect(screen.getByLabelText<HTMLTextAreaElement>("Other notes").value).toBe("Calls back Friday");
    expect(screen.getByRole("status").textContent).toBe(RESTORED);

    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "note_1" }));
    fireEvent.click(screen.getByRole("button", { name: save }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(sentBody(post)).toMatchObject({ kind, body: `${section}: Twenty minutes of answers\n\nCalls back Friday` });
    await waitFor(() => { expect(window.location.hash).toMatch(/^#\/(candidates|contacts)\/[^/?]+$/); });
    expect(drafts(), "saved: not brought back").toEqual([]);
    cleanup();

    renderWithClient(page());
    expect((await screen.findByLabelText<HTMLTextAreaElement>(section)).value).toBe("");
    expect(screen.queryByText(RESTORED)).toBeNull();
  });
});

describe("a call page's draft", () => {
  it("is its own page's: a candidate's update call is not brought back on their reference check", async () => {
    renderWithClient(<CandidateCall candidateId={candidate.id} type="update" permissions={["notes:create"]} />);
    fireEvent.change(await screen.findByLabelText("Other notes"), { target: { value: "Final round at a bank" } });
    cleanup();
    renderWithClient(<CandidateCall candidateId={candidate.id} type="reference" permissions={["notes:create"]} />);
    expect((await screen.findByLabelText<HTMLTextAreaElement>("Other notes")).value).toBe("");
    expect(screen.queryByText(RESTORED)).toBeNull();
  });

  it("is not brought back to another person signed in in the same tab", async () => {
    renderWithClient(<ContactCall contactId={contact.id} type="bd" permissions={["notes:create"]} />);
    fireEvent.change(await screen.findByLabelText("Other notes"), { target: { value: "Fees of 20%" } });
    cleanup();
    setToken(tokenOf("usr_lim"));
    renderWithClient(<ContactCall contactId={contact.id} type="bd" permissions={["notes:create"]} />);
    const other = await screen.findByLabelText<HTMLTextAreaElement>("Other notes");
    expect(other.value).toBe("");
    expect(screen.queryByText(RESTORED)).toBeNull();
    fireEvent.change(other, { target: { value: "Their own notes" } });
    expect(drafts(), "the first person's draft goes once another types here").toEqual([`hiringplug.callDraft:tnt_1:usr_lim:contact.bd_call:${contact.id}`]);
  });

  it("brings back a recorded call still to be sorted, held back from the notes until it is (salary talk never stays among them)", async () => {
    renderWithClient(<ContactCall contactId={contact.id} type="update" permissions={KEEPER} />);
    fireEvent.click(await screen.findByRole("button", { name: "Record call" }));
    await screen.findByRole("button", { name: "Sort into the boxes" });
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save the update call" }).disabled).toBe(true);
    cleanup();

    renderWithClient(<ContactCall contactId={contact.id} type="update" permissions={KEEPER} />);
    expect((await screen.findByLabelText<HTMLTextAreaElement>("Call notes")).value).toBe(SPOKEN);
    expect(screen.getByText(/Full call · 2 min/)).toBeTruthy();
    expect(screen.getByText(/2-min call is in the call notes/)).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save the update call" }).disabled, "sorted first, as before the reload").toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Record call" })); // offered again: the call goes on after the kept one
    expect(await screen.findByText(/Full call · 3 min/)).toBeTruthy();
    expect(screen.getByLabelText<HTMLTextAreaElement>("Call notes").value, "both recordings, to sort").toBe(`${SPOKEN} ${SPOKEN}`);
  });

  it("brings back a call being recorded when the page went as its words so far, to sort before saving, and the rest can be recorded", async () => {
    recording.ends = false;
    renderWithClient(<CandidateCall candidateId={candidate.id} type="update" permissions={KEEPER} />);
    fireEvent.click(await screen.findByRole("button", { name: "Record call" }));
    await waitFor(() => { expect(screen.getByLabelText<HTMLTextAreaElement>("Call notes").value).toBe(SPOKEN); });
    cleanup(); // reloaded mid-call: the recording itself cannot go on
    recording.state = "idle";
    recording.ends = true;

    renderWithClient(<CandidateCall candidateId={candidate.id} type="update" permissions={KEEPER} />);
    expect((await screen.findByLabelText<HTMLTextAreaElement>("Call notes")).value).toBe(SPOKEN);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save the update call" }).disabled, "sorted first").toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Record call" })); // the call goes on: recorded on
    expect(await screen.findByText(/Full call · 2 min/)).toBeTruthy();
    expect(screen.getByLabelText<HTMLTextAreaElement>("Call notes").value, "both parts, to sort").toBe(`${SPOKEN} ${SPOKEN}`);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save the update call" }).disabled).toBe(true);
  });

  it("sorts a call's words brought back after a reload, even edited since, then saves, when Save ends the call recorded on", async () => {
    sessionStorage.setItem(`hiringplug.callDraft:tnt_1:usr_aina:candidate.update_call:${candidate.id}`, JSON.stringify({ v: 1,
      spoken: "expects RM9,000", waits: { seconds: 60, words: "expects RM9,000" } }));
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "note_1" }));
    const reads = vi.mocked(api.GET).getMockImplementation() as unknown as (path: string) => Promise<unknown>;
    vi.mocked(api.GET).mockImplementation(((path: string) => (path === "/v1/dictations/sorts/{sortId}"
      ? Promise.resolve(ok({ id: "note_1", status: "done", sections: [{ key: "next_steps", text: "Call on Friday" }], other: "", error: null })) : reads(path))) as never);
    renderWithClient(<CandidateCall candidateId={candidate.id} type="update" permissions={KEEPER} />);
    fireEvent.change(await screen.findByLabelText("Call notes"), { target: { value: "She expects RM9k a month" } });
    recording.ends = false;
    fireEvent.click(screen.getByRole("button", { name: "Record call" })); // the call goes on
    await waitFor(() => { expect(screen.getByLabelText<HTMLTextAreaElement>("Call notes").value).toContain(SPOKEN); });
    fireEvent.click(screen.getByRole("button", { name: "Save the update call" })); // ends the call, then saves
    recording.state = "idle";
    act(() => { recording.finish?.(90); });
    await waitFor(() => { expect(post.mock.calls.map((c) => c[0])).toEqual(["/v1/dictations/sorts", "/v1/notes"]); }, { timeout: 4000 });
    expect(sentBody(post)).toMatchObject({ text: `She expects RM9k a month ${SPOKEN}`, kind: "call" });
    const note = sentBody(post, 1) as Record<string, unknown>;
    expect(note.body, "the earlier words are never saved unsorted, as plain notes").toBe("Next steps: Call on Friday");
    expect(note.transcript, "the call kept is the one recorded here").toBe(SPOKEN);
  });

  const KEY = `hiringplug.callDraft:tnt_1:usr_aina:candidate.update_call:${candidate.id}`;
  const onPage = (ui: ReactNode) => <PageContext.Provider value={{ key: "#/update", hidden: false }}>{ui}</PageContext.Provider>;
  function Kept() { return <output data-testid="kept">{useKeptPages().map((k) => `${k.key}: ${k.why}`).join(", ")}</output>; }

  it("goes when its record's tab is closed to lose the work, and keeps its page meanwhile once brought back", async () => {
    renderWithClient(onPage(<CandidateCall candidateId={candidate.id} type="update" permissions={["notes:create"]} />));
    fireEvent.change(await screen.findByLabelText("Other notes"), { target: { value: "Final round at a bank" } });
    await waitFor(() => { expect(drafts()).toEqual([KEY]); });
    cleanup(); // reloaded

    renderWithClient(onPage(<><CandidateCall candidateId={candidate.id} type="update" permissions={["notes:create"]} /><Kept /></>));
    expect((await screen.findByLabelText<HTMLTextAreaElement>("Other notes")).value).toBe("Final round at a bank");
    expect(screen.getByTestId("kept").textContent, "not typed in again, still kept going elsewhere").toBe(`#/update: ${TYPED}`);
    act(() => { dropPages(["#/update"]); }); // "Close and lose it?": OK
    expect(drafts(), "chosen to be lost: not brought back").toEqual([]);
    cleanup();
    renderWithClient(onPage(<CandidateCall candidateId={candidate.id} type="update" permissions={["notes:create"]} />));
    expect((await screen.findByLabelText<HTMLTextAreaElement>("Other notes")).value).toBe("");
  });

  it("brings back only what the role may still see: no hidden call notes, no sensitive tick it cannot untick", async () => {
    sessionStorage.setItem(KEY, JSON.stringify({ v: 1, other: "Final round at a bank", sensitive: true,
      spoken: "expects RM9,000", waits: { seconds: 60, words: "expects RM9,000" } }));
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "note_1" }));
    renderWithClient(<CandidateCall candidateId={candidate.id} type="update" permissions={["notes:create"]} />);
    expect((await screen.findByLabelText<HTMLTextAreaElement>("Other notes")).value).toBe("Final round at a bank");
    fireEvent.click(screen.getByRole("button", { name: "Save the update call" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(sentBody(post)).toMatchObject({ body: "Final round at a bank", sensitive: false });
  });

  it("is not brought back when all it holds is an answer to a section no longer shown", async () => {
    sessionStorage.setItem(KEY, JSON.stringify({ v: 1, answers: { section_hidden_since: "Strong in Excel" } }));
    renderWithClient(<CandidateCall candidateId={candidate.id} type="update" permissions={["notes:create"]} />);
    await screen.findByLabelText("Other notes");
    await waitFor(() => { expect(drafts()).toEqual([]); });
    expect(screen.queryByText(RESTORED)).toBeNull();
  });
});
