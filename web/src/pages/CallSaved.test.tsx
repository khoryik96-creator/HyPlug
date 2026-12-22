// A call saved is left for good (1.253.14): the person lands on the main
// profile, the call page never comes back by itself, and work not saved is
// still kept.
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RESTORED } from "../components/callDraft";
import { failure } from "../test-utils";
import { answer, BOTH, CALLS, DANA, endCallPages, formOf, go, JOBS, kept, openCall, reads, reload, saveButtons, saves, says, startCallPages, tab, typeNotes } from "./callPagesFixtures";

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
    await go(JOBS);
    await go(record);
    expect(screen.getByTestId("line").textContent, "said once").toBe("");
  });
});

describe.each(BOTH)("$name", ({ page, record, name }) => {
  it("saved while the person is on another page: they stay there, the call page is given up, and Back does not reopen it empty", async () => {
    await openCall(page);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(says(), "the call still goes on").toEqual(["End the call first (off)", "End the call first (off)"]);
    fireEvent.click(screen.getByRole("button", { name: "End" }));
    await waitFor(() => { expect(saves()).toHaveLength(1); });
    await go(JOBS);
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

  it("a reference check written up is kept when one from a file is saved from the same page, the file not saved again", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(() => Promise.resolve(new Response(JSON.stringify({ id: "note_1" }), { status: 201 })));
    await openCall(`${DANA}/reference-check`);
    typeNotes("Would rehire");
    fireEvent.click(screen.getByRole("button", { name: "Upload a file instead" }));
    fireEvent.change(screen.getByLabelText("Drop the referee's file here"), { target: { files: [new File(["%PDF-1.4"], "Reference.pdf")] } });
    const form = screen.getByRole<HTMLFormElement>("form", { name: "Reference check from a file" });
    act(() => { fireEvent.submit(form); fireEvent.submit(form); });
    await screen.findByRole("heading", { name: "Profile" });
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    expect(window.location.hash).toBe(DANA);
    expect(screen.getByTestId("line").textContent).toBe("Reference check saved, with the referee's file. It is under Activity.");
    expect(kept(), "the write-up is not saved yet").toBe(`${DANA}/reference-check:What you typed is not saved yet`);
    await go(`${DANA}/reference-check`);
    expect(screen.queryByText("Reference.pdf"), "saved: not there to save again").toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Write it up" }));
    expect(screen.getByLabelText<HTMLTextAreaElement>("Other notes").value).toBe("Would rehire");
  });
});
