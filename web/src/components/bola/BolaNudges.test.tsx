import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type Permission } from "../../api/client";
import { renderWithClient } from "../../test-utils";
import { ROWS, serveToday } from "../today/todayFixtures";
import type { TodayItem } from "../today/todayModel";
import { Bola } from "./Bola";

vi.mock("../dictation/Dictate", () => ({ DictateButton: () => null }));

const MAY: Permission[] = ["assistant:use", "today:read"];
const match = { ...ROWS[6], key: "possible_match:job_9", kind: "possible_match", category: "candidates", label: "Possible match", due: undefined,
  title: [{ text: "2 possible candidates", strong: true }, { text: " for Talent Acquisition Lead", strong: false }], why: "Found by meaning this week",
  action: { kind: "open", label: "See them", href: "#/jobs/job_9?tab=suggestions" }, choices: ["later"], refs: { jobId: "job_9" } } as TodayItem;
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

  it("marks a follow-up done from the chat as Today does, and it leaves", async () => {
    const { post } = serveToday(MAY, rows);
    renderWithClient(<Bola permissions={MAY} />);
    fireEvent.doubleClick(screen.getByRole("button", { name: "Bola" }));
    const now = await screen.findByRole("region", { name: "Needs you now" });
    fireEvent.click(within(now).getByRole("button", { name: "Done: Call Ahmad back · Ahmad Faizal" }));
    await waitFor(() => { expect(post).toHaveBeenCalledWith("/v1/today/marks", { body: { key: "task:task_1", mark: "done" } }); });
    await waitFor(() => { expect(within(now).queryByRole("link", { name: /^Call Ahmad back/ })).toBeNull(); });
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
