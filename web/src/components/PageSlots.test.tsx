// Going to another page while a call is sorted (or recorded, or read) keeps
// the page behind, its work going on; coming back finds it as it was left,
// the call sorted in. Its record's tab is marked meanwhile and goes back to
// it; closing that tab asks first.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { ok, renderWithClient, testMe } from "../test-utils";
import { CallTranscript } from "./dictation/CallTranscript";
import { FINISHED, forgetPages, holdPage, releasePage, useKeptPages } from "./keptPages";
import { OpenTabs } from "./OpenTabs";
import { nameTab, openTab, resetTabs } from "./openRecords";
import { PageSlots } from "./PageSlots";
import { TYPED, TYPED_EVENT } from "./typedHold";
import { useDock } from "./useDock";

afterEach(() => { cleanup(); vi.restoreAllMocks(); forgetPages(); resetTabs(); document.body.className = ""; });

const CALL = "#/candidates/cand_01aina/screening";

function CallPage() {
  const [v, setV] = useState("");
  const [got, setGot] = useState("");
  return (
    <>
      <CallTranscript value={v} onValue={setV} sections={[{ key: "rfl", label: "RFL" }]} dictate={false}
        onSorted={(s) => { setGot(s.sections.map((x) => x.text).join(" ")); }} />
      <output data-testid="rfl">{got}</output>
    </>
  );
}

function Pages() {
  const [shown, setShown] = useState(CALL);
  const kept = useKeptPages();
  return (
    <>
      <button type="button" onClick={() => { setShown("#/reports"); }}>Elsewhere</button>
      <button type="button" onClick={() => { setShown(CALL); }}>Back</button>
      <output data-testid="kept">{kept.map((k) => `${k.key}:${k.why}`).join("|")}</output>
      <PageSlots shown={shown} render={(k) => (k === CALL ? <CallPage /> : <p>Reports page</p>)} />
    </>
  );
}

describe("pages kept while their work goes on", () => {
  it("keeps a page whose call is being sorted behind another page, and the call is sorted in when you come back", async () => {
    let answer: unknown = { id: "dso_1", status: "sorting", sections: [], other: null, error: null };
    vi.spyOn(api, "POST").mockResolvedValue(ok(answer));
    vi.spyOn(api, "GET").mockImplementation((() => Promise.resolve(ok(answer))) as never);
    renderWithClient(<Pages />);
    fireEvent.change(screen.getByRole("textbox", { name: "Call notes" }), { target: { value: "Leaving: no growth." } });
    fireEvent.click(screen.getByRole("button", { name: "Sort into the boxes" }));
    expect(await screen.findByText(/Sorting into the boxes…/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Elsewhere" }));
    expect(screen.getByText("Reports page")).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "Call notes" })).toBeNull(); // out of sight…
    expect(document.querySelector(".page-slot[hidden] textarea")).not.toBeNull(); // …but not closed
    expect(screen.getByTestId("kept").textContent).toBe(`${CALL}:The call is being sorted`);

    answer = { id: "dso_1", status: "done", sections: [{ key: "rfl", text: "Leaving: no growth." }], other: "", error: null };
    // The page lets go once it has drawn the sorted call (an effect, a moment
    // after the words appear): wait for that too, on a slow machine.
    await waitFor(() => {
      expect(screen.getByTestId("rfl").textContent).toBe("Leaving: no growth.");
      expect(screen.getByTestId("kept").textContent).toBe(`${CALL}:${FINISHED}`); // done unseen: kept until looked at
    }, { timeout: 4000 });

    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Call notes" }).value).toBe(""); // sorted into the boxes
    expect(screen.getByTestId("kept").textContent).toBe(""); // looked at
    fireEvent.click(screen.getByRole("button", { name: "Elsewhere" }));
    expect(document.querySelector(".page-slot[hidden]")).toBeNull(); // nothing left to keep it for
  });

  it("marks a kept page's record tab, goes back to that page from it, and asks before closing it", () => {
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(path === "/v1/me" ? ok(testMe(["notifications:read"]))
      : ok({ unseen: 0, morningEmail: false, mutedKinds: [], asOf: "2026-11-30T02:00:00Z", items: [] as Schemas["Notification"][] }))) as never);
    openTab("#/candidates/cand_01aina", "candidate");
    nameTab("#/candidates/cand_01aina", "Aina Lee");
    act(() => { holdPage(CALL, "test", "The call is being sorted"); });
    renderWithClient(<OpenTabs hash="#/reports" />);
    const tab = screen.getByRole("link", { name: /Aina Lee/ });
    expect(tab.getAttribute("href")).toBe(CALL); // back to the call, not the profile
    expect(tab.closest(".open-tab")?.classList.contains("live")).toBe(true);
    expect(tab.querySelector('[aria-label="The call is being sorted"]')).not.toBeNull();
    act(() => { releasePage(CALL, "test"); }); // sorted while you were elsewhere: green until looked at
    expect(tab.closest(".open-tab")?.classList.contains("live")).toBe(false);
    expect(tab.closest(".open-tab")?.classList.contains("done")).toBe(true);
    expect(tab.querySelector(`[aria-label="${FINISHED}"]`)).not.toBeNull();
    act(() => { holdPage(CALL, "test", "The call is being sorted"); });

    const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
    fireEvent.click(screen.getByRole("button", { name: "Close Aina Lee" }));
    expect(ask).toHaveBeenCalledWith("The call is being sorted. Close and lose it?");
    expect(screen.getByRole("link", { name: /Aina Lee/ })).toBeTruthy(); // stayed
    ask.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Close Aina Lee" }));
    expect(screen.queryByRole("link", { name: /Aina Lee/ })).toBeNull();
  });

  it("draws no docked assistant over the page shown from a page kept behind it", () => {
    localStorage.setItem("hiringplug.dock.assistant", "right");
    function Dock({ hidden }: { hidden: boolean }) { useDock("assistant", hidden); return null; }
    const view = render(<Dock hidden />);
    expect(document.body.classList.contains("dock-right")).toBe(false);
    view.rerender(<Dock hidden={false} />);
    expect(document.body.classList.contains("dock-right")).toBe(true);
    localStorage.removeItem("hiringplug.dock.assistant");
  });
});

describe("pages kept for what was typed and not saved (1.125.0)", () => {
  const FORM = "#/candidates/cand_01aina/update-call";

  function FormPage() {
    const [open, setOpen] = useState(true);
    const [notes, setNotes] = useState("");
    if (!open) return <p>Closed</p>;
    return (
      <form aria-label="Update call" onSubmit={(e) => { e.preventDefault(); }}>
        <textarea aria-label="Notes" value={notes} onChange={(e) => { setNotes(e.target.value); }} />
        <input type="search" aria-label="Find a question" />
        <button type="submit">Save</button>
        <button type="button" onClick={() => { setOpen(false); }}>Cancel</button>
        <button type="button" onClick={() => { setNotes("Words heard"); }}>Words come in</button>
      </form>
    );
  }

  function Pages() {
    const [shown, setShown] = useState(FORM);
    const kept = useKeptPages();
    return (
      <>
        <button type="button" onClick={() => { setShown("#/contacts"); }}>Elsewhere</button>
        <button type="button" onClick={() => { setShown(FORM); }}>Back</button>
        <output data-testid="kept">{kept.map((k) => `${k.key}:${k.why}`).join("|")}</output>
        <PageSlots shown={shown} render={(k) => (k === FORM ? <FormPage /> : <p>Contacts page</p>)} />
      </>
    );
  }
  const notes = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Notes" });

  it("keeps a half-typed form as it was left while you are on another page, and lets it go once saved", () => {
    renderWithClient(<Pages />);
    fireEvent.input(notes(), { target: { value: "Still keen; notice now 1 month." } });
    fireEvent.click(screen.getByRole("button", { name: "Elsewhere" }));
    expect(screen.getByText("Contacts page")).toBeTruthy();
    expect(screen.getByTestId("kept").textContent).toBe(`${FORM}:${TYPED}`);
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(notes().value, "as it was left").toBe("Still keen; notice now 1 month.");

    fireEvent.submit(notes().closest("form") as HTMLFormElement);
    fireEvent.click(screen.getByRole("button", { name: "Elsewhere" }));
    expect(screen.getByTestId("kept").textContent, "saved: nothing to keep").toBe("");
    expect(document.querySelector(".page-slot[hidden]")).toBeNull();
  });

  it("keeps it when the save was refused, and lets it go once emptied (review of 1.125.0)", () => {
    renderWithClient(<Pages />);
    fireEvent.input(notes(), { target: { value: "Still keen" } });
    const form = notes().closest("form") as HTMLFormElement;
    const refused = document.createElement("p");
    refused.setAttribute("role", "alert");
    refused.textContent = "That email belongs to another contact.";
    form.append(refused); // the form says why it was not saved
    fireEvent.submit(form);
    fireEvent.click(screen.getByRole("button", { name: "Elsewhere" }));
    expect(screen.getByTestId("kept").textContent, "a refused save loses nothing").toBe(`${FORM}:${TYPED}`);
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    refused.remove();
    fireEvent.input(notes(), { target: { value: "" } }); // emptied by hand
    fireEvent.click(screen.getByRole("button", { name: "Elsewhere" }));
    expect(screen.getByTestId("kept").textContent).toBe("");
  });

  it("keeps it for words dictated into a box, as for typing", () => {
    renderWithClient(<Pages />);
    fireEvent.click(screen.getByRole("button", { name: "Words come in" })); // no keystroke: the words are set
    notes().dispatchEvent(new Event(TYPED_EVENT, { bubbles: true })); // as Dictate says it
    fireEvent.click(screen.getByRole("button", { name: "Elsewhere" }));
    expect(screen.getByTestId("kept").textContent).toBe(`${FORM}:${TYPED}`);
  });

  it("does not keep a page for a search typed, nor for a form closed without saving", () => {
    renderWithClient(<Pages />);
    fireEvent.input(screen.getByRole("searchbox", { name: "Find a question" }), { target: { value: "notice" } });
    expect(screen.getByTestId("kept").textContent).toBe("");
    fireEvent.input(notes(), { target: { value: "Draft" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Elsewhere" }));
    expect(screen.getByTestId("kept").textContent).toBe("");
    expect(document.querySelector(".page-slot[hidden]")).toBeNull();
  });
});
