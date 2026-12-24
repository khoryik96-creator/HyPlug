// A call is saved once (1.253.18): from the first press of Save until the page
// is left both buttons are off and say what goes on, however often Save or
// Enter is pressed, and a save refused turns them on again. Every try at
// saving a call has the same name, so the server keeps it once even when an
// answer is lost or the page is reloaded (its side: call_save_once_test.go).
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { RESTORED } from "../components/callDraft";
import { WORDS_READ } from "../components/dictation/useDictation";
import { holdPage, releasePage } from "../components/keptPages";
import { WORDS_FIRST } from "../components/useCallSave";
import { NO_ANSWER } from "../components/saveKey";
import { failure } from "../test-utils";
import { answer, answerNow, asksToLeave, BOTH, endCallPages, formOf, go, kept, openCall, reads, reload, saveKeys, saves, says, startCallPages, typeNotes } from "./callPagesFixtures";
import { recorder, WORDS } from "./callRecordingFixture";

vi.mock("../components/dictation/useCallRecording", async (original) => ({
  ...await original<typeof import("../components/dictation/useCallRecording")>(),
  canRecordCall: () => true, useCallRecording: (await import("./callRecordingFixture")).useFakeRecording,
}));
beforeEach(startCallPages);
afterEach(endCallPages);

describe.each(BOTH)("$name", ({ page, record, name }) => {
  it("sends one save for presses in the same moment, and none after it is saved", async () => {
    await openCall(page);
    typeNotes();
    const form = formOf() as HTMLFormElement;
    act(() => { form.requestSubmit(); form.requestSubmit(); fireEvent.submit(form); }); // before the page is redrawn
    await waitFor(() => { expect(says()).toEqual(["Saving… (off)", "Saving… (off)"]); });
    fireEvent.submit(form); // Enter in a field
    await act(async () => {
      answerNow();
      for (let i = 0; i < 20; i += 1) { await Promise.resolve(); form.requestSubmit(); } // just as it is saved, the profile not drawn yet
    });
    await screen.findByRole("heading", { name: "Profile" });
    expect(saves()).toHaveLength(1);
  });

  it("turns Save on again when the save is refused, everything typed kept, and saves on the next press", async () => {
    await openCall(page);
    typeNotes();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await answer(failure("INTERNAL", "HyPlug is restarting.", undefined, 503));
    expect(await screen.findByText("HyPlug is restarting.")).toBeTruthy();
    await waitFor(() => { expect(says()).toEqual(["Save", `Save the ${name === "Screening call" ? "call" : name.toLowerCase()}`]); });
    expect(screen.getByLabelText<HTMLTextAreaElement>("Other notes").value).toBe("Call back Monday");
    expect(window.location.hash).toBe(page);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await answer();
    await waitFor(() => { expect(window.location.hash).toBe(record); });
    expect(saves()).toHaveLength(2);
    expect(kept()).toBe("");
  });

  it("changed in the call notes while recorded: ended, sorted and saved by itself, as the page says, from one press", async () => {
    await openCall(page);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    fireEvent.change(screen.getByLabelText("Call notes"), { target: { value: "Keen on the logistic role, starts in March." } });
    recorder.slow = true;
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.queryByRole("button", { name: "End" }), "ended by the press").toBeNull();
    expect(screen.getByText("The call's last words are being read: it then saves by itself.")).toBeTruthy();
    await waitFor(() => { expect(says()).toEqual(["Ending the call… (off)", "Ending the call… (off)"]); });
    act(() => { recorder.done?.(); });
    await waitFor(() => { expect(says()).toEqual(["Sorting the call… (off)", "Sorting the call… (off)"]); });
    fireEvent.submit(formOf() as HTMLFormElement);
    expect(screen.queryByRole("button", { name: "Record call" }), "no other recording to lose").toBeNull();
    await waitFor(() => { expect(saves()).toHaveLength(1); }, { timeout: 4000 });
    expect((saves()[0]?.[1] as { body: { transcript?: string } } | undefined)?.body.transcript).toBe(WORDS);
    await answer();
    await waitFor(() => { expect(window.location.hash).toBe(record); });
    expect(saves()).toHaveLength(1);
  });

  it("not sorted by the AI: Save waits for the person to check, all kept", async () => {
    reads.sort = { status: "failed", sections: [], other: null, error: "The AI is off." };
    await openCall(page);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    fireEvent.change(screen.getByLabelText("Call notes"), { target: { value: "Keen on the logistic role." } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("button", { name: "Sort the call again" }, { timeout: 4000 })).toBeTruthy();
    expect((await screen.findByRole("alert")).textContent).toBe("Not saved yet. The AI is off.");
    await waitFor(() => { expect(says()[0]).toBe("Save"); });
    expect(saves()).toHaveLength(0);
    expect(screen.getByText(WORDS), "the full call").toBeTruthy();
  });

  it("pressed again just as the call has ended: saved once, and Save works again if that is refused", async () => {
    await openCall(page);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    recorder.slow = true;
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    const form = formOf() as HTMLFormElement;
    await act(async () => {
      recorder.done?.();
      for (let i = 0; i < 10; i += 1) { fireEvent.submit(form); await Promise.resolve(); }
    });
    await answer(failure("INTERNAL", "HyPlug is restarting.", undefined, 503));
    expect(saves()).toHaveLength(1);
    await waitFor(() => { expect(says()[0]).toBe("Save"); });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await answer();
    await waitFor(() => { expect(window.location.hash).toBe(record); });
    expect(saves()).toHaveLength(2);
  });

  it("waits for words still being read from the mic: they are never lost with the page", async () => {
    await openCall(page);
    typeNotes();
    act(() => { holdPage(page, "mic", WORDS_READ); });
    expect(says()[0]).toBe("Save (off)");
    expect(screen.getByText(WORDS_FIRST)).toBeTruthy();
    fireEvent.submit(formOf() as HTMLFormElement);
    expect(saves()).toHaveLength(0);
    act(() => { releasePage(page, "mic"); });
    expect(says()[0]).toBe("Save");
  });

  it("first pressed just as the call has ended by itself: Save is not left saying it is saving", async () => {
    await openCall(page);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    recorder.slow = true;
    fireEvent.click(screen.getByRole("button", { name: "End" }));
    act(() => { recorder.done?.(); fireEvent.submit(formOf() as HTMLFormElement); }); // its last words are in, the form not told yet
    expect(await screen.findByText(/^Sort the call into the boxes first/), "what Save waits for").toBeTruthy();
    expect(says()[0]).toBe("Save (off)");
    fireEvent.change(screen.getByLabelText("Call notes"), { target: { value: "" } }); // the full call is kept
    expect(says()[0]).toBe("Save");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await answer();
    await waitFor(() => { expect(window.location.hash).toBe(record); });
    expect(saves()).toHaveLength(1);
  });

  it("the answer lost on its way: says it may be saved already, and Save again is still that call", async () => {
    await openCall(page);
    typeNotes();
    vi.mocked(api.POST).mockImplementationOnce((() => Promise.reject(new TypeError("Failed to fetch"))) as never);
    const read = () => vi.mocked(api.GET).mock.calls.length;
    const before = read();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(NO_ANSWER)).toBeTruthy();
    expect(screen.queryByText("Failed to fetch")).toBeNull();
    if (name === "Screening call") await waitFor(() => { expect(read(), "the calls listed beside it are read again").toBeGreaterThan(before); });
    expect(screen.getByLabelText<HTMLTextAreaElement>("Other notes").value).toBe("Call back Monday");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await answer();
    await waitFor(() => { expect(window.location.hash).toBe(record); });
    expect(saveKeys()).toHaveLength(2);
    expect(new Set(saveKeys()).size).toBe(1);
    await go(page); // another call
    await screen.findByRole("button", { name: "Save" });
    typeNotes("A second call");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await answer();
    expect(new Set(saveKeys()).size).toBe(2);
  });

  it("reloaded while it is being saved: the browser asks first, and Save after it is still that call", async () => {
    await openCall(page);
    typeNotes();
    expect(asksToLeave(), "what is typed comes back").toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(asksToLeave()).toBe(true);
    reload();
    expect(await screen.findByText(RESTORED)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(saves()).toHaveLength(2); });
    expect(new Set(saveKeys()).size).toBe(1);
  });

  it("saved already without what was changed since: says so, all of it kept", async () => {
    await openCall(page);
    typeNotes();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await answer(failure("CALL_SAVED_ALREADY", "This call is saved already, as it was when Save was first pressed.", undefined, 409));
    expect(await screen.findByText(/This call is saved already/)).toBeTruthy();
    expect(screen.getByLabelText<HTMLTextAreaElement>("Other notes").value).toBe("Call back Monday");
    expect(window.location.hash).toBe(page);
    expect(asksToLeave()).toBe(false);
  });
});
