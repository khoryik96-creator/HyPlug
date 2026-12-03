import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { checkForNewVersion, isLoadFailure, reloadApp } from "../newVersion";
import { NewVersionNotice, VERSION_CHECK_MS } from "./NewVersionNotice";

vi.mock("../newVersion", async (original) => ({ ...await original<typeof import("../newVersion")>(), reloadApp: vi.fn() }));

/** The server answers /version.json with this version (or this response). */
function serverHas(version: string | (() => Promise<Response>)) {
  const fetch = vi.fn(typeof version === "string" ? () => Promise.resolve(Response.json({ version })) : version);
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

function tabIs(state: "visible" | "hidden") {
  Object.defineProperty(document, "visibilityState", { value: state, configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
}

afterEach(async () => {
  cleanup();
  serverHas(__APP_VERSION__);
  await checkForNewVersion(); // the next test starts with the server on this tab's version
  Reflect.deleteProperty(document, "visibilityState");
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("a new version notice", () => {
  it("says when the server has another version, and reloads only when asked", async () => {
    const fetch = serverHas("9.9.9");
    render(<NewVersionNotice />);
    const notice = await screen.findByRole("status");
    expect(notice.textContent).toContain("HyPlug 9.9.9 is ready: reload to use it.");
    expect(notice.textContent).toContain("Save what you are working on first.");
    expect(fetch).toHaveBeenCalledWith("/version.json", { cache: "no-store" });
    expect(reloadApp).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    expect(reloadApp).toHaveBeenCalledTimes(1);
  });

  it("says nothing while the server has this tab's version, or does not answer", async () => {
    for (const answer of [
      () => Promise.resolve(Response.json({ version: __APP_VERSION__ })),
      () => Promise.resolve(new Response("Bad Gateway", { status: 502 })), // restarting
      () => Promise.resolve(new Response("<!doctype html>", { status: 200 })), // not the file
      () => Promise.resolve(Response.json({ version: "<b>soon</b>" })),
      () => Promise.reject(new TypeError("Failed to fetch")), // offline
    ]) {
      const fetch = serverHas(answer);
      const { unmount } = render(<NewVersionNotice />);
      await waitFor(() => { expect(fetch).toHaveBeenCalled(); });
      await act(() => checkForNewVersion());
      expect(screen.queryByRole("status")).toBeNull();
      unmount();
    }
  });

  it("asks again every few minutes while the tab is in view, and when one comes back to it", async () => {
    vi.useFakeTimers();
    const fetch = serverHas(__APP_VERSION__);
    render(<NewVersionNotice />);
    expect(fetch).toHaveBeenCalledTimes(1); // on opening
    await act(() => vi.advanceTimersByTimeAsync(VERSION_CHECK_MS));
    expect(fetch).toHaveBeenCalledTimes(2);
    act(() => { tabIs("hidden"); });
    await act(() => vi.advanceTimersByTimeAsync(3 * VERSION_CHECK_MS));
    expect(fetch, "not while the tab is out of view").toHaveBeenCalledTimes(2);
    act(() => { tabIs("visible"); });
    expect(fetch, "on coming back").toHaveBeenCalledTimes(3);
    act(() => { window.dispatchEvent(new Event("focus")); });
    expect(fetch, "not again straight away").toHaveBeenCalledTimes(3);
    serverHas("9.9.9");
    await act(() => vi.advanceTimersByTimeAsync(VERSION_CHECK_MS));
    expect(screen.getByRole("status").textContent).toContain("HyPlug 9.9.9 is ready");
  });

  it("goes for this version with Later, and comes back for a newer one", async () => {
    serverHas("9.9.9");
    render(<NewVersionNotice />);
    fireEvent.click(await screen.findByRole("button", { name: "Later" }));
    expect(screen.queryByRole("status")).toBeNull();
    await act(() => checkForNewVersion());
    expect(screen.queryByRole("status"), "the same version: still hidden").toBeNull();
    serverHas("9.9.10");
    await act(() => checkForNewVersion());
    expect(screen.getByRole("status").textContent).toContain("HyPlug 9.9.10 is ready");
    expect(reloadApp).not.toHaveBeenCalled();
  });
});

describe("a page that could not be loaded", () => {
  it("is told apart from a page that broke, as each browser words it", () => {
    for (const message of [
      "Failed to fetch dynamically imported module: https://hyplug.example/assets/CandidateList-1a2b3c.js", // Chrome, Edge
      "error loading dynamically imported module: https://hyplug.example/assets/CandidateList-1a2b3c.js", // Firefox
      "Importing a module script failed.", // Safari
      "Unable to preload CSS for /assets/CandidateList-1a2b3c.css", // Vite
    ]) expect(isLoadFailure(new TypeError(message)), message).toBe(true);
    expect(isLoadFailure(new Error("Cannot read properties of null (reading 'name')"))).toBe(false);
    expect(isLoadFailure("Failed to fetch dynamically imported module")).toBe(false);
  });
});
