// How a CV is formatted, kept for the person: the same on one candidate's CV
// and on several at once.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { failure, ok, renderWithClient, sentBody } from "../test-utils";
import { BatchFormat } from "./BatchFormat";
import { preferencesKey } from "./candidateColumns";
import { choicesInWords, SETTINGS_WAIT_MS } from "./cvFormatChoices";
import { FormatCv } from "./FormatCv";

type Choices = Schemas["CvFormatChoices"];
const BROWSER = "hiringplug.studio.summary";
const KEPT: Choices = { alignment: "justify", summary: true, summaryLength: "detailed", summaryFocus: "technology" };

/** The person's own settings on the server, as every screen reads and saves them. */
let server: { cvFormat?: Choices };
let readSettings: () => Promise<never>;
let saveSettings: (body: { cvFormat: Choices }) => Promise<never>;

const get = () => vi.spyOn(api, "GET").mockImplementation(((path: string) => path === "/v1/me/preferences" ? readSettings()
  : Promise.resolve(ok({ items: [{ id: "doc_1", source: "original", contentType: "application/pdf", fileName: "Dana Lim.pdf", createdAt: "2026-12-01T00:00:00Z" }] }))) as never);
const post = () => vi.spyOn(api, "POST").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/studio-cvs/batch" ? { items: [] } : { id: "scv_1", status: "queued" }))) as never);
const put = () => vi.spyOn(api, "PUT").mockImplementation(((_: string, init: { body: { cvFormat: Choices } }) => saveSettings(init.body)) as never);

beforeEach(() => {
  localStorage.removeItem(BROWSER);
  server = {};
  readSettings = () => Promise.resolve(ok({ candidateColumns: null, dashboardBlocks: null, ...server }));
  saveSettings = (body) => { server = { ...server, ...body }; return Promise.resolve(ok({ candidateColumns: null, dashboardBlocks: null, ...server })); };
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); localStorage.removeItem(BROWSER); });

describe.each([
  ["one candidate's CV", "Format CV", () => <FormatCv candidateId="cand_1" permissions={["cvformats:create"]} onDone={vi.fn()} />],
  ["several at once", "Format 2 CVs", () => <BatchFormat people={[{ candidateId: "cand_1", name: "Dana Lim" }, { candidateId: "cand_2", name: "Arif Rahman" }]} onClose={vi.fn()} />],
])("the format of %s", (_, button, form) => {
  const open = () => { cleanup(); return renderWithClient(form()); };
  /** Opened on a page that read the settings a while ago. */
  const openWith = (read: Schemas["Preferences"]) => {
    cleanup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(preferencesKey, read, { updatedAt: Date.now() - 3_600_000 });
    render(<QueryClientProvider client={client}>{form()}</QueryClientProvider>);
    return { client };
  };
  const press = async () => {
    await waitFor(() => { expect(screen.getByRole<HTMLButtonElement>("button", { name: button }).disabled).toBe(false); });
    fireEvent.click(screen.getByRole("button", { name: button }));
  };

  it("is asked the first time, kept once a CV is formatted, and said in one line the next time", async () => {
    get();
    const [sent, saved] = [post(), put()];
    open();
    expect((await screen.findByLabelText<HTMLSelectElement>("Paragraphs")).value).toBe("left");
    expect(screen.queryByText(/As last time/)).toBeNull();
    fireEvent.change(screen.getByLabelText("Paragraphs"), { target: { value: "justify" } });
    fireEvent.change(screen.getByLabelText("Summary length"), { target: { value: "detailed" } });
    fireEvent.change(screen.getByLabelText("Summary focus"), { target: { value: "technology" } });
    fireEvent.change(screen.getByLabelText("Direction and tone"), { target: { value: "Confident" } });
    expect(saved, "kept with a CV formatted, not while choosing").not.toHaveBeenCalled();
    await press();
    await waitFor(() => { expect(saved).toHaveBeenCalledTimes(1); });
    expect(saved.mock.calls[0]?.[0]).toBe("/v1/me/preferences");
    expect(sentBody(saved), "only these: no other setting, and not the direction").toEqual({ cvFormat: KEPT });
    expect(sentBody(sent)).toMatchObject({ alignment: "justify", summary: "detailed", summaryFocus: "technology", summaryDirection: "Confident" });

    open(); // on another computer: nothing but the server knows
    expect((await screen.findByText(/As last time/)).textContent).toBe("As last time: justified paragraphs, detailed summary, technology focus. Change");
    for (const box of ["Paragraphs", "AI summary", "Summary length", "Summary focus"]) expect(screen.queryByLabelText(box), box).toBeNull();
    expect(screen.getByLabelText<HTMLInputElement>("Direction and tone").value, "about this candidate: asked each time").toBe("");
    expect(screen.getByLabelText(/Blind CV/), "the rest stays as it was").toBeTruthy();
    fireEvent.change(screen.getByLabelText("Direction and tone"), { target: { value: "Warm" } });
    await press();
    await waitFor(() => { expect(sent).toHaveBeenCalledTimes(2); });
    expect(sentBody(sent, 1)).toMatchObject({ alignment: "justify", summary: "detailed", summaryFocus: "technology", summaryDirection: "Warm" });
  });

  it("is changed with the same boxes, starting from last time's, and kept from the next one on", async () => {
    server = { cvFormat: KEPT };
    get();
    const [sent, saved] = [post(), put()];
    open();
    fireEvent.change(await screen.findByLabelText("Direction and tone"), { target: { value: "Warm" } });
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    expect(screen.queryByText(/As last time/)).toBeNull();
    expect(screen.getByLabelText<HTMLSelectElement>("Paragraphs").value).toBe("justify");
    expect(Array.from(screen.getByLabelText<HTMLSelectElement>("Paragraphs").options).map((o) => o.value), "what the renderer knows").toEqual(["left", "justify"]);
    expect(screen.getByLabelText<HTMLSelectElement>("Summary length").value).toBe("detailed");
    expect(screen.getByLabelText<HTMLSelectElement>("Summary focus").value).toBe("technology");
    expect(screen.getByLabelText<HTMLInputElement>("Direction and tone").value, "what was typed stays").toBe("Warm");
    expect(document.activeElement, "the keyboard goes on from the button that went").toBe(screen.getByLabelText("AI summary"));
    fireEvent.click(screen.getByLabelText("AI summary"));
    await press();
    await waitFor(() => { expect(saved).toHaveBeenCalled(); });
    expect(sentBody(sent), "no summary: no direction either").toMatchObject({ alignment: "justify", summary: "none" });
    expect(sentBody(sent)).not.toHaveProperty("summaryDirection");
    expect(sentBody(saved)).toEqual({ cvFormat: { ...KEPT, summary: false } });

    open();
    expect((await screen.findByText(/As last time/)).textContent).toBe("As last time: justified paragraphs, no AI summary. Change");
    expect(screen.queryByLabelText("Direction and tone"), "nothing to direct").toBeNull();
  });

  it("starts from what this browser remembered, until it is kept for the person", async () => {
    localStorage.setItem(BROWSER, JSON.stringify({ write: true, length: "short", focus: "commercial", direction: "Punchy" }));
    get(); post();
    const saved = put();
    open();
    expect((await screen.findByLabelText<HTMLSelectElement>("Summary length")).value).toBe("short");
    expect(screen.getByLabelText<HTMLSelectElement>("Summary focus").value).toBe("commercial");
    expect(screen.getByLabelText<HTMLInputElement>("Direction and tone").value, "a direction saved by an older version is not reused").toBe("");
    await press();
    await waitFor(() => { expect(localStorage.getItem(BROWSER), "no longer needed").toBeNull(); });
    expect(sentBody(saved)).toEqual({ cvFormat: { alignment: "left", summary: true, summaryLength: "short", summaryFocus: "commercial" } });
  });

  it("goes by the person's own, not by what the browser remembers of someone", async () => {
    localStorage.setItem(BROWSER, JSON.stringify({ write: false, length: "short", focus: "commercial" }));
    server = { cvFormat: KEPT };
    get();
    open();
    expect((await screen.findByText(/As last time/)).textContent).toContain("detailed summary, technology focus");
  });

  it("says what another computer kept since this page was opened", async () => {
    server = { cvFormat: KEPT };
    const reads = get();
    const { client } = openWith({ cvFormat: { ...KEPT, alignment: "left", summaryLength: "short" } });
    expect((await screen.findByText(/As last time/)).textContent).toContain("justified paragraphs, detailed summary");
    expect((reads.mock.calls as unknown[][]).filter((c) => c[0] === "/v1/me/preferences")).toHaveLength(1);
    expect(client.getQueryData(preferencesKey)).toMatchObject({ cvFormat: KEPT });

    // The server not answering: what was read before is used, but never put over what may have been kept since.
    readSettings = () => Promise.resolve(failure("INTERNAL", "Something went wrong", undefined, 500));
    const [sent, saved] = [post(), put()];
    openWith({ cvFormat: { ...KEPT, summaryLength: "short" } });
    expect((await screen.findByText(/As last time/)).textContent).toContain("justified paragraphs, short summary");
    await press();
    await waitFor(() => { expect(sent).toHaveBeenCalled(); });
    expect(sentBody(sent)).toMatchObject({ alignment: "justify", summary: "short" });
    await act(async () => { await Promise.resolve(); });
    expect(saved).not.toHaveBeenCalled();
  });

  it("is asked when the settings cannot be read, and an untouched default never replaces theirs", async () => {
    readSettings = () => Promise.resolve(failure("INTERNAL", "Something went wrong", undefined, 500));
    get();
    const [sent, saved] = [post(), put()];
    open();
    expect((await screen.findByLabelText<HTMLSelectElement>("Paragraphs")).value).toBe("left");
    expect(screen.queryByText(/went wrong/), "nothing to say about it").toBeNull();
    await press();
    await waitFor(() => { expect(sent).toHaveBeenCalledTimes(1); });
    expect(sentBody(sent)).toMatchObject({ alignment: "left", summary: "normal", summaryFocus: "general" });
    await act(async () => { await Promise.resolve(); });
    expect(saved).not.toHaveBeenCalled();

    open(); // chosen here: theirs, so kept
    fireEvent.change(await screen.findByLabelText("Paragraphs"), { target: { value: "justify" } });
    await press();
    await waitFor(() => { expect(saved).toHaveBeenCalledTimes(1); });
    expect(sentBody(saved)).toEqual({ cvFormat: { alignment: "justify", summary: true, summaryLength: "normal", summaryFocus: "general" } });
  });

  it("waits a moment for slow settings, then asks; coming late they change nothing on the screen", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let arrive: (v: never) => void = () => undefined;
    readSettings = () => new Promise<never>((resolve) => { arrive = resolve; });
    get();
    const [sent, saved] = [post(), put()];
    open();
    expect(await screen.findByText("Getting your choices…")).toBeTruthy();
    expect(screen.queryByLabelText("Paragraphs"), "nothing to click that is about to go").toBeNull();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: button }).disabled).toBe(true);
    await act(() => vi.advanceTimersByTimeAsync(SETTINGS_WAIT_MS));
    expect(screen.getByLabelText<HTMLSelectElement>("Paragraphs").value).toBe("left");

    await act(async () => { arrive(ok({ cvFormat: KEPT })); await vi.advanceTimersByTimeAsync(50); });
    expect(screen.queryByText(/As last time/)).toBeNull();
    expect(screen.getByLabelText<HTMLSelectElement>("Paragraphs").value).toBe("left");
    await press();
    await waitFor(() => { expect(sent).toHaveBeenCalled(); });
    expect(sentBody(sent), "exactly what the screen says").toMatchObject({ alignment: "left", summary: "normal" });
    await act(() => vi.advanceTimersByTimeAsync(50));
    expect(saved, "what they had kept stays").not.toHaveBeenCalled();
  });

  it("keeps an untouched default when slow settings turn out to hold none, not while that is unknown", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let arrive: (v: never) => void = () => undefined;
    readSettings = () => new Promise<never>((resolve) => { arrive = resolve; });
    get();
    const [sent, saved] = [post(), put()];
    openWith({}); // none kept an hour ago; another computer may have since
    await act(() => vi.advanceTimersByTimeAsync(SETTINGS_WAIT_MS));
    expect(screen.getByLabelText<HTMLSelectElement>("Paragraphs").value).toBe("left");
    await press();
    await waitFor(() => { expect(sent).toHaveBeenCalledTimes(1); });
    await act(() => vi.advanceTimersByTimeAsync(50));
    expect(saved).not.toHaveBeenCalled();

    openWith({});
    await act(() => vi.advanceTimersByTimeAsync(SETTINGS_WAIT_MS));
    await act(async () => { arrive(ok({})); await vi.advanceTimersByTimeAsync(50); });
    await press();
    await waitFor(() => { expect(saved).toHaveBeenCalledTimes(1); });
    expect(sentBody(saved)).toEqual({ cvFormat: { alignment: "left", summary: true, summaryLength: "normal", summaryFocus: "general" } });
  });

  it("is formatted all the same when keeping it fails, without a word", async () => {
    get();
    const [sent, saved] = [post(), put()];
    saveSettings = () => Promise.resolve(failure("INTERNAL", "Something went wrong", undefined, 500));
    localStorage.setItem(BROWSER, JSON.stringify({ write: true, length: "short", focus: "commercial" }));
    open();
    await screen.findByLabelText("Paragraphs");
    await press();
    await waitFor(() => { expect(saved).toHaveBeenCalled(); });
    expect(sent).toHaveBeenCalledTimes(1);
    await act(async () => { await Promise.resolve(); });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText(/went wrong/)).toBeNull();
    expect(localStorage.getItem(BROWSER), "still the start for the next one").not.toBeNull();
  });
});

describe("the choices in words", () => {
  it("say the paragraphs, the summary and its focus", () => {
    expect(choicesInWords({ alignment: "left", summary: true, summaryLength: "normal", summaryFocus: "general" })).toBe("paragraphs aligned left, normal summary, general focus");
    expect(choicesInWords({ alignment: "left", summary: false, summaryLength: "short", summaryFocus: "leadership" })).toBe("paragraphs aligned left, no AI summary");
  });
});
