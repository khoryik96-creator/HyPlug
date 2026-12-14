// Record call again after End (more of the same call, or after it dropped):
// the button is back, the second recording's words go after what is already
// in the call notes, and the kept call holds both, in order.
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import { ok, renderWithClient, sentBody } from "../../test-utils";
import { browser, fakeCallBrowser, Screen, server } from "./callFakes";
import { STOP_WAITING_AFTER_MS } from "./RecordCall";
import { PART_MS } from "./useCallRecording";

fakeCallBrowser();

const box = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: /Call notes/ });
const kept = () => screen.getByTestId("kept").textContent;

/** Record call, then End once it records; the kept call once its words are in. */
async function recordAndEnd(keptNow: string) {
  fireEvent.click(await screen.findByRole("button", { name: "Record call" }));
  fireEvent.click(await screen.findByRole("button", { name: "End" }));
  await waitFor(() => { expect(kept()).toBe(keptNow); }, { timeout: 8000 });
}

describe("recording a call again after End", () => {
  it("offers Record call again; the second recording goes after the first's words and what was typed, kept and sorted together", async () => {
    browser();
    const { sortAsked } = server(["So what made you look?", "Can start in March."], false);
    renderWithClient(<Screen />);
    await recordAndEnd("So what made you look?");
    expect(screen.getByRole("button", { name: "Record call" }), "back after End").toBeTruthy();
    fireEvent.change(box(), { target: { value: "So what made you look?\nTyped: keen." } });
    await recordAndEnd("So what made you look?\n\nCan start in March.");
    expect(box().value, "nothing recorded or typed is overwritten").toBe("So what made you look?\nTyped: keen. Can start in March.");
    expect(screen.getByText(/call is in the call notes/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Record call" }), "and again").toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Sort into the boxes" }));
    await waitFor(() => { expect(sortAsked).toHaveBeenCalled(); }, { timeout: 8000 });
    expect((sentBody(sortAsked) as { text: string }).text).toBe("So what made you look?\nTyped: keen. Can start in March.");
    await waitFor(() => { expect(box().value).toBe(""); });
    expect(kept(), "the whole call kept, both recordings").toBe("So what made you look?\n\nCan start in March.");
  }, 20000);

  it("after the first recording was sorted, the second one waits for Sort on its own", async () => {
    browser();
    const { sortAsked } = server(["So what made you look?", "Can start in March."], false);
    renderWithClient(<Screen />);
    await recordAndEnd("So what made you look?");
    fireEvent.click(screen.getByRole("button", { name: "Sort into the boxes" }));
    expect(await screen.findByText(/call sorted into the boxes/, {}, { timeout: 8000 })).toBeTruthy();
    await recordAndEnd("So what made you look?\n\nCan start in March.");
    expect(box().value).toBe("Can start in March.");
    expect(screen.queryByText(/call sorted into the boxes/), "said no more: a new recording waits").toBeNull();
    expect(screen.getByText(/call is in the call notes/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Sort into the boxes" }));
    await waitFor(() => { expect(sortAsked).toHaveBeenCalledTimes(2); }, { timeout: 8000 });
    expect((sentBody(sortAsked, 1) as { text: string }).text).toBe("Can start in March.");
  }, 20000);

  it("a part given up with Stop waiting never counts in the next recording", async () => {
    browser();
    server(["So what made you look?", null, "Can start in March."], false); // the second part is never read...
    let failSecond = false; // ...until it fails, during the next recording
    const get = vi.mocked(api.GET).getMockImplementation() as unknown as (p: string, o: unknown) => Promise<unknown>;
    vi.spyOn(api, "GET").mockImplementation(((path: string, opts: { params: { path: Record<string, string> } }) => {
      if (failSecond && opts.params.path.dictationId === "dic_2") {
        return Promise.resolve(ok({ id: "dic_2", status: "failed", language: "en", text: null, error: "Could not be read.", seconds: null, createdAt: "" }));
      }
      return get(path, opts);
    }) as never);
    renderWithClient(<Screen />);
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    await screen.findByRole("button", { name: "End" });
    await act(async () => { await vi.advanceTimersByTimeAsync(PART_MS); });
    fireEvent.click(screen.getByRole("button", { name: "End" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(STOP_WAITING_AFTER_MS); });
    fireEvent.click(await screen.findByRole("button", { name: "Stop waiting" }));
    await waitFor(() => { expect(kept()).toBe("So what made you look?"); }, { timeout: 8000 });
    fireEvent.click(screen.getByRole("button", { name: "Record call" }));
    await screen.findByRole("button", { name: "End" });
    failSecond = true;
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(screen.queryByText(/could not be written/), "the last recording's part, given up").toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "End" }));
    await waitFor(() => { expect(kept()).toBe("So what made you look?\n\nCan start in March."); }, { timeout: 8000 });
  }, 30000);
});
