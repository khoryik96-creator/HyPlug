import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { lazy, Suspense } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { checkForNewVersion, reloadApp } from "../newVersion";
import { PageErrorBoundary } from "./PageErrorBoundary";

vi.mock("../newVersion", async (original) => ({ ...await original<typeof import("../newVersion")>(), reloadApp: vi.fn() }));

afterEach(async () => {
  cleanup();
  vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(Response.json({ version: __APP_VERSION__ }))));
  await checkForNewVersion(); // the next test starts with the server on this tab's version
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

function Broken(): never {
  throw new Error("Cannot read properties of null (reading 'redacted')");
}

/** A page whose code is no longer on the server (an update replaced it) or did not arrive. */
const Gone = lazy(() => Promise.reject(new TypeError("Failed to fetch dynamically imported module: https://hyplug.example/assets/CandidateList-1a2b3c.js")));

function showGone() {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  render(<PageErrorBoundary><Suspense fallback={<p>Loading…</p>}><Gone /></Suspense></PageErrorBoundary>);
}

describe("page error boundary", () => {
  it("shows what went wrong instead of a blank page", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    render(<PageErrorBoundary><Broken /></PageErrorBoundary>);
    expect(screen.getByRole("alert").textContent).toContain("This page could not be shown");
    expect(screen.getByText(/reading 'redacted'/)).toBeTruthy();
  });

  it("shows the page when nothing goes wrong", () => {
    render(<PageErrorBoundary><p>Fine</p></PageErrorBoundary>);
    expect(screen.getByText("Fine")).toBeTruthy();
  });

  it("says to reload into the new version when an update took away the page's code", async () => {
    const fetch = vi.fn(() => Promise.resolve(Response.json({ version: "9.9.9" })));
    vi.stubGlobal("fetch", fetch);
    showGone();
    expect((await screen.findByRole("heading", { name: "HyPlug 9.9.9 is ready: reload to open this page" }))).toBeTruthy();
    expect(fetch).toHaveBeenCalledWith("/version.json", { cache: "no-store" });
    const alert = screen.getByRole("alert");
    expect(alert.textContent).not.toContain("could not be shown");
    expect(alert.textContent).not.toContain("dynamically imported");
    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    expect(reloadApp).toHaveBeenCalledTimes(1);
  });

  it("says the page could not be loaded when the server has this same version", async () => {
    const fetch = vi.fn(() => Promise.resolve(Response.json({ version: __APP_VERSION__ })));
    vi.stubGlobal("fetch", fetch);
    showGone();
    expect(await screen.findByRole("heading", { name: "This page could not be loaded" })).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("The connection may have dropped, or HyPlug was just updated.");
    expect(fetch).toHaveBeenCalled();
  });
});
