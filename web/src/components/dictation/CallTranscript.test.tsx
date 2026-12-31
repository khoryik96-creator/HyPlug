import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import { ok, renderWithClient } from "../../test-utils";
import { CallTranscript, ROUGH } from "./CallTranscript";
import { addTo, type SortedCall } from "./sortedCall";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function Call({ onSorted }: { onSorted: (s: SortedCall) => void }) {
  const [v, setV] = useState("");
  return <CallTranscript value={v} onValue={setV} sections={[{ key: "rfl", label: "RFL" }]} dictate={false} onSorted={onSorted} />;
}

describe("call notes, in any order", () => {
  it("adds sorted text under what a box has, on a new line", () => {
    expect(addTo("", "No growth.")).toBe("No growth.");
    expect(addTo("Wants more pay. ", "No growth."), "what was typed, as it is").toBe("Wants more pay. \nNo growth.");
  });

  it("keeps what was said while it was being sorted, for the next sort", async () => {
    let answer: unknown = { id: "dso_1", status: "sorting", sections: [], other: null, error: null };
    vi.spyOn(api, "POST").mockResolvedValue(ok(answer));
    vi.spyOn(api, "GET").mockImplementation((() => Promise.resolve(ok(answer))) as never);
    const sorted = vi.fn();
    renderWithClient(<Call onSorted={sorted} />);
    const box = screen.getByRole("textbox", { name: "Call notes" });
    fireEvent.change(box, { target: { value: "Leaving: no growth." } });
    fireEvent.click(screen.getByRole("button", { name: "Sort into the boxes" }));
    expect(await screen.findByText(/Sorting into the boxes…/)).toBeTruthy();
    fireEvent.change(box, { target: { value: "Leaving: no growth. Notice is one month." } }); // said meanwhile
    answer = { id: "dso_1", status: "done", sections: [{ key: "rfl", text: "Leaving: no growth." }], other: "", error: null };
    await waitFor(() => { expect(sorted).toHaveBeenCalled(); }, { timeout: 4000 });
    await waitFor(() => { expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: /Call notes/ }).value).toBe("Notice is one month."); });
  });

  it("says plainly when the notes were sorted roughly, without the AI, to check (1.195.0)", async () => {
    vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "dso_1", status: "sorting", sections: [], other: null, error: null }));
    vi.spyOn(api, "GET").mockResolvedValue(ok({ id: "dso_1", status: "done", rough: true, sections: [{ key: "rfl", text: "No growth since the merger." }], other: "Has a cat.", error: null }));
    const sorted = vi.fn();
    renderWithClient(<Call onSorted={sorted} />);
    fireEvent.change(screen.getByRole("textbox", { name: "Call notes" }), { target: { value: "No growth since the merger. Has a cat." } });
    fireEvent.click(screen.getByRole("button", { name: "Sort into the boxes" }));
    expect(await screen.findByText(ROUGH, {}, { timeout: 4000 })).toBeTruthy();
    expect(ROUGH).toContain("without the AI");
    expect(ROUGH).toContain("Check each box");
    expect(sorted).toHaveBeenCalledWith({ sections: [{ key: "rfl", text: "No growth since the merger." }], other: "Has a cat.", rough: true });
  });

  it("keeps typed notes where they are when the AI brings nothing back, and says so (1.308.1)", async () => {
    vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "dso_1", status: "sorting", sections: [], other: null, error: null }));
    let answer: unknown = { id: "dso_1", status: "done", sections: [{ key: "rfl", text: " " }], other: "", error: null };
    vi.spyOn(api, "GET").mockImplementation((() => Promise.resolve(ok(answer))) as never);
    const sorted = vi.fn();
    renderWithClient(<Call onSorted={sorted} />);
    const box = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Call notes" });
    fireEvent.change(box, { target: { value: "Leaving: no growth." } });
    fireEvent.click(screen.getByRole("button", { name: "Sort into the boxes" }));
    expect((await screen.findByRole("alert", {}, { timeout: 4000 })).textContent).toBe("The AI found nothing for the boxes: the notes stay here, and are saved with the other notes.");
    expect(box.value).toBe("Leaving: no growth.");
    expect(sorted).not.toHaveBeenCalled();

    // Pressed again, with something in "other" only: they are sorted, and nothing is said any more.
    answer = { id: "dso_1", status: "done", sections: [], other: "Leaving: no growth.", error: null };
    fireEvent.click(screen.getByRole("button", { name: "Sort into the boxes" }));
    await waitFor(() => { expect(sorted).toHaveBeenCalledTimes(1); }, { timeout: 4000 });
    expect(box.value).toBe("");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("gives up on an AI that does not answer in 2 minutes, saying so, the notes left where they are", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const sorting = ok({ id: "dso_1", status: "sorting", sections: [], other: null, error: null });
    const post = vi.spyOn(api, "POST").mockResolvedValue(sorting);
    vi.spyOn(api, "GET").mockResolvedValue(sorting);
    const sorted = vi.fn();
    renderWithClient(<Call onSorted={sorted} />);
    const box = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Call notes" });
    fireEvent.change(box, { target: { value: "Leaving: no growth." } });
    fireEvent.click(screen.getByRole("button", { name: "Sort into the boxes" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(118_000); });
    expect(screen.getByText(/Sorting into the boxes…/)).toBeTruthy();
    await act(async () => { await vi.advanceTimersByTimeAsync(4000); });
    expect(screen.getByRole("alert").textContent).toBe("The AI is not answering: the notes stay here, and are saved with the other notes.");
    expect(box.value).toBe("Leaving: no growth.");
    expect(post).toHaveBeenCalledTimes(1);
    expect(sorted).not.toHaveBeenCalled();
  });

  it.each([
    ["could not sort", { status: "failed", other: null, error: "The AI is off." }],
    ["got nothing back of", { status: "done", other: "", error: null }],
  ])("sorts long notes a part at a time, under what the server takes, and keeps a part it %s", async (_how, second) => {
    const sentence = (n: number) => `Point ${String(n)} of the notes is about the role, the team and why the move makes sense now.`;
    const notes = Array.from({ length: 200 }, (_, i) => sentence(i)).join(" "); // about 18,000 characters: two parts
    let asked = 0;
    const post = vi.spyOn(api, "POST").mockImplementation((() => { asked += 1; return Promise.resolve(ok({ id: `dso_${String(asked)}`, status: "sorting", sections: [], other: null, error: null })); }) as never);
    vi.spyOn(api, "GET").mockImplementation(((_p: string, init: { params: { path: { sortId: string } } }) => Promise.resolve(ok(init.params.path.sortId === "dso_1"
      ? { id: "dso_1", status: "done", sections: [{ key: "rfl", text: "No growth." }], other: "", error: null }
      : { id: "dso_2", sections: [], ...second }))) as never);
    const sorted = vi.fn();
    renderWithClient(<Call onSorted={sorted} />);
    fireEvent.change(screen.getByRole("textbox", { name: "Call notes" }), { target: { value: notes } });
    fireEvent.click(screen.getByRole("button", { name: "Sort into the boxes" }));
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(2); }, { timeout: 6000 });
    const sent = post.mock.calls.map((c) => ((c[1] as { body: { text: string } }).body.text));
    for (const t of sent) expect(t.length, "each part under the server's 20,000 characters").toBeLessThanOrEqual(12000);
    expect(sent.join(" ")).toBe(notes);
    expect((await screen.findByRole("alert", {}, { timeout: 6000 })).textContent).toContain("1 of 2 parts were sorted");
    expect(sorted).toHaveBeenCalledTimes(1);
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Call notes" }).value, "the part not sorted stays, to sort again").toBe(sent[1]);
  }, 15000);
});
