// A screening call keeps what was typed through a reload of the page (1.145.0),
// over a newer version of the candidate when nothing typed was changed there.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { api, type Candidate, type Permission } from "../api/client";
import { setToken } from "../auth";
import { RESTORED } from "../components/callDraft";
import { failure, ok, RECRUITER, renderWithClient, sentBody, testCandidate, testFieldSettings } from "../test-utils";
import { ScreeningCall } from "./ScreeningCall";

const CALLER: Permission[] = [...RECRUITER, "notes:create", "notes.sensitive:read"];
const tokenOf = (sub: string) => `h.${btoa(JSON.stringify({ tid: "tnt_1", sub, jti: `sess_${sub}`, exp: 4_000_000_000 })).replace(/=+$/, "")}.s`;
const drafts = () => Object.keys(sessionStorage).filter((k) => k.startsWith("hiringplug.callDraft:"));
const c = testCandidate({ source: "jobstreet", nationality: "MY", noticePeriod: { value: 1, unit: "month" } });

function reads(candidate: Candidate) {
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/settings/fields" ? testFieldSettings()
      : path === "/v1/me" ? { user: { id: "usr_1", email: "aina@agency.test", name: "Aina" }, permissions: [] }
        : path === "/v1/candidates/{candidateId}" ? candidate
          : path === "/v1/candidates/{candidateId}/documents" ? { items: [] }
            : { items: [], enabled: false, usedTokens: 0, monthlyTokens: 0, usedPercent: 0 },
  ))) as never);
}
const saved = (version: number) => ok({ candidate: testCandidate({ ...c, version }), noteId: "note_1", sourceKept: false,
  call: { id: "scl_1", calledOn: "2026-11-09", calledBy: "usr_1", calledByName: "Aina", noteId: "note_1", salaryRecorded: false, createdAt: "2026-11-09T00:00:00Z" }, salaryApplied: true });
const choose = (form: HTMLElement, group: string, name: string) => {
  fireEvent.click(within(within(form).getByRole("radiogroup", { name: group })).getByRole("radio", { name }));
};
const chosen = (form: HTMLElement, group: string, name: string) =>
  within(within(form).getByRole("radiogroup", { name: group })).getByRole("radio", { name }).getAttribute("aria-checked");
const pickCountry = (form: HTMLElement, name: string, code: string) => {
  fireEvent.click(within(form).getByRole("button", { name: "Nationality" }));
  fireEvent.change(within(form).getByRole("searchbox", { name: "Find countries" }), { target: { value: name } });
  fireEvent.click(within(form).getByRole("button", { name: `${name} (${code})` }));
};
/** The call typed, then the page gone (as on a reload). */
async function typeThenReload(typing: (form: HTMLElement) => void) {
  reads(c);
  renderWithClient(<ScreeningCall candidateId={c.id} permissions={CALLER} />);
  typing(await screen.findByRole("form", { name: "Screening call" }));
  cleanup();
  vi.restoreAllMocks();
}

beforeEach(() => { setToken(tokenOf("usr_aina")); });
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  sessionStorage.clear();
  window.location.hash = "";
});

it("keeps nothing when nothing was typed", async () => {
  await typeThenReload(() => undefined);
  expect(drafts()).toEqual([]);
  reads(c);
  renderWithClient(<ScreeningCall candidateId={c.id} permissions={CALLER} />);
  await screen.findByRole("form", { name: "Screening call" });
  expect(screen.queryByText(RESTORED)).toBeNull();
});

it("keeps the notes and what was asked through a reload, and forgets them once saved", async () => {
  await typeThenReload((form) => {
    fireEvent.change(within(form).getByLabelText("Other notes"), { target: { value: "Twenty minutes of notes" } });
    fireEvent.change(within(form).getByLabelText("RFL"), { target: { value: "Better prospects" } });
    choose(form, "Notice period", "2 weeks");
  });
  reads(c);
  renderWithClient(<ScreeningCall candidateId={c.id} permissions={CALLER} />);
  const form = await screen.findByRole("form", { name: "Screening call" });
  expect(within(form).getByLabelText<HTMLTextAreaElement>("Other notes").value).toBe("Twenty minutes of notes");
  expect(within(form).getByLabelText<HTMLTextAreaElement>("RFL").value).toBe("Better prospects");
  expect(chosen(form, "Notice period", "2 weeks")).toBe("true");
  expect(within(form).getByRole("status").textContent).toBe(RESTORED);

  const post = vi.spyOn(api, "POST").mockResolvedValue(saved(4));
  fireEvent.click(within(form).getByRole("button", { name: "Save the call" }));
  await waitFor(() => { expect(post).toHaveBeenCalled(); });
  expect(sentBody(post)).toEqual({ version: 3, notes: "RFL: Better prospects\n\nTwenty minutes of notes", sensitive: false, noticePeriod: { value: 2, unit: "week" } });
  await waitFor(() => { expect(window.location.hash).toBe(`#/candidates/${c.id}`); });
  expect(drafts(), "saved: not brought back").toEqual([]);
  expect(within(form).queryByText(RESTORED)).toBeNull();
});

it("brings it back over a newer version of them (a CV uploaded meanwhile): their change shown, all that was typed kept", async () => {
  await typeThenReload((form) => {
    fireEvent.change(within(form).getByLabelText("Other notes"), { target: { value: "Twenty minutes of notes" } });
    choose(form, "Notice period", "2 weeks");
  });
  reads(testCandidate({ ...c, version: 4, nationality: "ID", currentCompany: "Maju Foods" }));
  renderWithClient(<ScreeningCall candidateId={c.id} permissions={CALLER} />);
  const form = await screen.findByRole("form", { name: "Screening call" });
  expect(within(form).getByRole("button", { name: "Nationality" }).textContent, "their change").toContain("Indonesia");
  expect(chosen(form, "Notice period", "2 weeks")).toBe("true");
  expect(within(form).getByLabelText<HTMLTextAreaElement>("Other notes").value).toBe("Twenty minutes of notes");

  const post = vi.spyOn(api, "POST").mockResolvedValue(saved(5));
  fireEvent.click(within(form).getByRole("button", { name: "Save the call" }));
  await waitFor(() => { expect(post).toHaveBeenCalledTimes(1); });
  expect(sentBody(post), "over their version, their nationality not sent back").toEqual({ version: 4, notes: "Twenty minutes of notes", sensitive: false, noticePeriod: { value: 2, unit: "week" } });
  await waitFor(() => { expect(drafts()).toEqual([]); });
});

it("when the same field was changed there too, brings back what was typed over the old version, so saving asks first", async () => {
  await typeThenReload((form) => {
    fireEvent.change(within(form).getByLabelText("Other notes"), { target: { value: "Twenty minutes of notes" } });
    pickCountry(form, "Singapore", "SG");
  });
  reads(testCandidate({ ...c, version: 4, nationality: "ID" }));
  renderWithClient(<ScreeningCall candidateId={c.id} permissions={CALLER} />);
  const form = await screen.findByRole("form", { name: "Screening call" });
  expect(within(form).getByRole("button", { name: "Nationality" }).textContent).toContain("Singapore");
  const post = vi.spyOn(api, "POST").mockResolvedValue(failure("CONFLICT_STALE_VERSION", "Someone else saved first.", undefined, 409));
  fireEvent.click(within(form).getByRole("button", { name: "Save the call" }));
  expect(await within(form).findByRole("button", { name: "Reload their version (what you typed here is kept)" })).toBeTruthy();
  expect(sentBody(post)).toMatchObject({ version: 3, nationality: "SG" });
  expect(drafts(), "not saved: still kept").toHaveLength(1);
});

it("brings back no sensitive tick to a role that can no longer see or untick it, so the call can still be saved", async () => {
  await typeThenReload((form) => {
    fireEvent.change(within(form).getByLabelText("Other notes"), { target: { value: "Twenty minutes of notes" } });
    fireEvent.click(within(form).getByRole("checkbox", { name: /Sensitive note/ }));
  });
  reads(c);
  renderWithClient(<ScreeningCall candidateId={c.id} permissions={CALLER.filter((p) => p !== "notes.sensitive:read")} />);
  const form = await screen.findByRole("form", { name: "Screening call" });
  expect(within(form).getByLabelText<HTMLTextAreaElement>("Other notes").value).toBe("Twenty minutes of notes");
  const post = vi.spyOn(api, "POST").mockResolvedValue(saved(4));
  fireEvent.click(within(form).getByRole("button", { name: "Save the call" }));
  await waitFor(() => { expect(post).toHaveBeenCalled(); });
  expect(sentBody(post)).toMatchObject({ notes: "Twenty minutes of notes", sensitive: false });
});
