// The two ways to record a reference check on one page, each with its own save
// (1.253.18): one saved goes to the profile, and never takes with it what the
// other holds.
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { answer, back, DANA, endCallPages, formOf, go, JOBS, kept, openCall, reads, saves, saveKeys, startCallPages, tab, typeNotes } from "../pages/callPagesFixtures";

vi.mock("./dictation/useCallRecording", async (original) => ({
  ...await original<typeof import("./dictation/useCallRecording")>(),
  canRecordCall: () => true, useCallRecording: (await import("../pages/callRecordingFixture")).useFakeRecording,
}));

const PAGE = `${DANA}/reference-check`;
let answers: ((r: Response) => void)[] = [];
const files = () => vi.mocked(globalThis.fetch).mock.calls.map((c) => c[1]?.body as FormData);
/** The server answers a file's save. */
const answerFile = async (r = new Response(JSON.stringify({ id: "note_1" }), { status: 201 })) => {
  await waitFor(() => { expect(answers.length).toBeGreaterThan(0); });
  await act(async () => { answers.shift()?.(r); await new Promise((next) => { setTimeout(next, 20); }); });
};
const way = (name: "Write it up" | "Upload a file instead") => { fireEvent.click(screen.getByRole("button", { name })); };
const REFERENCE = new File(["%PDF-1.4"], "Reference.pdf", { lastModified: 1 });
const choose = (file = REFERENCE) => { fireEvent.change(screen.getByLabelText("Drop the referee's file here"), { target: { files: [file] } }); };
const saveFile = () => { fireEvent.submit(screen.getByRole("form", { name: "Reference check from a file" })); };

beforeEach(() => {
  startCallPages();
  answers = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(() => new Promise((resolve) => { answers.push(resolve); }));
});
afterEach(endCallPages);

describe("the referee's file", () => {
  it("saved after going to the write-up on the same page: goes to the profile all the same, saying so", async () => {
    await openCall(PAGE);
    way("Upload a file instead");
    choose();
    saveFile();
    way("Write it up");
    expect(screen.getByText("The referee's file is still being saved.")).toBeTruthy();
    await answerFile();
    await screen.findByRole("heading", { name: "Profile" });
    expect(window.location.hash).toBe(DANA);
    expect(screen.getByTestId("line").textContent).toBe("Reference check saved, with the referee's file. It is under Activity.");
    expect(formOf()).toBeNull();
    expect(kept()).toBe("");
    expect(files()).toHaveLength(1);
  });

  it("not saved while the write-up is in front: said there, the file still chosen, and kept once when sent again", async () => {
    await openCall(PAGE);
    way("Upload a file instead");
    choose();
    saveFile();
    way("Write it up");
    await answerFile(new Response("<html>Bad gateway</html>", { status: 502 }));
    expect(screen.getByText("The referee's file may not be saved: see why under Upload a file instead.")).toBeTruthy();
    way("Upload a file instead");
    expect(screen.getByText("Reference.pdf")).toBeTruthy();
    expect(screen.getByText(/HyPlug did not answer, so this may be saved already/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Choose another file" }));
    choose(); // the same one
    saveFile();
    await answerFile(new Response(null, { status: 504 }));
    fireEvent.click(screen.getByRole("button", { name: "Choose another file" }));
    choose(new File(["%PDF-1.4"], "Another referee.pdf"));
    saveFile();
    const keys = files().map((f) => f.get("saveKey"));
    expect(keys[1], "the same check, however often it is sent").toBe(keys[0]);
    expect(keys[2], "another file is another check").not.toBe(keys[0]);
  });

  it("keeps the write-up typed under it when it is saved, the file not there to save again", async () => {
    await openCall(PAGE);
    typeNotes("Would rehire");
    way("Upload a file instead");
    choose();
    const form = screen.getByRole<HTMLFormElement>("form", { name: "Reference check from a file" });
    act(() => { fireEvent.submit(form); fireEvent.submit(form); });
    await answerFile();
    await screen.findByRole("heading", { name: "Profile" });
    expect(files()).toHaveLength(1);
    expect(kept(), "the write-up is not saved yet").toBe(`${PAGE}:What you typed is not saved yet`);
    await go(PAGE);
    expect(screen.getByLabelText<HTMLTextAreaElement>("Other notes").value, "it is the one in front").toBe("Would rehire");
    way("Upload a file instead");
    expect(screen.queryByText("Reference.pdf"), "saved: not there to save again").toBeNull();
  });

  it("saved, the write-up beside it brought back with Back at an earlier visit: another file can be chosen there", async () => {
    await openCall(PAGE);
    typeNotes("Would rehire");
    await go(JOBS);
    await go(PAGE);
    way("Upload a file instead");
    choose();
    saveFile();
    await answerFile();
    await screen.findByRole("heading", { name: "Profile" });
    await back(); // Jobs
    await back(); // the first visit: the write-up is not saved
    expect(screen.getByLabelText<HTMLTextAreaElement>("Other notes").value).toBe("Would rehire");
    way("Upload a file instead");
    await act(async () => { await new Promise((r) => { setTimeout(r, 20); }); });
    expect(screen.getByLabelText("Drop the referee's file here")).toBeTruthy();
    expect(window.location.hash).toBe(PAGE);
  });

  it("chosen and not saved keeps the page, as typing does", async () => {
    await openCall(PAGE);
    way("Upload a file instead");
    choose();
    await go(JOBS);
    expect(kept()).toBe(`${PAGE}:A referee's file is not saved yet`);
    await go(PAGE);
    expect(screen.getByText("Reference.pdf")).toBeTruthy();
  });
});

describe("the write-up", () => {
  it("could not save by itself once its call ended, the file in front: said there", async () => {
    await openCall(PAGE);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    fireEvent.change(screen.getByLabelText("Call notes"), { target: { value: "Would hire Dana Lim again." } }); // changed: sorted first
    reads.sort = { status: "failed", sections: [], other: null, error: "The AI is off." };
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    way("Upload a file instead");
    expect(screen.getByText("What you wrote up is still being saved.")).toBeTruthy();
    expect(await screen.findByText("What you wrote up may not be saved: see why under Write it up.", {}, { timeout: 4000 })).toBeTruthy();
    expect(saves()).toHaveLength(0);
    way("Write it up");
    expect(screen.getByRole("alert").textContent).toBe("Not saved yet. The AI is off.");
  });

  it("saved by itself keeps the file chosen beside it and what was typed with it, and starts afresh", async () => {
    await openCall(PAGE);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" })); // ends the call
    await waitFor(() => { expect(saves()).toHaveLength(1); });
    way("Upload a file instead");
    expect(screen.getByText("What you wrote up is still being saved.")).toBeTruthy();
    choose();
    fireEvent.input(screen.getByLabelText("Referee's name (optional)"), { target: { value: "Arif Rahman" } });
    await answer();
    await screen.findByRole("heading", { name: "Profile" });
    expect(kept()).toBe(`${PAGE}:What you typed is not saved yet`);
    expect(tab(DANA)?.getAttribute("href"), "its tab leads back to the file").toBe(PAGE);

    await go(PAGE);
    expect(screen.getByText("Reference.pdf")).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>("Referee's name (optional)").value).toBe("Arif Rahman");
    way("Write it up"); // another reference check, not the one saved
    expect(screen.queryByRole("heading", { name: /full call/i })).toBeNull();
    typeNotes("A second referee");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await answer();
    await screen.findByRole("heading", { name: "Profile" });
    expect(new Set(saveKeys()).size, "each its own call").toBe(2);

    await go(PAGE);
    saveFile();
    await answerFile();
    await screen.findByRole("heading", { name: "Profile" });
    expect(kept(), "nothing left on it").toBe("");
  });

  it("typed after opening the file form, and saved from another page: Back does not open an empty one", async () => {
    await openCall(PAGE);
    way("Upload a file instead");
    way("Write it up");
    typeNotes();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await go(JOBS);
    await answer();
    await back();
    expect(formOf()).toBeNull();
    expect(window.location.hash).toBe(DANA);
  });
});
