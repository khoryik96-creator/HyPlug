// How a CV is formatted, kept for the person: what was chosen last is what the
// next form says, also in another tab and while the settings are slow, and a
// form nobody touched never puts something older over it.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { failure, ok, sentBody } from "../test-utils";
import { SETTINGS_WAIT_MS } from "./cvFormatChoices";
import { answer, BROWSER, type Choices, get, KEPT, post, put, SCREENS, server, startServer, stopServer } from "./cvFormatFixtures";

beforeEach(startServer);
afterEach(stopServer);

describe.each(SCREENS)("the format of %s", (_, button, form) => {
  /** Browser tabs of the same person: each remembers for itself what it read, the server is one. */
  const tab = () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    let at: ReturnType<typeof render> | undefined;
    const openForm = () => {
      at?.unmount();
      at = render(<QueryClientProvider client={client}>{form()}</QueryClientProvider>);
      return within(at.container);
    };
    return { client, openForm };
  };
  type Screen = ReturnType<ReturnType<typeof tab>["openForm"]>;
  const line = async (on: Screen) => (await on.findByText(/As last time/)).textContent;
  const pressOn = async (on: Screen) => {
    await waitFor(() => { expect(on.getByRole<HTMLButtonElement>("button", { name: button }).disabled).toBe(false); });
    fireEvent.click(on.getByRole("button", { name: button }));
  };
  const choose = (on: Screen, c: Choices) => {
    fireEvent.change(on.getByLabelText("Paragraphs"), { target: { value: c.alignment } });
    fireEvent.change(on.getByLabelText("Summary length"), { target: { value: c.summaryLength } });
    fireEvent.change(on.getByLabelText("Summary focus"), { target: { value: c.summaryFocus } });
  };
  const OTHERS: Choices = { alignment: "left", summary: true, summaryLength: "short", summaryFocus: "leadership" };
  /** Time for whatever a format sends after it to have been sent. */
  const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 60)); });

  it("says what another tab kept a moment ago", async () => {
    server.cvFormat = KEPT;
    get(); post(); put();
    const [first, second] = [tab(), tab()];
    expect(await line(second.openForm()), "read now, so no older than a second when the form opens again").toContain("justified paragraphs, detailed summary");
    const on = first.openForm();
    await line(on);
    fireEvent.click(on.getByRole("button", { name: "Change" }));
    choose(on, OTHERS);
    await pressOn(on);
    await waitFor(() => { expect(server.cvFormat).toEqual(OTHERS); });
    expect(await line(second.openForm())).toContain("paragraphs aligned left, short summary, leadership focus");
  });

  it("untouched in a tab opened earlier, is made as that tab says and leaves what was chosen since kept", async () => {
    server.cvFormat = KEPT;
    get();
    const [sent, saved] = [post(), put()];
    const [here, there, changed] = [tab().openForm(), tab().openForm(), tab().openForm()];
    for (const on of [here, there, changed]) await line(on);
    fireEvent.click(here.getByRole("button", { name: "Change" }));
    choose(here, OTHERS);
    await pressOn(here);
    await waitFor(() => { expect(server.cvFormat).toEqual(OTHERS); });
    await pressOn(there);
    fireEvent.click(changed.getByRole("button", { name: "Change" })); // looked at, nothing chosen
    await pressOn(changed);
    await waitFor(() => { expect(sent).toHaveBeenCalledTimes(3); });
    for (const n of [1, 2]) expect(sentBody(sent, n), "exactly what that screen says").toMatchObject({ alignment: "justify", summary: "detailed", summaryFocus: "technology" });
    await settle();
    expect(saved).toHaveBeenCalledTimes(1);
    expect(server.cvFormat).toEqual(OTHERS);
  });

  it("untouched boxes in a tab opened before any were kept leave those kept since", async () => {
    get();
    const [sent, saved] = [post(), put()];
    const [here, there] = [tab().openForm(), tab().openForm()];
    for (const on of [here, there]) await on.findByLabelText("Paragraphs");
    choose(here, KEPT);
    await pressOn(here);
    await waitFor(() => { expect(server.cvFormat).toEqual(KEPT); });
    await pressOn(there);
    await waitFor(() => { expect(sent).toHaveBeenCalledTimes(2); });
    expect(sentBody(sent, 1), "exactly what that screen says").toMatchObject({ alignment: "left", summary: "normal", summaryFocus: "general" });
    await settle();
    expect(saved).toHaveBeenCalledTimes(1);
    expect(server.cvFormat).toEqual(KEPT);
  });

  it.each([["saving is quick", 0], ["saving is as slow", 6000]])("remembers what was just chosen while the settings are slow to read and %s", async (_case, saving) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const after = <T,>(ms: number, done: () => T) => new Promise<T>((resolve) => { setTimeout(() => { resolve(done()); }, ms); });
    localStorage.setItem(BROWSER, JSON.stringify({ write: true, length: "short", focus: "leadership" }));
    server.read = () => { const now = answer(); return after(6000, () => now); };
    server.save = (body) => after(saving, () => { server.cvFormat = body.cvFormat; return answer(); });
    get();
    const [sent, saved] = [post(), put()];
    const { openForm } = tab();
    let on = openForm();
    await act(() => vi.advanceTimersByTimeAsync(SETTINGS_WAIT_MS));
    choose(on, KEPT);
    await pressOn(on);
    await waitFor(() => { expect(saved).toHaveBeenCalledTimes(1); });
    await act(() => vi.advanceTimersByTimeAsync(100));

    on = openForm(); // the next candidate, straight after
    await act(() => vi.advanceTimersByTimeAsync(SETTINGS_WAIT_MS));
    expect(on.getByText(/As last time/).textContent).toContain("justified paragraphs, detailed summary, technology focus");
    await pressOn(on);
    await waitFor(() => { expect(sent).toHaveBeenCalledTimes(2); });
    expect(sentBody(sent, 1)).toMatchObject({ alignment: "justify", summary: "detailed", summaryFocus: "technology" });
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(saved).toHaveBeenCalledTimes(1);
    expect(server.cvFormat).toEqual(KEPT);
    on = openForm(); // and once all of it has come
    await act(() => vi.advanceTimersByTimeAsync(SETTINGS_WAIT_MS));
    expect(on.getByText(/As last time/).textContent).toContain("justified paragraphs, detailed summary, technology focus");
  });

  it("remembers here what could not be kept and keeps it with the next CV, unless others were kept since", async () => {
    server.cvFormat = OTHERS;
    get();
    const [sent, saved] = [post(), put()];
    const works = server.save;
    const { openForm } = tab();
    const chooseButFail = async () => {
      const on = openForm();
      await line(on);
      fireEvent.click(on.getByRole("button", { name: "Change" }));
      choose(on, KEPT);
      server.save = () => Promise.resolve(failure("INTERNAL", "Something went wrong", undefined, 500));
      const before = saved.mock.calls.length;
      await pressOn(on);
      await waitFor(() => { expect(saved).toHaveBeenCalledTimes(before + 1); });
      await settle();
      server.save = works;
    };
    await chooseButFail();
    server.cvFormat = { ...OTHERS, summaryLength: "normal" }; // another tab's, since
    expect(await line(openForm())).toContain("paragraphs aligned left, normal summary");

    await chooseButFail();
    const on = openForm();
    expect(await line(on)).toContain("justified paragraphs, detailed summary, technology focus");
    await pressOn(on);
    await waitFor(() => { expect(server.cvFormat).toEqual(KEPT); });
    expect(sentBody(sent, 2)).toMatchObject({ alignment: "justify", summary: "detailed", summaryFocus: "technology" });
    expect(saved).toHaveBeenCalledTimes(3);
  });

  it("never reaches the next person signed in on this tab", async () => {
    get();
    const [sent, saved] = [post(), put()];
    const { client, openForm } = tab();
    const on = openForm();
    await on.findByLabelText("Paragraphs");
    let arrive: (v: never) => void = () => undefined;
    server.read = () => new Promise<never>((resolve) => { arrive = resolve; });
    await pressOn(on); // untouched: whether any are kept is read first
    await waitFor(() => { expect(sent).toHaveBeenCalled(); });
    await settle();
    client.clear(); // signed out, as App does; someone else signs in
    await act(async () => { arrive(ok({})); await Promise.resolve(); });
    await settle();
    expect(saved).not.toHaveBeenCalled();
  });
});
