// A recorded call, or what the mic hears, is written into the call notes
// only: the other boxes are left to the person, who may type in them while
// it goes on (nothing is put into them under the cursor). "Sort into the
// boxes" sorts it, once they ask.
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { renderWithClient, sentBody } from "../../test-utils";
import { browser, fakeCallBrowser, Screen, server } from "./callFakes";
import { LEFT_OUT } from "./callWords";
import { PART_MS } from "./useCallRecording";

fakeCallBrowser();
const box = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: /Call notes/ });

describe("a call written in first, sorted when asked", () => {
  it("writes a recorded call into the call notes only, and sorts it when asked", async () => {
    browser();
    const first = "So what made you look for a move? There has been no growth since the merger and the team keeps shrinking.";
    const { sortAsked } = server([first, "Notice is one month."], false);
    const onSorted = vi.fn();
    const onBusy = vi.fn();
    renderWithClient(<Screen onSorted={onSorted} onBusy={onBusy} />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    await screen.findByRole("button", { name: "End" });
    await act(async () => { await vi.advanceTimersByTimeAsync(PART_MS); }); // the first piece goes
    await waitFor(() => { expect(box().value).toBe(first); }, { timeout: 8000 });
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(sortAsked, "nothing sorted while the call goes on").not.toHaveBeenCalled();
    expect(onSorted).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "End" }));
    await waitFor(() => { expect(box().value).toBe(`${first} Notice is one month.`); }, { timeout: 8000 });
    await waitFor(() => { expect(screen.getByTestId("kept").textContent).toBe(`${first} Notice is one month.`); }); // the whole call
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(sortAsked, "nor when it ends").not.toHaveBeenCalled();
    expect(screen.getByText(/1-min call is in the call notes/)).toBeTruthy();
    expect(onBusy, "saved once sorted: salary talk never stays among the notes").toHaveBeenLastCalledWith(expect.stringMatching(/Sort the call/));

    fireEvent.click(screen.getByRole("button", { name: "Sort into the boxes" }));
    await waitFor(() => { expect(sortAsked).toHaveBeenCalledTimes(1); });
    expect(sentBody(sortAsked)).toMatchObject({ text: `${first} Notice is one month.`, kind: "call" });
    await waitFor(() => { expect(onSorted).toHaveBeenCalledTimes(1); }, { timeout: 4000 });
    expect(box().value).toBe("");
    expect(await screen.findByText(/call sorted into the boxes/)).toBeTruthy();
    expect(onBusy).toHaveBeenLastCalledWith(null);
  }, 30000);

  it("writes what the mic hears into the call notes, and sorts it when asked", async () => {
    browser();
    const said = "Leaving because there has been no growth since the merger and the team keeps shrinking.";
    const { sortAsked } = server([said, ""], false);
    renderWithClient(<Screen />);
    fireEvent.click(screen.getByRole("button", { name: "Speak the call notes" }));
    await screen.findByRole("button", { name: "Stop and write it in the call notes" });
    await act(async () => { await vi.advanceTimersByTimeAsync(PART_MS); });
    await waitFor(() => { expect(box().value).toContain("no growth"); }, { timeout: 4000 });
    fireEvent.click(screen.getByRole("button", { name: "Stop and write it in the call notes" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); }); // all of it read
    expect(box().value).toBe(said);
    expect(sortAsked).not.toHaveBeenCalled();
    expect(screen.getByText(/Not sorted yet: Save keeps it as it is, with the other notes/), "said plainly, not held back").toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Sort into the boxes" }));
    await waitFor(() => { expect(sortAsked).toHaveBeenCalledTimes(1); });
    expect(sentBody(sortAsked)).toMatchObject({ text: said, kind: "notes" });
  }, 20000);

  it("keeps a call that could not be sorted out of the notes, and offers to sort it again", async () => {
    browser();
    const said = "No growth since the merger, and the pay now is eight thousand two hundred a month.";
    const { sortAsked } = server([said], false, () => "failed");
    const onBusy = vi.fn();
    renderWithClient(<Screen onBusy={onBusy} />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    fireEvent.click(await screen.findByRole("button", { name: "End" }));
    await waitFor(() => { expect(box().value).toBe(said); }, { timeout: 8000 });
    fireEvent.click(screen.getByRole("button", { name: "Sort into the boxes" }));
    expect(await screen.findByRole("button", { name: /Sort the call again/ }, { timeout: 4000 })).toBeTruthy();
    expect(box().value, "not left among the notes").toBe("");
    // The button shows as the sort stops; saving is let go of once it has.
    await waitFor(() => { expect(onBusy, "saved without it: the full call keeps it").toHaveBeenLastCalledWith(null); });
    fireEvent.click(screen.getByRole("button", { name: /Sort the call again/ }));
    await waitFor(() => { expect(sortAsked).toHaveBeenCalledTimes(2); });
    expect(sentBody(sortAsked, 1)).toMatchObject({ text: said, kind: "call" });
  }, 20000);

  it("keeps the words of a call the AI found nothing in, and offers to sort it again (1.308.1)", async () => {
    browser();
    const said = "No growth since the merger, and one month of notice.";
    let how: "nothing" | "done" = "nothing";
    const { sortAsked } = server([said], false, () => how);
    const onSorted = vi.fn();
    renderWithClient(<Screen onSorted={onSorted} canKeep={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    fireEvent.click(await screen.findByRole("button", { name: "End" }));
    await waitFor(() => { expect(box().value).toBe(said); }, { timeout: 8000 });
    fireEvent.click(screen.getByRole("button", { name: "Sort into the boxes" }));
    const again = await screen.findByRole("button", { name: /Sort the call again/ }, { timeout: 4000 });
    expect(screen.getByRole("alert").textContent, "the call is not kept: a save now would leave it out")
      .toBe(`The AI found nothing for the boxes: the full call is below; sort it again, or fill the boxes from it. ${LEFT_OUT}`);
    expect(screen.queryByText(/call sorted into the boxes/)).toBeNull();
    expect(onSorted).not.toHaveBeenCalled();

    how = "done";
    fireEvent.click(again);
    expect(await screen.findByText(/call sorted into the boxes/, {}, { timeout: 4000 })).toBeTruthy();
    expect(sentBody(sortAsked, 1)).toMatchObject({ text: said, kind: "call" });
    expect(onSorted).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: /Sort the call again/ })).toBeNull();
  }, 20000);

  it("takes a part of a long call with nothing for the boxes for small talk (1.308.1)", async () => {
    browser();
    const said = [...Array.from({ length: 600 }, (_, i) => `Point ${String(i)} is about the role, the team and why the move makes sense now.`), "Bye."].join(" ");
    const answers = ["done", "nothing"] as const; // over 40,000 characters: two parts
    let n = 0;
    const { sortAsked } = server([said], false, () => answers[Math.min(n++, 1)] ?? "nothing");
    const onSorted = vi.fn();
    renderWithClient(<Screen onSorted={onSorted} />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    fireEvent.click(await screen.findByRole("button", { name: "End" }));
    await waitFor(() => { expect(box().value).toBe(said); }, { timeout: 8000 });
    fireEvent.click(screen.getByRole("button", { name: "Sort into the boxes" }));
    expect(await screen.findByText(/call sorted into the boxes/, {}, { timeout: 6000 })).toBeTruthy();
    expect(sortAsked).toHaveBeenCalledTimes(2);
    expect(onSorted).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).toBeNull();
  }, 20000);

  it("gives up on an AI that does not answer in 6 minutes: the call can be sorted again", async () => {
    browser();
    const { sortAsked } = server(["Notice is one month."], false, () => "sorting");
    renderWithClient(<Screen />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    fireEvent.click(await screen.findByRole("button", { name: "End" }));
    await waitFor(() => { expect(box().value).toBe("Notice is one month."); }, { timeout: 8000 });
    fireEvent.click(await screen.findByRole("button", { name: "Sort into the boxes" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(358_000); });
    expect(screen.getByText(/Sorting into the boxes…/)).toBeTruthy();
    await act(async () => { await vi.advanceTimersByTimeAsync(4000); });
    expect(screen.getByRole("alert").textContent).toBe("The AI is not answering: the full call is below; sort it again, or fill the boxes from it.");
    expect(screen.getByRole("button", { name: /Sort the call again/ })).toBeTruthy();
    expect(sortAsked).toHaveBeenCalledTimes(1);
  }, 20000);

  it("may be saved without sorting once the call notes are emptied, not once the call's words are back", async () => {
    browser();
    server(["Notice is one month."], false);
    const onBusy = vi.fn();
    renderWithClient(<Screen onBusy={onBusy} />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    fireEvent.click(await screen.findByRole("button", { name: "End" }));
    await waitFor(() => { expect(box().value).toBe("Notice is one month."); }, { timeout: 8000 });
    // Its last words come in a moment before the call has ended ("The call is ending…" until then).
    await waitFor(() => { expect(onBusy).toHaveBeenLastCalledWith("Sort the call into the boxes first (or empty the call notes: the full call is kept)."); });
    fireEvent.change(box(), { target: { value: "" } });
    expect(onBusy).toHaveBeenLastCalledWith(null);
    fireEvent.change(box(), { target: { value: "Calls back Friday." } }); // the person's own words
    expect(onBusy).toHaveBeenLastCalledWith(null);
    fireEvent.change(box(), { target: { value: "Calls back Friday. Notice is one month." } }); // the call's words back (undone, pasted)
    expect(onBusy, "salary talk never stays among the notes").toHaveBeenLastCalledWith(expect.stringMatching(/Sort the call/));
  }, 20000);

  it("says emptying the call notes leaves the call out when it is not kept", async () => {
    browser();
    server(["Notice is one month."], false);
    const onBusy = vi.fn();
    renderWithClient(<Screen onBusy={onBusy} canKeep={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    fireEvent.click(await screen.findByRole("button", { name: "End" }));
    await waitFor(() => { expect(box().value).toBe("Notice is one month."); }, { timeout: 8000 });
    await waitFor(() => { expect(onBusy).toHaveBeenLastCalledWith("Sort the call into the boxes first (emptying the call notes leaves the call out: it is not kept)."); });
  }, 20000);
});
