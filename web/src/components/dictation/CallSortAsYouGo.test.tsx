// A recorded call is sorted into the boxes while it goes on: a question the
// words end on waits for its answer, a failing AI is not asked with every
// piece, and words said while a Sort runs are sorted after it.
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { renderWithClient, sentBody } from "../../test-utils";
import { browser, fakeCallBrowser, Screen, server } from "./callFakes";
import { PART_MS } from "./useCallRecording";

fakeCallBrowser();

describe("sorting a call as it goes", () => {
  it("sorts the call into the boxes as it goes, keeps the whole call, and sorts only what is left at End", async () => {
    browser();
    const first = "So what made you look for a move? There has been no growth since the merger and the team keeps shrinking.";
    const { sortAsked } = server([first, "Notice is one month."], false);
    const onSorted = vi.fn();
    renderWithClient(<Screen onSorted={onSorted} />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    await screen.findByRole("button", { name: "End" });
    await act(async () => { await vi.advanceTimersByTimeAsync(PART_MS); }); // the first piece goes
    await waitFor(() => { expect(sortAsked).toHaveBeenCalledTimes(1); }, { timeout: 8000 });
    expect(screen.getByRole("button", { name: "End" })).toBeTruthy(); // sorted while the call goes on
    expect(sentBody(sortAsked, 0)).toMatchObject({ text: first, kind: "call" });
    await waitFor(() => { expect(onSorted).toHaveBeenCalledTimes(1); }, { timeout: 4000 });

    fireEvent.click(screen.getByRole("button", { name: "End" }));
    await waitFor(() => { expect(sortAsked).toHaveBeenCalledTimes(2); }, { timeout: 8000 });
    expect((sentBody(sortAsked, 1) as { text: string }).text).toBe("Notice is one month."); // only what was left
    await waitFor(() => { expect(screen.getByTestId("kept").textContent).toBe(`${first} Notice is one month.`); }); // the whole call
    expect(await screen.findByText(/call sorted into the boxes/, {}, { timeout: 4000 })).toBeTruthy();
  }, 20000);

  it("leaves a question the words end on to be sorted with its answer", async () => {
    browser();
    const said = "There has been no growth since the merger and the team keeps shrinking every quarter.";
    const { sortAsked } = server([`${said} What is your notice period?`, "One month."], false);
    renderWithClient(<Screen />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    await screen.findByRole("button", { name: "End" });
    await act(async () => { await vi.advanceTimersByTimeAsync(PART_MS); });
    await waitFor(() => { expect(sortAsked).toHaveBeenCalledTimes(1); }, { timeout: 8000 });
    expect(sentBody(sortAsked, 0)).toMatchObject({ text: said, kind: "call" }); // not the question: its answer is to come
    await waitFor(() => { expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: /Call notes/ }).value).toBe("What is your notice period?"); });
    fireEvent.click(screen.getByRole("button", { name: "End" }));
    await waitFor(() => { expect(sortAsked).toHaveBeenCalledTimes(2); }, { timeout: 8000 });
    expect(sentBody(sortAsked, 1)).toMatchObject({ text: "What is your notice period? One month.", kind: "call" }); // together
  }, 20000);

  it("stops asking the AI as the call goes on once it fails, and asks again at End", async () => {
    browser();
    const piece = (n: number) => `Piece ${String(n)} of the call has more than a dozen words in it, all of them about the role.`;
    const { sortAsked } = server([piece(1), piece(2), piece(3), ""], false, () => "failed");
    renderWithClient(<Screen />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    await screen.findByRole("button", { name: "End" });
    for (let i = 0; i < 3; i += 1) {
      await act(async () => { await vi.advanceTimersByTimeAsync(PART_MS); });
      await act(async () => { await vi.advanceTimersByTimeAsync(2000); }); // read, and the sort answered
    }
    await waitFor(() => { expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: /Call notes/ }).value).toContain("Piece 3"); });
    expect(sortAsked).toHaveBeenCalledTimes(1); // not again with every piece
    fireEvent.click(screen.getByRole("button", { name: "End" }));
    await waitFor(() => { expect(sortAsked).toHaveBeenCalledTimes(2); }, { timeout: 8000 });
    expect((sentBody(sortAsked, 1) as { text: string }).text).toBe(`${piece(1)} ${piece(2)} ${piece(3)}`);
    expect(await screen.findByRole("button", { name: /Sort the call again/ }, { timeout: 4000 })).toBeTruthy();
  }, 30000);

  it("sorts what was said while Sort was running, once that sort is done", async () => {
    browser();
    let sorting = true;
    const { sortAsked } = server(["Notice is one month, can negotiate.", ""], false, () => (sorting ? "sorting" : "done"));
    renderWithClient(<Screen />);
    const box = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: /Call notes/ });
    fireEvent.change(box(), { target: { value: "Leaving: no growth." } });
    fireEvent.click(screen.getByRole("button", { name: "Sort" }));
    await waitFor(() => { expect(sortAsked).toHaveBeenCalledTimes(1); });
    fireEvent.click(screen.getByRole("button", { name: "Speak the call notes" }));
    await screen.findByRole("button", { name: "Stop and write it in the call notes" });
    await act(async () => { await vi.advanceTimersByTimeAsync(PART_MS); });
    await waitFor(() => { expect(box().value).toContain("Notice is one month"); }, { timeout: 4000 });
    fireEvent.click(screen.getByRole("button", { name: "Stop and write it in the call notes" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); }); // all of it read, while the Sort still runs
    expect(sortAsked).toHaveBeenCalledTimes(1);
    sorting = false;
    await waitFor(() => { expect(sortAsked).toHaveBeenCalledTimes(2); }, { timeout: 8000 });
    expect(sentBody(sortAsked, 1)).toMatchObject({ text: "Notice is one month, can negotiate.", kind: "notes" });
  }, 20000);

  it("sorts Chinese as the call goes on too (written without spaces)", async () => {
    browser();
    const said = "他说公司合并以后没有成长空间。团队一直在缩小，所以想换工作。";
    const { sortAsked } = server([said, ""], false);
    renderWithClient(<Screen />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    await screen.findByRole("button", { name: "End" });
    await act(async () => { await vi.advanceTimersByTimeAsync(PART_MS); });
    await waitFor(() => { expect(sortAsked).toHaveBeenCalledTimes(1); }, { timeout: 8000 });
    expect(screen.getByRole("button", { name: "End" })).toBeTruthy(); // while the call goes on
    expect(sentBody(sortAsked, 0)).toMatchObject({ text: said, kind: "call" });
  }, 20000);
});
