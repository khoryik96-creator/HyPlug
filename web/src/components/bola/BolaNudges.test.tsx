import { focusManager } from "@tanstack/react-query";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type Permission } from "../../api/client";
import { renderWithClient } from "../../test-utils";
import { FACT, ROWS, serveToday } from "../today/todayFixtures";
import type { TodayItem } from "../today/todayModel";
import { Bola } from "./Bola";

vi.mock("../dictation/Dictate", () => ({ DictateButton: () => null }));

const MAY: Permission[] = ["assistant:use", "today:read"];
const match = { ...ROWS[6], key: "possible_match:job_9", kind: "possible_match", category: "candidates", label: "Possible match", due: undefined,
  title: [{ text: "2 possible candidates", strong: true }, { text: " for Talent Acquisition Lead", strong: false }], why: "Found by meaning this week",
  action: { kind: "open", label: "See them", href: "#/jobs/job_9?tab=suggestions" }, choices: ["done", "later"], refs: { jobId: "job_9" } } as TodayItem;
const rows = [...ROWS, match];

beforeEach(() => { localStorage.removeItem("hyplug.bola.nudges.seen"); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });

describe("Bola nudges about what needs you", () => {
  it("puts a dot on the ball and a bubble under it; Show opens the chat at the rows, and then they are seen", async () => {
    serveToday(MAY, rows);
    renderWithClient(<Bola permissions={MAY} />);
    const bubble = await screen.findByRole("status");
    expect(bubble.textContent).toContain("2 follow-ups due · possible candidates for 1 job");
    expect(document.querySelector(".bola-nudge-dot")).not.toBeNull();
    fireEvent.click(within(bubble).getByRole("button", { name: "Show" }));
    const chat = await screen.findByRole("dialog", { name: "Bola" });
    const now = within(chat).getByRole("region", { name: "Needs you now" });
    expect(within(now).getByRole("link", { name: /^Call Ahmad back/ }).getAttribute("href")).toBe("#/candidates/cand_ahmad");
    expect(within(now).getByRole("link", { name: /^2 possible candidates/ }).getAttribute("href")).toBe("#/jobs/job_9?tab=suggestions");
    expect(within(now).getByRole("link", { name: /^Follow up\s*Sinar Kapital/ })).toBeTruthy();
    expect(within(now).queryByText(/Nurul Huda/)).toBeNull(); // an offer ending is on Today, not a nudge
    await waitFor(() => { expect(JSON.parse(localStorage.getItem("hyplug.bola.nudges.seen") ?? "[]")).toHaveLength(3); });
    fireEvent.doubleClick(screen.getByRole("button", { name: "Bola" }));
    await waitFor(() => { expect(document.querySelector(".bola-nudge-dot")).toBeNull(); });
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("keeps the bubble beside the ball when the ball steps aside from the page (1.240.0)", async () => {
    localStorage.setItem("hyplug.bola.spot", JSON.stringify({ fx: 400 / window.innerWidth, fy: 300 / window.innerHeight }));
    const LABEL = { left: 300, top: 280, right: 560, bottom: 340 }; // a label that comes in under the resting ball
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const style = (this as HTMLElement).style;
      const r = this.classList.contains("bola-ball") ? { left: parseFloat(style.left), top: parseFloat(style.top), right: parseFloat(style.left) + 24, bottom: parseFloat(style.top) + 24 }
        : this.classList.contains("label-x") ? LABEL : { left: 0, top: 0, right: 0, bottom: 0 };
      return { ...r, x: r.left, y: r.top, width: r.right - r.left, height: r.bottom - r.top, toJSON: () => r };
    });
    serveToday(MAY, rows);
    renderWithClient(<Bola permissions={MAY} />);
    const bubble = await screen.findByRole("status");
    const ball = screen.getByRole("button", { name: "Bola" });
    expect(ball.style.top).toBe("300px");
    const before = { top: bubble.style.top, left: bubble.style.left };
    const label = document.createElement("label");
    label.className = "label-x";
    label.textContent = "Owner:";
    document.body.append(label);
    await waitFor(() => { expect(ball.style.top).not.toBe("300px"); }); // stepped aside
    const r = ball.getBoundingClientRect();
    await waitFor(() => { expect(screen.getByRole("status").style.top).toBe(`${String(r.bottom + 10)}px`); });
    expect(screen.getByRole("status").style.top).not.toBe(before.top);
    label.remove();
  });

  it("marks a follow-up done from the chat as Today does, and it leaves", async () => {
    const { post } = serveToday(MAY, rows);
    renderWithClient(<Bola permissions={MAY} />);
    fireEvent.doubleClick(screen.getByRole("button", { name: "Bola" }));
    const now = await screen.findByRole("region", { name: "Needs you now" });
    fireEvent.click(within(now).getByRole("button", { name: "Done: Call Ahmad back · Ahmad Faizal" }));
    await waitFor(() => { expect(post).toHaveBeenCalledWith("/v1/today/marks", { body: { key: "task:task_1", mark: "done", fact: FACT } }); });
    await waitFor(() => { expect(within(now).queryByRole("link", { name: /^Call Ahmad back/ })).toBeNull(); });
  });

  it("has a Done on every row, first on its own line, and Undo after it", async () => {
    const { post, del } = serveToday(MAY, rows);
    renderWithClient(<Bola permissions={MAY} />);
    fireEvent.doubleClick(screen.getByRole("button", { name: "Bola" }));
    const now = await screen.findByRole("region", { name: "Needs you now" });
    const listed = within(now).getAllByRole("listitem");
    expect(listed).toHaveLength(3);
    for (const li of listed) expect(li.querySelector(".bola-nudge-act")?.firstElementChild?.getAttribute("aria-label")).toMatch(/^Done: /);
    fireEvent.click(within(now).getByRole("button", { name: /^Done: Follow up\s*Sinar Kapital/ }));
    await waitFor(() => { expect(post).toHaveBeenCalledWith("/v1/today/marks", { body: { key: "lead_follow_up:lead_1", mark: "done", fact: FACT, version: 4 } }); });
    expect(within(now).getByRole("status").textContent.trim()).toBe("The follow-up to Sinar Kapital counts as sent.");
    await waitFor(() => { expect(within(now).getByRole<HTMLButtonElement>("button", { name: /^Done: 2 possible candidates/ }).disabled).toBe(false); });
    fireEvent.click(within(now).getByRole("button", { name: /^Done: 2 possible candidates/ }));
    await waitFor(() => { expect(within(now).getByRole<HTMLButtonElement>("button", { name: "Undo" }).disabled).toBe(false); });
    fireEvent.click(within(now).getByRole("button", { name: "Undo" }));
    await waitFor(() => { expect(del).toHaveBeenCalledWith("/v1/today/marks", { params: { query: { key: "possible_match:job_9" } } }); });
    expect(await within(now).findByRole("link", { name: /^2 possible candidates/ })).toBeTruthy();
  });

  it("a double click on Done marks one row, not the next that came up under the pointer", async () => {
    const { get, post } = serveToday(MAY, rows);
    renderWithClient(<Bola permissions={MAY} />);
    fireEvent.doubleClick(screen.getByRole("button", { name: "Bola" }));
    const now = await screen.findByRole("region", { name: "Needs you now" });
    const first = () => within(now).getAllByRole<HTMLButtonElement>("button", { name: /^Done:/ })[0] as HTMLButtonElement;
    const marks = () => (post.mock.calls as unknown[][]).filter((c) => c[0] === "/v1/today/marks").length;
    const reads = () => (get.mock.calls as unknown[][]).filter((c) => c[0] === "/v1/today").length;
    const before = reads();
    fireEvent.click(first());
    await waitFor(() => { expect(reads()).toBe(before + 1); }); // the server has answered and the rows are read again
    await new Promise((r) => setTimeout(r, 250));
    fireEvent.click(first()); // the second click, where the first was
    await new Promise((r) => setTimeout(r, 50));
    expect(marks()).toBe(1);
    expect(within(now).getAllByRole("listitem")).toHaveLength(2);
    await waitFor(() => { expect(first().disabled).toBe(false); });
    fireEvent.click(first()); // a press of its own
    await waitFor(() => { expect(marks()).toBe(2); });
  });

  it("lets the bubble go by itself after 15 seconds, keeping the dot; ✕ counts them seen", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    serveToday(MAY, rows);
    renderWithClient(<Bola permissions={MAY} />);
    await screen.findByRole("status");
    act(() => { vi.advanceTimersByTime(15_001); });
    expect(screen.queryByRole("status")).toBeNull();
    expect(document.querySelector(".bola-nudge-dot")).not.toBeNull();
    vi.useRealTimers();
    cleanup();
    renderWithClient(<Bola permissions={MAY} />);
    fireEvent.click(within(await screen.findByRole("status")).getByRole("button", { name: "Dismiss" }));
    await waitFor(() => { expect(document.querySelector(".bola-nudge-dot")).toBeNull(); });
  });

  it("does not bring the bubble back once it went by itself when a row leaves or the order changes; a new row does", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    serveToday(MAY, rows);
    const { client } = renderWithClient(<Bola permissions={MAY} />);
    await screen.findByRole("status");
    act(() => { vi.advanceTimersByTime(15_001); });
    expect(screen.queryByRole("status")).toBeNull();
    vi.useRealTimers();
    vi.restoreAllMocks();
    const { get } = serveToday(MAY, [...rows].filter((r) => r.key !== "task:task_1").reverse()); // done on the dashboard; the rest come back in another order
    await act(async () => { await client.invalidateQueries({ queryKey: ["today"] }); await new Promise((r) => setTimeout(r, 50)); });
    expect(get).toHaveBeenCalledWith("/v1/today", { params: { query: { kind: ["task", "lead_follow_up", "possible_match", "call_again", "lead_pitch"] } } });
    expect(client.getQueryData<{ items: TodayItem[] }>(["today", "kinds", "task", "lead_follow_up", "possible_match", "call_again", "lead_pitch"])?.items.some((i) => i.key === "task:task_1")).toBe(false);
    expect(screen.queryByRole("status")).toBeNull();
    expect(document.querySelector(".bola-nudge-dot")).not.toBeNull();
    vi.restoreAllMocks();
    serveToday(MAY, [...rows, { ...match, key: "possible_match:job_10" }]);
    await act(async () => { await client.invalidateQueries({ queryKey: ["today"] }); });
    expect((await screen.findByRole("status")).textContent).toContain("possible candidates for 2 jobs");
  });

  it("does not read the Today list again each time the window is come back to (Bola is on every page)", async () => {
    const { get } = serveToday(MAY, rows);
    renderWithClient(<Bola permissions={MAY} />);
    await screen.findByRole("status");
    const reads = () => get.mock.calls.filter((c) => (c as unknown[])[0] === "/v1/today").length;
    expect(reads()).toBe(1);
    try {
      act(() => { focusManager.setFocused(false); focusManager.setFocused(true); });
      await new Promise((r) => setTimeout(r, 30));
      expect(reads()).toBe(1);
    } finally { focusManager.setFocused(undefined); }
  });

  it("stays quiet for a role without the Today list, and with nothing due", async () => {
    serveToday(["assistant:use"], rows);
    renderWithClient(<Bola permissions={["assistant:use"]} />);
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole("status")).toBeNull();
    cleanup(); vi.restoreAllMocks();
    serveToday(MAY, [ROWS[0] as TodayItem]);
    renderWithClient(<Bola permissions={MAY} />);
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole("status")).toBeNull();
    expect(document.querySelector(".bola-nudge-dot")).toBeNull();
  });
});
