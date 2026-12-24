// A call saved is left for good (1.253.18): the person lands on the main
// profile, the call page never comes back by itself, and work not saved is
// still kept.
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RESTORED } from "../components/callDraft";
import { failure } from "../test-utils";
import { answer, back, BOTH, CALLS, DANA, endCallPages, formOf, go, JOBS, kept, openCall, reads, reload, saveButtons, saves, scrolls, says, startCallPages, tab, typeNotes } from "./callPagesFixtures";
import { recorder } from "./callRecordingFixture";

vi.mock("../components/dictation/useCallRecording", async (original) => ({
  ...await original<typeof import("../components/dictation/useCallRecording")>(),
  canRecordCall: () => true, useCallRecording: (await import("./callRecordingFixture")).useFakeRecording,
}));
beforeEach(startCallPages);
afterEach(endCallPages);

describe.each(CALLS)("$name at $page, saved", ({ page, record, name }) => {
  it("lands on the main profile at once, with nothing slow waited for, and says so there", async () => {
    await openCall(page);
    typeNotes();
    const places = window.history.length;
    reads.stuck = true; // no list answers any more
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(says()).toEqual(["Saving… (off)", "Saving… (off)"]); });
    await answer();
    await waitFor(() => { expect(window.location.hash).toBe(record); });
    await screen.findByRole("heading", { name: "Profile" });
    expect(screen.getByTestId("line").textContent).toMatch(new RegExp(`^${name} saved.* It is under Activity\\.$`));
    expect(formOf(), "the call page is gone, not kept behind").toBeNull();
    expect(kept()).toBe("");
    expect(tab(record)?.getAttribute("href"), "its tab leads to the profile").toBe(record);
    expect(tab(record)?.closest(".open-tab")?.className).not.toMatch(/done|live/);
    expect(window.history.length, "in the call's place in the history: Back does not return to it").toBe(places);
    expect(saves()).toHaveLength(1);
    expect(scrolls, "at its top, not as far down as Save was").toEqual([{ top: 0 }]);
    await go(JOBS);
    await go(record);
    expect(screen.getByTestId("line").textContent, "said once").toBe("");
  });
});

describe.each(CALLS)("$name at $page, recorded", ({ page }) => {
  it("is not ended by Enter in a box, only by Save; with no recording Enter saves, as in any form", async () => {
    await openCall(page);
    typeNotes();
    const enterIn = (box: HTMLInputElement) => { if (fireEvent.keyDown(box, { key: "Enter" })) box.form?.requestSubmit(); }; // as a browser does
    const tick = screen.getByRole<HTMLInputElement>("checkbox", { name: /^Sensitive note/ });
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    enterIn(tick);
    expect(screen.getByRole("button", { name: "End" }), "the recording goes on").toBeTruthy();
    expect(says()).toEqual(["Save", expect.stringMatching(/^Save the /)]);
    expect(fireEvent.keyDown(screen.getByLabelText("Other notes"), { key: "Enter" }), "a new line in the notes, as ever").toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "End" }));
    fireEvent.change(screen.getByLabelText("Call notes"), { target: { value: "" } }); // nothing left to sort
    expect(saves()).toHaveLength(0);
    enterIn(tick);
    await waitFor(() => { expect(saves()).toHaveLength(1); });
  });
});

describe.each(BOTH)("$name", ({ page, record, name }) => {
  it("saved while the person is on another page: they stay there, the call page is given up, and Back does not reopen it empty", async () => {
    await openCall(page);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    recorder.slow = true;
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await go(JOBS); // right after the press, its last words still being read
    expect(kept()).toBe(`${page}:The call is being read`);
    expect(saves()).toHaveLength(0);
    act(() => { recorder.done?.(); });
    await waitFor(() => { expect(saves()).toHaveLength(1); });
    expect(kept()).toMatch(/is not saved yet|is being saved/);
    await answer();
    await waitFor(() => { expect(kept(), "not kept as finished work to look at").toBe(""); });
    await go(JOBS);
    expect(window.location.hash).toBe(JOBS);
    expect(screen.getByText("Jobs page")).toBeTruthy();
    expect(formOf()).toBeNull();
    expect(tab(record)?.getAttribute("href")).toBe(record);
    expect(tab(record)?.closest(".open-tab")?.className).not.toMatch(/done|live/);

    act(() => { window.history.back(); }); // the call page's place in the history
    await screen.findByRole("heading", { name: "Profile" });
    expect(window.location.hash).toBe(record);
    expect(screen.getByTestId("line").textContent).toMatch(new RegExp(`^${name} saved`));
    expect(saves()).toHaveLength(1);
    expect(scrolls, "the page they are on is not moved").toEqual([]);
  });

  it("opened twice and saved: Back never opens an empty form, at either visit, nor after a reload", async () => {
    await openCall(page);
    await go(record); // looked at, nothing typed
    await go(page);
    await screen.findByRole("button", { name: "Save" });
    typeNotes();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await answer();
    await screen.findByRole("heading", { name: "Profile" });
    reload();
    await back(); // the profile, between the two visits
    await back(); // the first visit
    expect(formOf()).toBeNull();
    expect(window.location.hash).toBe(record);
    await screen.findByRole("heading", { name: "Profile" });
    await go(page); // opened again for another call: a new one, through a reload too
    await screen.findByRole("button", { name: "Save" });
    reload();
    await screen.findByRole("button", { name: "Save" });
    expect(window.location.hash).toBe(page);
    expect(saves()).toHaveLength(1);
  });

  it("typed, left, brought back by its tab, reloaded and saved: Back never opens an empty form", async () => {
    await openCall(page);
    typeNotes();
    await go(JOBS);
    await go(page); // its tab: another place in the history
    reload();
    await screen.findByText(RESTORED);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await answer();
    await screen.findByRole("heading", { name: "Profile" });
    await back(); // Jobs
    await back(); // the first visit
    expect(formOf()).toBeNull();
    expect(window.location.hash).toBe(record);
  });

  it("saved while the person is on another page, then reloaded: Back still leads to the profile", async () => {
    await openCall(page);
    typeNotes();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await go(JOBS);
    await answer();
    await waitFor(() => { expect(kept()).toBe(""); });
    reload();
    act(() => { window.history.back(); });
    await screen.findByRole("heading", { name: "Profile" });
    expect(window.location.hash).toBe(record);
  });

  it("brought back after a reload and saved from another page: given up too", async () => {
    await openCall(page);
    typeNotes();
    reload();
    expect(await screen.findByText(RESTORED)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await go(record); // the candidate's own profile
    await answer();
    await waitFor(() => { expect(kept()).toBe(""); });
    expect(tab(record)?.getAttribute("href")).toBe(record);
    expect(screen.getByTestId("line").textContent, "said on the profile already open").toMatch(/saved/);
  });

  it("saved with a warning still showing in the form: not kept as if refused", async () => {
    await openCall(page);
    typeNotes();
    const warning = document.createElement("p");
    warning.setAttribute("role", "alert");
    warning.textContent = "Nothing was heard on the call";
    formOf()?.append(warning);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await answer();
    await screen.findByRole("heading", { name: "Profile" });
    expect(kept()).toBe("");
    expect(tab(record)?.getAttribute("href")).toBe(record);
  });

  it("is kept as before when its save fails while the person is on another page", async () => {
    await openCall(page);
    typeNotes();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await go(JOBS);
    await answer(failure("INTERNAL", "HyPlug is restarting.", undefined, 503));
    await waitFor(() => { expect(kept()).toContain("What you typed is not saved yet"); });
    expect(tab(record)?.getAttribute("href"), "its tab goes back to it").toBe(page);
    await go(page);
    expect(screen.getByLabelText<HTMLTextAreaElement>("Other notes").value).toBe("Call back Monday");
    expect(says()[0]).toBe("Save");
  });

});

describe("work not saved", () => {
  it("another call recorded and not saved is kept when one is saved, its tab going back to it", async () => {
    await openCall(`${DANA}/update-call`);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    fireEvent.click(screen.getByRole("button", { name: "End" }));
    await go(`${DANA}/screening`);
    await screen.findByRole("form", { name: "Screening call" });
    fireEvent.click(saveButtons()[0] as HTMLButtonElement);
    await answer();
    await screen.findByRole("heading", { name: "Profile" });
    expect(kept()).toBe(`${DANA}/update-call:A recorded call is not saved yet`);
    expect(tab(DANA)?.getAttribute("href")).toBe(`${DANA}/update-call`);
    expect(tab(DANA)?.closest(".open-tab")?.classList.contains("live")).toBe(true);
  });

  it("a call page opened again after its call was saved is kept for its new work", async () => {
    await openCall(`${DANA}/update-call`);
    typeNotes();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await answer();
    await screen.findByRole("heading", { name: "Profile" });
    await go(`${DANA}/update-call`);
    await screen.findByRole("button", { name: "Save" });
    expect(screen.getByLabelText<HTMLTextAreaElement>("Other notes").value).toBe("");
    typeNotes("A second call");
    await go(JOBS);
    expect(kept()).toBe(`${DANA}/update-call:What you typed is not saved yet`);
  });
});
