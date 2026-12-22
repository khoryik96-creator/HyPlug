// The real call pages, kept pages and open tabs, on a small shell that goes by
// the address as the app does, for the tests of what happens once a call is
// saved. The server answers a save when the test says (answer).
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { useEffect, useState } from "react";
import { expect, vi } from "vitest";

import { api, type Permission } from "../api/client";
import { setToken } from "../auth";
import { forgetPages, useKeptPages } from "../components/keptPages";
import { OpenTabs } from "../components/OpenTabs";
import { resetTabs } from "../components/openRecords";
import { PageSlots } from "../components/PageSlots";
import { forgetSavedCalls, useCallSavedLine } from "../components/savedCalls";
import { ok, RECRUITER, renderWithClient, testCandidate, testFieldSettings } from "../test-utils";
import { recorder } from "./callRecordingFixture";
import { ContactCall, type ContactCallType } from "./ContactCall";
import { CandidateCall, type CandidateCallType } from "./ReferenceCheck";
import { ScreeningCall } from "./ScreeningCall";

const dana = testCandidate({ id: "cand_01jbz6w0m0k8q9x2r3s4t5v6w7", fullName: "Dana Lim", firstName: "Dana", lastName: "Lim" });
const mei = { id: "cont_01jbz6w0m0k8q9x2r3s4t5v6w7", fullName: "Mei Tan", companyName: "Northwind Trading Sdn Bhd", version: 1 };
export const DANA = `#/candidates/${dana.id}`, MEI = `#/contacts/${mei.id}`, JOBS = "#/jobs";
const MAY: Permission[] = [...RECRUITER, "notes:create", "dictations:create", "notes.sensitive:read"];

function Profile({ record }: { record: string }) {
  return <main><h2>Profile</h2><p data-testid="line">{useCallSavedLine(record)}</p></main>;
}
const pageOf = (key: string) => {
  const [, kind, , call, type] = key.split("/");
  if (kind === "candidates" && call === "screening") return <ScreeningCall candidateId={dana.id} permissions={MAY} />;
  const types: Record<string, CandidateCallType> = { "update-call": "update", "internal-interview": "interview", "reference-check": "reference" };
  if (kind === "candidates" && call) return <CandidateCall candidateId={dana.id} type={types[call] ?? "update"} permissions={MAY} />;
  if (kind === "contacts" && call) return <ContactCall contactId={mei.id} type={type as ContactCallType} permissions={MAY} />;
  return kind === "jobs" ? <p>Jobs page</p> : <Profile record={key.split("?")[0] ?? ""} />;
};
function Shell() {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const on = () => { setHash(window.location.hash); };
    window.addEventListener("hashchange", on);
    return () => { window.removeEventListener("hashchange", on); };
  }, []);
  const kept = useKeptPages();
  return (
    <>
      <OpenTabs hash={hash} />
      <output data-testid="kept">{kept.map((k) => `${k.key}:${k.why}`).join("|")}</output>
      <PageSlots shown={hash} render={pageOf} />
    </>
  );
}

export const reads = { stuck: false, sort: { status: "done", sections: [{ key: "next_steps", text: "Starts in March" }], other: "", error: null } as object };
type Answer = (v: never) => void;
let answers: Answer[] = [];
export const saves = () => vi.mocked(api.POST).mock.calls.filter((c) => c[0] === "/v1/notes" || c[0] === "/v1/candidates/{candidateId}/screening-calls");
const screened = ok({ candidate: { ...dana, version: 4 }, noteId: "note_1", transcriptNoteId: null, sourceKept: false, salaryApplied: true,
  call: { id: "scr_1", calledOn: "2026-12-22", calledBy: "usr_1", calledByName: "Aina", noteId: "note_1", salaryRecorded: false, createdAt: "" } });
/** The server answers the save on its way: at once, or once it has been sent. */
export const answerNow = (v: never = screened) => { answers.shift()?.(v); };
export const answer = async (v: never = screened) => { await waitFor(() => { expect(answers.length).toBeGreaterThan(0); }); await act(async () => { answerNow(v); await Promise.resolve(); }); };
export const go = (to: string) => act(async () => { window.location.hash = to; await new Promise((r) => { setTimeout(r, 20); }); });
/** Where the browser window was scrolled to, in turn. */
export const scrolls: unknown[] = [];
export const kept = () => screen.getByTestId("kept").textContent;
export const tab = (record: string) => document.querySelector(`.open-tab a[href^="${record}"]`);
export const formOf = () => document.querySelector<HTMLFormElement>('form.panel[aria-label]');

/** Before each test: the server, someone signed in, nothing open. */
export function startCallPages() {
  setToken(`h.${btoa(JSON.stringify({ tid: "tnt_1", sub: "usr_1", jti: "sess_1", exp: 4_000_000_000 })).replace(/=+$/, "")}.s`);
  resetTabs();
  scrolls.length = 0;
  vi.spyOn(window, "scrollTo").mockImplementation((to: unknown) => { scrolls.push(to); });
  vi.spyOn(api, "GET").mockImplementation(((path: string) => {
    if (path === "/v1/dictations/sorts/{sortId}") return Promise.resolve(ok({ id: "dso_1", ...reads.sort }));
    if (reads.stuck && (path === "/v1/notes" || path === "/v1/activity" || path.startsWith("/v1/candidates/") || path.startsWith("/v1/contacts/"))) return new Promise(() => undefined);
    return Promise.resolve(ok(path === "/v1/settings/fields" ? testFieldSettings()
      : path === "/v1/me" ? { user: { id: "usr_1", email: "aina@agency.test", name: "Aina" }, permissions: [] }
      : path === "/v1/candidates/{candidateId}" ? dana : path === "/v1/contacts/{contactId}" ? mei
      : { items: [], enabled: false, usedTokens: 0, monthlyTokens: 0, usedPercent: 0 }));
  }) as never);
  vi.spyOn(api, "POST").mockImplementation(((path: string) => (path === "/v1/dictations/sorts"
    ? Promise.resolve(ok({ id: "dso_1", status: "sorting", sections: [], other: null, error: null }))
    : new Promise((resolve) => { answers.push(resolve); }))) as never);
}
export async function endCallPages() {
  cleanup();
  vi.restoreAllMocks();
  forgetPages(); forgetSavedCalls(); resetTabs();
  sessionStorage.clear();
  answers = []; reads.stuck = false; recorder.slow = false; recorder.done = null;
  reads.sort = { status: "done", sections: [{ key: "next_steps", text: "Starts in March" }], other: "", error: null };
  window.location.hash = "";
  await new Promise((r) => { setTimeout(r, 5); }); // its hashchange, before the next test's
}

/** Back in the browser, and the page it shows drawn. */
export const back = () => act(async () => { window.history.back(); await new Promise((r) => { setTimeout(r, 30); }); });
/** The name each save sent was given by its form. */
export const saveKeys = () => saves().map((c) => (c[1] as unknown as { body: { saveKey: string } }).body.saveKey);
/** Whether the browser asks before the page is reloaded or closed. */
export const asksToLeave = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));

/** The page reloaded: nothing kept in memory, the browser's history and storage as they were. */
export function reload() {
  cleanup();
  forgetPages(); forgetSavedCalls();
  renderWithClient(<Shell />);
}
export async function openCall(page: string) {
  window.history.replaceState(null, "", page);
  const view = renderWithClient(<Shell />);
  await screen.findByRole("button", { name: "Save" });
  return view;
}
export const typeNotes = (text = "Call back Monday") => {
  const box = screen.getByLabelText("Other notes");
  fireEvent.input(box, { target: { value: text } });
};
export const saveButtons = () => [...document.querySelectorAll<HTMLButtonElement>(".page-slot:not([hidden]) form.panel button[type=submit]")].filter((b) => /call-save-top-end/.test(b.className) || b.closest(".row"));
export const says = () => saveButtons().map((b) => `${b.textContent}${b.disabled ? " (off)" : ""}`);

/** Every call kind on its page, with the profile it goes back to. */
export const CALLS = [
  { page: `${DANA}/screening`, record: DANA, name: "Screening call" },
  { page: `${DANA}/update-call`, record: DANA, name: "Update call" },
  { page: `${DANA}/internal-interview`, record: DANA, name: "Internal interview" },
  { page: `${DANA}/reference-check`, record: DANA, name: "Reference check" },
  { page: `${MEI}/calls/bd`, record: MEI, name: "Business development call" },
  { page: `${MEI}/calls/update`, record: MEI, name: "Update call" },
  { page: `${MEI}/calls/meeting`, record: MEI, name: "Client meeting" },
];
/** One for each of the two forms. */
export const BOTH = CALLS.slice(0, 2);
