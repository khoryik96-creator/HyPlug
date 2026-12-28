// Each part of a recorded call, and what is said into the mic of the same
// boxes, goes to the speech reader with the names of its page (1.292.0),
// also when it is read again. The recording never waits for them.
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { api, type Permission } from "../api/client";
import { browser, fakeCallBrowser, server } from "../components/dictation/callFakes";
import { PIECE_MAX_MS } from "../components/dictation/pieces";
import { PART_MS } from "../components/dictation/useCallRecording";
import { NoteForm } from "../components/NoteForm";
import { ok, RECRUITER, renderWithClient, testCandidate, testFieldSettings, testMe } from "../test-utils";
import { CandidateCall } from "./ReferenceCheck";
import { ScreeningCall } from "./ScreeningCall";

fakeCallBrowser();
const candidate = testCandidate({ id: "cand_1", fullName: "Nurul Ain binti Hassan", currentCompany: "Contoh Logistik Sdn Bhd" });
const permissions: Permission[] = [...RECRUITER, "notes:create", "notes.sensitive:read", "dictations:create", "pipeline:read"];
const NAMES = ["Nurul Ain binti Hassan", "Demo", "Demo company", "Contoh Logistik Sdn Bhd", "Northwind Trading Sdn Bhd"];
const go = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
/** The names each recording was sent with. */
const sent = () => vi.mocked(globalThis.fetch).mock.calls.filter(([url]) => url === "/v1/dictations")
  .map(([, init]) => (init?.body as FormData).getAll("names"));

/** A server that reads recordings, and has the candidate, who is asking and the jobs they are on (jobs: answered instead). */
function hyplug(words: (string | null)[], jobs?: () => Promise<never>) {
  window.location.hash = "";
  browser();
  server(words, false);
  const read = vi.mocked(api.GET).getMockImplementation() as unknown as (path: string, o: unknown) => Promise<unknown>;
  vi.mocked(api.GET).mockImplementation(((path: string, o: unknown) => {
    if (path === "/v1/dictations/{dictationId}" || path === "/v1/dictations/sorts/{sortId}") return read(path, o);
    if (path === "/v1/settings/fields") return Promise.resolve(ok(testFieldSettings()));
    if (path === "/v1/me") return Promise.resolve(ok(testMe(permissions)));
    if (path === "/v1/candidates/{candidateId}") return Promise.resolve(ok(candidate));
    if (path === "/v1/candidates/{candidateId}/applications") {
      return jobs?.() ?? Promise.resolve(ok({ items: [{ id: "app_1", companyName: "Northwind Trading Sdn Bhd", stage: "interview", jobStatus: "open", stageChangedAt: "" }] }));
    }
    return Promise.resolve(ok({ items: [], enabled: false, usedTokens: 0, monthlyTokens: 0, usedPercent: 0 }));
  }) as never);
}
const recordFor = async (ms: number) => {
  fireEvent.click(await screen.findByRole("button", { name: "Record call" }));
  await screen.findByRole("button", { name: "End" });
  await go(ms);
  fireEvent.click(screen.getByRole("button", { name: "End" }));
};

it.each([
  ["screening call", <ScreeningCall key="s" candidateId="cand_1" permissions={permissions} />],
  ["internal interview", <CandidateCall key="i" candidateId="cand_1" type="interview" permissions={permissions} />],
])("sends every part of a %s with the names of the candidate's page", async (_what, page) => {
  hyplug(["I am Nurul Ain.", "Contoh Logistik it is."]);
  renderWithClient(page);
  await recordFor(PART_MS + 500);
  await waitFor(() => { expect(sent()).toEqual([NAMES, NAMES]); });
}, 20000);

it("sends a call recorded into a note with them, and a note said into the mic", async () => {
  hyplug(["Spoke to Nurul Ain.", "At Contoh Logistik.", "Said later."]);
  const { client } = renderWithClient(<NoteForm subjectType="candidate" subjectId="cand_1" canSensitive canSpeak />);
  client.setQueryData(["candidate", "cand_1"], candidate); // its page has it
  await recordFor(PART_MS + 500);
  await waitFor(() => { expect(sent()).toEqual([NAMES, NAMES]); });
  fireEvent.click(await screen.findByRole("button", { name: "Speak the note" }, { timeout: 8000 }));
  await screen.findByRole("button", { name: "Stop and write it in the note" });
  await go(PIECE_MAX_MS);
  expect(sent().slice(2)).toEqual([NAMES]);
}, 20000);

it("reads a part again with them, as the server kept only its recording", async () => {
  hyplug(["Part one."]);
  const get = vi.mocked(api.GET).getMockImplementation() as unknown as (path: string, o: unknown) => Promise<unknown>;
  const retried = vi.fn();
  vi.mocked(api.GET).mockImplementation(((path: string, o: unknown) => (path === "/v1/dictations/{dictationId}" && retried.mock.calls.length === 0
    ? Promise.resolve(ok({ id: "dic_1", status: "failed", retryable: true, error: "Not read in time." })) : get(path, o))) as never);
  vi.mocked(api.POST).mockImplementation(((path: string, init: { body: unknown }) => {
    if (path === "/v1/dictations/{dictationId}/retry") retried(init.body);
    return Promise.resolve(ok({ id: "dic_1", status: "reading" }));
  }) as never);
  renderWithClient(<CandidateCall candidateId="cand_1" type="reference" permissions={permissions} />);
  fireEvent.click(await screen.findByRole("button", { name: "Record call" }));
  await screen.findByRole("button", { name: "End" });
  await go(PART_MS + 1000);
  fireEvent.click(screen.getByRole("button", { name: "End" }));
  await waitFor(() => { expect(retried).toHaveBeenCalledWith({ waitSeconds: 900, names: NAMES }); }, { timeout: 8000 });
}, 20000);

it("never holds up a part for a name: sent with those known by then, or none", async () => {
  let answer: (v: never) => void = () => undefined;
  hyplug(["Part one.", "Part two."], () => new Promise((r) => { answer = r; }));
  renderWithClient(<ScreeningCall candidateId="cand_1" permissions={permissions} />);
  fireEvent.click(await screen.findByRole("button", { name: "Record call" }));
  await screen.findByRole("button", { name: "End" });
  await go(PART_MS + 500);
  expect(sent(), "the jobs they are on are still being read").toEqual([[]]);
  await act(async () => { answer(ok({ items: [] })); await Promise.resolve(); });
  fireEvent.click(screen.getByRole("button", { name: "End" }));
  await waitFor(() => { expect(sent()).toEqual([[], NAMES.slice(0, 4)]); });
}, 20000);
