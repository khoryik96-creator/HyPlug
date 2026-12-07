import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { clearToken, getToken, setToken } from "../auth";
import { failure, ok } from "../test-utils";
import { LAST_ACTIVE_KEY, SessionKeeper, stillWorking, tokenExpiry } from "./SessionKeeper";

const tokenEnding = (ms: number) => {
  const payload = btoa(JSON.stringify({ sub: "usr_1", exp: Math.floor(ms / 1000) })).replace(/=+$/, "");
  return `header.${payload}.signature`;
};

beforeEach(() => { vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] }); });
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  clearToken();
  localStorage.removeItem(LAST_ACTIVE_KEY);
});

describe("staying signed in", () => {
  it("reads when a sign-in ends", () => {
    expect(tokenExpiry(tokenEnding(Date.UTC(2026, 10, 26, 12)))).toBe(Date.UTC(2026, 10, 26, 12));
    expect(tokenExpiry("not a token")).toBeNull();
  });

  it("renews quietly while the person is working", async () => {
    setToken(tokenEnding(Date.now() + 20 * 60_000));
    const renewed = tokenEnding(Date.now() + 12 * 3_600_000);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ token: renewed, expiresAt: "" }));
    render(<SessionKeeper onSignOut={vi.fn()} onExpired={vi.fn()} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(post).toHaveBeenCalledWith("/v1/auth/renew");
    expect(getToken()).toBe(renewed);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("counts down the last five minutes when they have been away, and keeps them signed in on request", async () => {
    setToken(tokenEnding(Date.now() + 40 * 60_000));
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ token: tokenEnding(Date.now() + 12 * 3_600_000), expiresAt: "" }));
    const onSignOut = vi.fn();
    render(<SessionKeeper onSignOut={onSignOut} onExpired={vi.fn()} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(36 * 60_000); }); // away: no keys, no clicks
    expect(post).not.toHaveBeenCalled();
    expect(screen.getByRole("alertdialog").textContent).toContain("You will be signed out in 4:00");
    fireEvent.click(screen.getByRole("button", { name: "Stay signed in" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(post).toHaveBeenCalledWith("/v1/auth/renew");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(onSignOut).not.toHaveBeenCalled();
  });

  it("signs out a tab nobody has used for an hour, counting down its last five minutes", async () => {
    setToken(tokenEnding(Date.now() + 12 * 3_600_000));
    const post = vi.spyOn(api, "POST");
    const onExpired = vi.fn();
    render(<SessionKeeper onSignOut={vi.fn()} onExpired={onExpired} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(56 * 60_000); });
    expect(screen.getByRole("alertdialog").textContent).toContain("You will be signed out in 4:00");
    fireEvent.click(screen.getByRole("button", { name: "Stay signed in" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(post).not.toHaveBeenCalled(); // the sign-in had hours left: nothing to renew
    await act(async () => { await vi.advanceTimersByTimeAsync(61 * 60_000); });
    expect(onExpired).toHaveBeenCalled();
  });

  it("keeps a tab someone is using past the hour", async () => {
    setToken(tokenEnding(Date.now() + 12 * 3_600_000));
    const onExpired = vi.fn();
    render(<SessionKeeper onSignOut={vi.fn()} onExpired={onExpired} />);
    for (let i = 0; i < 9; i++) {
      await act(async () => { await vi.advanceTimersByTimeAsync(10 * 60_000); });
      fireEvent.keyDown(window, { key: "a" });
    }
    expect(onExpired).not.toHaveBeenCalled();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("keeps a tab past the hour while someone works in an editor's frame (keys there never reach the window)", async () => {
    setToken(tokenEnding(Date.now() + 12 * 3_600_000));
    const onExpired = vi.fn();
    render(<SessionKeeper onSignOut={vi.fn()} onExpired={onExpired} />);
    for (let i = 0; i < 9; i++) {
      await act(async () => { await vi.advanceTimersByTimeAsync(10 * 60_000); });
      stillWorking();
    }
    expect(onExpired).not.toHaveBeenCalled();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("keeps a background tab past the hour while another tab is being used", async () => {
    setToken(tokenEnding(Date.now() + 12 * 3_600_000));
    const onExpired = vi.fn();
    render(<SessionKeeper onSignOut={vi.fn()} onExpired={onExpired} />);
    for (let i = 0; i < 9; i++) {
      await act(async () => { await vi.advanceTimersByTimeAsync(10 * 60_000); });
      localStorage.setItem(LAST_ACTIVE_KEY, String(Date.now())); // keys in another tab
    }
    expect(onExpired).not.toHaveBeenCalled();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("tells the other tabs it is being used", async () => {
    setToken(tokenEnding(Date.now() + 12 * 3_600_000));
    render(<SessionKeeper onSignOut={vi.fn()} onExpired={vi.fn()} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(30 * 60_000); });
    fireEvent.keyDown(window, { key: "a" });
    expect(Number(localStorage.getItem(LAST_ACTIVE_KEY))).toBe(Date.now());
  });

  it("ends this tab's sign-in when the time is up, without signing out the session", async () => {
    setToken(tokenEnding(Date.now() + 3_000));
    const onSignOut = vi.fn();
    const onExpired = vi.fn();
    render(<SessionKeeper onSignOut={onSignOut} onExpired={onExpired} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(4_000); });
    expect(onExpired).toHaveBeenCalled();
    expect(onSignOut, "another tab may still be working in it").not.toHaveBeenCalled();
  });

  it("takes a renewal another tab made, and counts down no more", async () => {
    setToken(tokenEnding(Date.now() + 4 * 60_000));
    render(<SessionKeeper onSignOut={vi.fn()} onExpired={vi.fn()} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    setToken(tokenEnding(Date.now() + 12 * 3_600_000)); // another tab of the session renewed it
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("tells the other tabs of a renewal", async () => {
    setToken(tokenEnding(Date.now() + 20 * 60_000));
    const renewed = tokenEnding(Date.now() + 12 * 3_600_000);
    vi.spyOn(api, "POST").mockResolvedValue(ok({ token: renewed, expiresAt: "" }));
    const heard: unknown[] = [];
    const other = new BroadcastChannel("hiringplug.session");
    other.onmessage = (e: MessageEvent) => { heard.push(e.data); };
    try {
      render(<SessionKeeper onSignOut={vi.fn()} onExpired={vi.fn()} />);
      await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
      await vi.waitFor(() => { expect(heard).toContainEqual({ kind: "renewed", token: renewed }); });
    } finally {
      other.close();
    }
  });

  it("stops offering to stay signed in a day after signing in", async () => {
    setToken(tokenEnding(Date.now() + 4 * 60_000));
    const post = vi.spyOn(api, "POST").mockResolvedValue(failure("SESSION_NOT_RENEWABLE", "Sign in again.", { reason: "sign_in_again" }, 409));
    render(<SessionKeeper onSignOut={vi.fn()} onExpired={vi.fn()} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    fireEvent.click(screen.getByRole("button", { name: "Stay signed in" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(screen.getByRole("alertdialog").textContent).toContain("signed in for a day");
    expect(screen.queryByRole("button", { name: "Stay signed in" })).toBeNull();
    expect(post).toHaveBeenCalledOnce();
  });
});
