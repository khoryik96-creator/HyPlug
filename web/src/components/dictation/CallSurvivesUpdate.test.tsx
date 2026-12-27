// A recorded call goes on through an update of HyPlug: each part's recording
// is kept in the browser until its words are in, sent again through a
// restart (for a few minutes) and once more at End, and counted as lost only
// when the server says it can never be read, or after all that. Sorting it
// goes on through one too, and is asked of the AI once.
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import { ok, renderWithClient } from "../../test-utils";
import { away, browser, fakeCallBrowser, Screen, server } from "./callFakes";
import { PART_MS } from "./useCallRecording";
import { PASSING_MS, uploadPiece } from "./useDictation";

fakeCallBrowser();

const box = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: /Call notes/ });
const kept = () => screen.getByTestId("kept").textContent;
const reading = (id: string, extra: Record<string, unknown> = {}) =>
  ok({ id, status: "reading", language: "en", text: null, error: null, silent: false, retryable: false, seconds: null, createdAt: "", ...extra });
const badGateway = () => Promise.resolve(new Response("<html>502 Bad Gateway</html>", { status: 502 }));
const uploads = () => vi.mocked(globalThis.fetch).mock.calls.filter(([url]) => url === "/v1/dictations").length;
/** What each upload asked the server about keeping its recording to read again. */
const keeps = () => vi.mocked(globalThis.fetch).mock.calls.filter(([url]) => url === "/v1/dictations")
  .map(([, init]) => (init?.body as FormData).get("keep"));

/**
 * Uploads answered by which part they carry ("part N": dic_N, so a part sent
 * again keeps its words), or by down(N): a response or error instead.
 */
function uploadsByPart(down: (part: number) => Promise<Response> | null) {
  vi.mocked(globalThis.fetch).mockImplementation((async (_url: string, init?: RequestInit) => {
    const file = (init?.body as FormData).get("file") as Blob;
    const part = Number((await file.text()).replace("part ", ""));
    const instead = down(part);
    if (instead) return instead;
    return new Response(JSON.stringify({ id: `dic_${String(part)}`, status: "reading", language: "en", text: null, error: null,
      silent: false, retryable: false, seconds: null, createdAt: "" }), { status: 202 });
  }) as typeof fetch);
}

async function record(onSorted?: () => void) {
  renderWithClient(<Screen onSorted={onSorted} />);
  fireEvent.click(screen.getByRole("button", { name: "Record call" }));
  await screen.findByRole("button", { name: "End" });
}
const go = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

describe("a recorded call through an update", () => {
  it("sends a part again while the server restarts (half a minute of bad gateways), and writes it in", async () => {
    browser();
    server(["So what made you look?"], false);
    const downUntil = Date.now() + PART_MS + 30_000; // the API restarting, the front answering 502
    uploadsByPart(() => (Date.now() < downUntil ? badGateway() : null));
    await record();
    await act(async () => { await vi.advanceTimersByTimeAsync(PART_MS + 5000); });
    expect(uploads()).toBeGreaterThan(1); // tried, and tried again
    expect(new Set(keeps()), "a call's part is kept by the server to read again").toEqual(new Set(["true"]));
    await act(async () => { await vi.advanceTimersByTimeAsync(45_000); });
    await waitFor(() => { expect(box().value).toContain("So what made you look?"); });
    expect(screen.queryByText(/could not be written/)).toBeNull();
  }, 20000);

  it("tries a part every 2 seconds at first: its words are in as soon as the server is back", async () => {
    browser();
    server(["So what made you look?"], false);
    let down = true;
    uploadsByPart(() => (down ? badGateway() : null));
    await record();
    await go(PART_MS + 500); // sent, and refused
    const first = uploads();
    await go(8000);
    expect(uploads() - first, "every 2 seconds").toBe(4);
    down = false;
    await go(3000); // a try 2 seconds after the last, then its words asked for
    expect(box().value).toBe("So what made you look?");
  }, 20000);

  it("keeps a part the server could not take for minutes, and sends it again at End", async () => {
    browser();
    server(["Part one.", "Part two."], false);
    let down = true; // longer than the retries: the first part waits in the browser
    uploadsByPart((part) => (down && part === 1 ? Promise.reject(new TypeError("Failed to fetch")) : null));
    await record();
    await act(async () => { await vi.advanceTimersByTimeAsync(PART_MS + PASSING_MS + 30_000); });
    expect(screen.queryByText(/could not be written/), "not lost: kept to send again").toBeNull();
    down = false;
    fireEvent.click(screen.getByRole("button", { name: "End" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    await waitFor(() => { expect(kept()).toContain("Part one."); }, { timeout: 8000 }); // in when it comes, after the newer words
    expect(kept()).toContain("Part two.");
    expect(screen.queryByText(/could not be written/)).toBeNull();
  }, 20000);

  it("asks the server to read again a part it kept (not read in time while it restarted)", async () => {
    browser();
    server(["Part one."], false);
    const get = vi.mocked(api.GET).getMockImplementation() as unknown as (p: string, o: unknown) => Promise<unknown>;
    let retried = false;
    vi.spyOn(api, "GET").mockImplementation(((path: string, opts: { params: { path: Record<string, string> } }) => {
      if (path === "/v1/dictations/{dictationId}" && !retried) {
        return Promise.resolve(reading(opts.params.path.dictationId ?? "", { status: "failed", retryable: true,
          error: "Not read in time: the speech reader was busy. Speak it again, or type it." }));
      }
      return get(path, opts);
    }) as never);
    const post = vi.mocked(api.POST);
    const sort = post.getMockImplementation() as unknown as (p: string, o: unknown) => Promise<unknown>;
    post.mockImplementation(((path: string, opts: { params?: { path: Record<string, string> } }) => {
      if (path === "/v1/dictations/{dictationId}/retry") { retried = true; return Promise.resolve(reading(opts.params?.path.dictationId ?? "")); }
      return sort(path, opts);
    }) as never);
    await record();
    await act(async () => { await vi.advanceTimersByTimeAsync(PART_MS + 2000); });
    expect(retried, "kept until End").toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "End" }));
    await waitFor(() => { expect(kept()).toBe("Part one."); }, { timeout: 8000 });
    expect(post).toHaveBeenCalledWith("/v1/dictations/{dictationId}/retry", expect.objectContaining({ params: { path: { dictationId: "dic_1" } } }));
    expect(uploads(), "read again from the server's copy (each part sent once)").toBe(2);
    expect(screen.queryByText(/could not be written/)).toBeNull();
  }, 20000);

  it("counts a part lost at once when the server says it can never be read, and does not send it again", async () => {
    browser();
    server(["Part one."], false);
    vi.spyOn(api, "GET").mockImplementation(((_path: string, opts: { params: { path: Record<string, string> } }) =>
      Promise.resolve(reading(opts.params.path.dictationId ?? "", { status: "failed",
        error: "The speech model could not make out words in this recording" }))) as never);
    await record();
    await act(async () => { await vi.advanceTimersByTimeAsync(PART_MS + 2000); });
    expect(await screen.findByText(/1 part could not be written/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "End" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(uploads(), "the last part only: the lost one is not sent again").toBe(2);
  }, 20000);

  it("counts a part lost only when it still cannot be sent after End's try", async () => {
    browser();
    server(["Part one.", "Part two."], false);
    uploadsByPart((part) => (part === 1 ? badGateway() : null)); // the first part never taken
    await record();
    await act(async () => { await vi.advanceTimersByTimeAsync(PART_MS + PASSING_MS + 30_000); });
    fireEvent.click(screen.getByRole("button", { name: "End" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(PASSING_MS - 30_000); });
    expect(screen.getByText(/Reading the call…/), "sent again first: not given up yet").toBeTruthy();
    expect(kept()).toBe("");
    const tries = uploads();
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    await waitFor(() => { expect(kept()).toBe("Part two."); }, { timeout: 8000 });
    expect(uploads()).toBeGreaterThan(tries);
  }, 20000);

  it("fills the boxes when the app is away for 20 seconds in the middle of a sort, asked of the AI once", async () => {
    browser();
    let sorting = true;
    const { sortAsked } = server(["No growth since the merger."], false, () => (sorting ? "sorting" : "done"));
    let down = false;
    away(() => down);
    const onSorted = vi.fn();
    await record(onSorted);
    fireEvent.click(screen.getByRole("button", { name: "End" }));
    await waitFor(() => { expect(box().value).toBe("No growth since the merger."); }, { timeout: 8000 });
    fireEvent.click(await screen.findByRole("button", { name: "Sort into the boxes" }));
    await go(3000);
    down = true;
    await go(10_000);
    sorting = false; // the AI's answer comes in meanwhile
    await go(10_000);
    expect(screen.getByText(/Sorting into the boxes…/), "the screen goes on as before").toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(onSorted).not.toHaveBeenCalled();
    down = false;
    await go(1500); // asked every second
    expect(onSorted).toHaveBeenCalledTimes(1);
    expect(onSorted).toHaveBeenCalledWith({ sections: [{ key: "rfl", text: "No growth since the merger." }], other: "", rough: false });
    expect(sortAsked).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/call sorted into the boxes/)).toBeTruthy();
  }, 20000);

  it("sorts the call when the app is away for 40 seconds as Sort is pressed", async () => {
    browser();
    const { sortAsked } = server(["No growth since the merger."], false);
    let down = false;
    away(() => down);
    const onSorted = vi.fn();
    await record(onSorted);
    fireEvent.click(screen.getByRole("button", { name: "End" }));
    await waitFor(() => { expect(box().value).toBe("No growth since the merger."); }, { timeout: 8000 });
    down = true;
    fireEvent.click(await screen.findByRole("button", { name: "Sort into the boxes" }));
    await go(40_000);
    expect(screen.getByText(/Sorting into the boxes…/), "the screen goes on as before").toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    const tries = sortAsked.mock.calls.length;
    down = false;
    await go(10_000); // tried every 15 seconds by now
    expect(onSorted).toHaveBeenCalledTimes(1);
    expect(sortAsked, "sent once more, then not again").toHaveBeenCalledTimes(tries + 1);
    expect(screen.queryByRole("alert")).toBeNull();
  }, 20000);

  it("asks the server to keep only a call's parts: a dictation or a question to Bola is never read again", async () => {
    browser();
    server(["Hello."], false);
    uploadsByPart(() => null);
    await uploadPiece(new Blob(["part 1"]), "en", () => false);
    expect(keeps()).toEqual([null]);
  });
});
