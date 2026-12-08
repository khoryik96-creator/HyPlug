import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "./api/client";
import { App } from "./App";
import { clearToken, setToken } from "./auth";
import { failure, ok, testCandidate, testFieldSettings, testMe } from "./test-utils";

const me = testMe(["candidates:read"]);
const owner = `${me.tenant.id}:${me.user.id}`;
const tabsKey = `hp.openTabs:${owner}`;
// What was typed on a call page and not saved (1.145.0).
const draftKey = `hiringplug.callDraft:${owner}:candidate.reference:cand_aaaaaaaaaaaaaaaaaaaaaaaaaa`;
const saved = JSON.stringify([{ href: "#/candidates/cand_aaaaaaaaaaaaaaaaaaaaaaaaaa", kind: "candidate", label: "Alice Tan" }]);

afterEach(() => {
  cleanup();
  clearToken();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.location.hash = "";
  localStorage.removeItem(tabsKey);
  sessionStorage.removeItem(draftKey);
});

function serve(meAnswer: unknown) {
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(
    path === "/v1/me" ? meAnswer
      : path === "/v1/settings/fields" ? ok(testFieldSettings())
        : path === "/v1/candidates/{candidateId}" ? ok(testCandidate({ id: "cand_aaaaaaaaaaaaaaaaaaaaaaaaaa", firstName: "Alice", lastName: "Tan", fullName: "Alice Tan" }))
          : ok({ items: [] }),
  )) as never);
  vi.spyOn(api, "POST").mockResolvedValue(ok(undefined));
}

describe("open-record tabs and signing out", () => {
  it("keeps them when the sign-in lapses", async () => {
    localStorage.setItem(tabsKey, saved);
    serve(failure("UNAUTHENTICATED", "Sign in again.", undefined, 401));
    setToken("expired");
    window.location.hash = "#/dashboard";
    render(<App />);
    expect(await screen.findByRole("form", { name: "Sign in" })).toBeTruthy();
    expect(localStorage.getItem(tabsKey)).toBe(saved);
  });

  it("forgets them on Sign out", async () => {
    localStorage.setItem(tabsKey, saved);
    serve(ok(me));
    setToken("valid");
    window.location.hash = "#/dashboard";
    render(<App />);
    expect(await screen.findByRole("link", { name: /Alice Tan/ })).toBeTruthy(); // their tab
    fireEvent.click(screen.getByLabelText(/^Your account:/));
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByRole("form", { name: "Sign in" })).toBeTruthy();
    expect(localStorage.getItem(tabsKey)).toBeNull();
  });

  it("forgets where they were in their mail on Sign out, and signs out the session's other tabs", async () => {
    const placeKey = `hiringplug.outlook.place:${me.user.id}`;
    localStorage.setItem(placeKey, JSON.stringify({ folder: "inbox", thread: "", selected: "", draft: "" }));
    sessionStorage.setItem(draftKey, JSON.stringify({ v: 1, other: "Would rehire" }));
    serve(ok(me));
    const token = tokenOf(Date.now() + 3_600_000);
    setToken(token);
    const heard: unknown[] = [];
    const other = new BroadcastChannel("hiringplug.session");
    other.onmessage = (e: MessageEvent) => { heard.push(e.data); };
    try {
      window.location.hash = "#/dashboard";
      render(<App />);
      fireEvent.click(await screen.findByLabelText(/^Your account:/));
      fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
      expect(await screen.findByRole("form", { name: "Sign in" })).toBeTruthy();
      expect(localStorage.getItem(placeKey)).toBeNull();
      expect(sessionStorage.getItem(draftKey), "the call pages' drafts go with the sign-in").toBeNull();
      await waitFor(() => { expect(heard).toContainEqual({ kind: "signed-out", session: "sess_1" }); });
    } finally {
      other.close();
      localStorage.removeItem(placeKey);
    }
  });

  it("ends only this tab when its sign-in runs out: nothing is signed out on the server, and the tabs stay", async () => {
    localStorage.setItem(tabsKey, saved);
    sessionStorage.setItem(draftKey, JSON.stringify({ v: 1, other: "Would rehire" }));
    serve(ok(me));
    setToken(tokenOf(Date.now() + 1_500));
    window.location.hash = "#/dashboard";
    render(<App />);
    expect(await screen.findByRole("link", { name: /Alice Tan/ })).toBeTruthy();
    expect(await screen.findByRole("form", { name: "Sign in" }, { timeout: 4000 })).toBeTruthy();
    expect(vi.mocked(api.POST).mock.calls.map((c) => c[0])).not.toContain("/v1/auth/sign-out");
    expect(localStorage.getItem(tabsKey), "another tab may still be working with them").toBe(saved);
    expect(sessionStorage.getItem(draftKey), "signing back in brings back what was typed on a call").not.toBeNull();
  });
});

/** A sign-in token of me's, ending at exp (ms). */
const tokenOf = (exp: number) =>
  `h.${btoa(JSON.stringify({ tid: me.tenant.id, sub: me.user.id, jti: "sess_1", exp: Math.floor(exp / 1000) })).replace(/=+$/, "")}.s`;

describe("a new browser tab", () => {
  class Recorder {
    static posted: unknown[] = [];
    onmessage: ((e: MessageEvent) => void) | null = null;
    postMessage(m: unknown) { Recorder.posted.push(m); }
    close() { /* nothing to close */ }
  }

  it("asks the other tabs for their sign-in, but never on a public page", async () => {
    vi.stubGlobal("BroadcastChannel", Recorder);
    serve(ok(me));
    Recorder.posted = [];
    window.location.hash = `#/invite/${"a".repeat(64)}`; // an invitation link: public
    const view = render(<App />);
    await new Promise((r) => setTimeout(r, 20));
    expect(Recorder.posted).toEqual([]);
    view.unmount();
    window.location.hash = "#/candidates";
    render(<App />);
    expect(screen.getByRole("status").textContent).toBe("Opening…");
    await waitFor(() => { expect(Recorder.posted).toEqual([{ kind: "ask" }]); });
    expect(await screen.findByRole("form", { name: "Sign in" }, { timeout: 2000 })).toBeTruthy(); // nobody answered
  });
});
