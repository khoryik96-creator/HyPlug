import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import { ok, renderWithClient } from "../../test-utils";
import { addTo, CallTranscript, type SortedCall } from "./CallTranscript";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function Call({ onSorted }: { onSorted: (s: SortedCall) => void }) {
  const [v, setV] = useState("");
  return <CallTranscript value={v} onValue={setV} sections={[{ key: "rfl", label: "RFL" }]} dictate={false} onSorted={onSorted} />;
}

describe("call notes, in any order", () => {
  it("adds sorted text under what a box has, on a new line", () => {
    expect(addTo("", "No growth.")).toBe("No growth.");
    expect(addTo(" Wants more pay. ", "No growth.")).toBe("Wants more pay.\nNo growth.");
  });

  it("keeps what was said while it was being sorted, for the next sort", async () => {
    let answer: unknown = { id: "dso_1", status: "sorting", sections: [], other: null, error: null };
    vi.spyOn(api, "POST").mockResolvedValue(ok(answer));
    vi.spyOn(api, "GET").mockImplementation((() => Promise.resolve(ok(answer))) as never);
    const sorted = vi.fn();
    renderWithClient(<Call onSorted={sorted} />);
    const box = screen.getByRole("textbox", { name: /Call notes, in any order/ });
    fireEvent.change(box, { target: { value: "Leaving: no growth." } });
    fireEvent.click(screen.getByRole("button", { name: "Sort into the boxes" }));
    expect(await screen.findByText("Sorting into the boxes…")).toBeTruthy();
    fireEvent.change(box, { target: { value: "Leaving: no growth. Notice is one month." } }); // said meanwhile
    answer = { id: "dso_1", status: "done", sections: [{ key: "rfl", text: "Leaving: no growth." }], other: "", error: null };
    await waitFor(() => { expect(sorted).toHaveBeenCalled(); }, { timeout: 4000 });
    await waitFor(() => { expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: /Call notes/ }).value).toBe("Notice is one month."); });
  });
});
