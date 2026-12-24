// The real recording (useCallRecording, in a browser stood in for by
// callFakes) ended by one press of Save on an update call (1.261.12): the
// share and the microphone are let go once, the last words read, the call
// saved once; the parts that could not be read are told on the profile.
import { act, fireEvent, renderHook, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { api } from "../api/client";
import { STARTING } from "../components/dictation/CallTranscript";
import { STOP_WAITING_AFTER_MS } from "../components/dictation/RecordCall";
import { browser, events, fakeCallBrowser, recorders, server, shared } from "../components/dictation/callFakes";
import { PART_MS } from "../components/dictation/useCallRecording";
import { useCallSavedLine } from "../components/savedCalls";
import { ok, renderWithClient, testCandidate, testFieldSettings } from "../test-utils";
import { CandidateCall } from "./ReferenceCheck";

fakeCallBrowser();
const candidate = testCandidate({ fullName: "Dana Lim" });
const PROFILE = `#/candidates/${candidate.id}`;
const SAVED = "Update call saved, with the full call (a sensitive note). It is under Activity.";

/** An update call being recorded, its parts read as told (null: not yet; refused: never can be). */
async function recording(words: (string | null)[], refused = false) {
  window.location.hash = "";
  browser();
  const { sortAsked: post } = server(words, false);
  const read = vi.mocked(api.GET).getMockImplementation() as unknown as (path: string, o: unknown) => Promise<{ data: { text: string | null } }>;
  vi.mocked(api.GET).mockImplementation(((path: string, o: unknown) => {
    if (path === "/v1/settings/fields") return Promise.resolve(ok(testFieldSettings()));
    if (path !== "/v1/dictations/{dictationId}") return Promise.resolve(ok(candidate));
    return read(path, o).then((r) => (refused && r.data.text === null ? ok({ ...r.data, status: "failed", retryable: false, error: "Not sound." }) : r));
  }) as never);
  renderWithClient(<CandidateCall candidateId={candidate.id} type="update"
    permissions={["notes:create", "dictations:create", "notes.sensitive:read", "candidates.compensation:read"]} />);
  fireEvent.click(await screen.findByRole("button", { name: "Record call" }));
  await screen.findByRole("button", { name: "End" });
  return () => post.mock.calls.filter((c) => c[0] === "/v1/notes").map((c) => (c[1] as unknown as { body: Record<string, unknown> }).body);
}
const go = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const line = () => renderHook(() => useCallSavedLine(PROFILE)).result.current;
const saved = () => waitFor(() => { expect(window.location.hash).toBe(PROFILE); }, { timeout: 8000 });

it("is ended once by Save, its last words read, and saved whole in the one note", async () => {
  const notes = await recording(["Keen on the logistics role.", "Can start in March."]);
  await go(PART_MS); // the first piece goes
  expect(recorders.at(-1)?.state).toBe("recording");
  fireEvent.click(screen.getByRole("button", { name: "Save the update call" }));
  expect(recorders.every((r) => r.state === "inactive"), "the sound stops at once").toBe(true);
  for (const t of shared) expect(t.stop, "the share let go, once").toHaveBeenCalledTimes(1);
  expect(events.filter((e) => e === "sound context closed")).toHaveLength(1);
  expect(screen.getAllByRole<HTMLButtonElement>("button", { name: "Ending the call…" }).map((b) => b.disabled), "both Saves").toEqual([true, true]);
  expect(screen.getByText("Saves once it is read")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "End" })).toBeNull();
  await saved();
  expect(notes()).toHaveLength(1);
  expect(notes()[0]?.transcript).toBe("Keen on the logistics role. Can start in March.");
  expect(line()).toBe(SAVED);
}, 20000);

it("tells on the profile of a part the server could never read", async () => {
  const notes = await recording(["Keen on the logistics role.", null], true);
  await go(PART_MS);
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await saved();
  expect(notes()[0]?.transcript).toBe("Keen on the logistics role.");
  expect(line()).toBe(`${SAVED} 1 part of the recording could not be written down.`);
}, 20000);

it("tells there of the parts given up with Stop waiting, still offered after 30 seconds", async () => {
  await recording(["Keen on the logistics role.", null]);
  await go(PART_MS);
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await go(STOP_WAITING_AFTER_MS + 1000);
  expect(screen.getByText("You can open other pages of HyPlug meanwhile (keep this tab open).")).toBeTruthy();
  // Said beside the button at the end too, from where the red bar is out of sight.
  const seen: Element[] = [];
  Element.prototype.scrollIntoView = function scrolled(this: Element) { seen.push(this); };
  fireEvent.click(screen.getByRole("button", { name: "stop waiting at the top" }));
  expect(seen.map((e) => e.className)).toEqual(["recording-bar reading"]);
  fireEvent.click(screen.getByRole("button", { name: "Stop waiting" }));
  await saved();
  expect(line()).toBe(`${SAVED} 1 part of the recording could not be written down.`);
}, 20000);

it("goes on when Enter is pressed in a box", async () => {
  const notes = await recording(["Keen."]);
  const tick = screen.getByRole<HTMLInputElement>("checkbox", { name: /^Sensitive note/ });
  if (fireEvent.keyDown(tick, { key: "Enter" })) tick.form?.requestSubmit(); // as a browser does
  await go(1000);
  expect(recorders.at(-1)?.state).toBe("recording");
  expect(screen.getByRole("button", { name: "End" })).toBeTruthy();
  expect(notes()).toHaveLength(0);
});

it("cannot be saved while the recording is starting: the call would be lost with the page", async () => {
  const { mic } = browser();
  let allow: (s: unknown) => void = () => undefined;
  mic.mockReturnValueOnce(new Promise((r) => { allow = r; }));
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/settings/fields" ? testFieldSettings() : candidate))) as never);
  renderWithClient(<CandidateCall candidateId={candidate.id} type="update" permissions={["notes:create", "dictations:create"]} />);
  fireEvent.change(await screen.findByLabelText("Other notes"), { target: { value: "Good chat." } });
  const saves = () => ["Save", "Save the update call"].map((name) => screen.getByRole<HTMLButtonElement>("button", { name }).disabled);
  expect(saves()).toEqual([false, false]);
  fireEvent.click(screen.getByRole("button", { name: "Record call" }));
  await screen.findByRole("button", { name: "Starting…" });
  expect(saves()).toEqual([true, true]);
  expect(screen.getByText(STARTING)).toBeTruthy();
  await act(async () => { allow({ getTracks: () => [], getAudioTracks: () => [] }); await Promise.resolve(); });
  await screen.findByRole("button", { name: "End" });
  expect(saves()).toEqual([false, false]);
});
