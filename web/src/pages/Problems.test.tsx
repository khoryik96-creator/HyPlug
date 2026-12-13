import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Permission, type Schemas } from "../api/client";
import { menu, resolve } from "../routes";
import { ok, renderWithClient } from "../test-utils";
import { helperReport, Problems } from "./Problems";
import { System } from "./System";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const problem = (over: Partial<Schemas["Problem"]>): Schemas["Problem"] => ({
  id: "prob_01jbz6w0m0k8q9x2r3s4t5v6w7", kind: "page_crash", message: "Cannot read properties of null (reading 'name')",
  route: "#/candidates/:id", version: "1.185.0", times: 12, people: 3,
  firstSeen: "2026-12-13T01:10:00Z", lastSeen: "2026-12-13T02:40:00Z", isNew: true, ...over,
});

const list = (over: Partial<Schemas["ProblemList"]> = {}): Schemas["ProblemList"] => ({
  version: "1.185.0", newProblems: 2, newPeople: 4,
  items: [
    problem({ where: "at CandidateBanner (/assets/CandidateDetail-1a2b.js)" }),
    problem({ id: "prob_01jbz6w0m0k8q9x2r3s4t5v6w8", kind: "server_error", message: "reading [email removed]: connection refused",
      route: "GET /v1/candidates/{candidateId}", times: 2, people: 1, where: "Request req_8f3k2m9q4r7t1v6w0x5y2z8a3b" }),
    problem({ id: "prob_01jbz6w0m0k8q9x2r3s4t5v6w9", kind: "companion", message: "LinkedIn companion 1.20.1: readProfile could not read the page",
      route: "#/contacts/:id", version: "1.184.0", times: 1, people: 1, isNew: false }),
  ],
  ...over,
});

describe("Settings › System › Problems", () => {
  it("lists what is new since this version first, then what was seen before", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(list()));
    renderWithClient(<Problems />);
    const fresh = await screen.findByRole("region", { name: "New since 1.185.0" });
    expect(within(fresh).getByRole("heading", { name: "New since 1.185.0" })).toBeTruthy();
    expect(fresh.textContent).toContain("2 problems, 4 people");
    const rows = within(within(fresh).getByRole("region", { name: "New since 1.185.0 table" })).getAllByRole("row");
    expect(rows).toHaveLength(3); // the header and two problems
    expect(rows[1]?.textContent).toContain("Page could not be shown");
    expect(rows[1]?.textContent).toContain("#/candidates/:id");
    expect(rows[1]?.textContent).toContain("12");
    expect(rows[2]?.textContent).toContain("Server error");
    expect(rows[2]?.textContent).toContain("GET /v1/candidates/{candidateId}");
    // Where in the code for what the app hit; the request to find in the logs for a server error.
    expect(rows[1]?.querySelector("summary")?.textContent).toBe("Where in the code");
    expect(rows[2]?.querySelector("summary")?.textContent).toBe("Request to find in the logs");
    const before = screen.getByRole("region", { name: "Seen before" });
    expect(before.textContent).toContain("LinkedIn companion 1.20.1: readProfile could not read the page");
    expect(before.textContent).toContain("1.184.0");
  });

  it("says when nothing is new", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(list({ newProblems: 0, newPeople: 0, items: [] })));
    renderWithClient(<Problems />);
    expect((await screen.findByRole("region", { name: "New since 1.185.0" })).textContent).toContain("Nothing new since 1.185.0.");
    expect(screen.getByRole("region", { name: "Seen before" }).textContent).toContain("No other problems in the last 30 days.");
  });

  it("copies a plain-text report for the helper", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    vi.spyOn(api, "GET").mockResolvedValue(ok(list()));
    renderWithClient(<Problems />);
    fireEvent.click(await screen.findByRole("button", { name: "Copy for the helper" }));
    expect((await screen.findByRole("status")).textContent).toBe("Copied: paste it in your message to the helper.");
    const text = (writeText.mock.calls[0] as unknown as [string])[0];
    expect(text).toContain("New since 1.185.0: 2 problems, 4 people");
    expect(text).toContain("1. Page could not be shown on #/candidates/:id (version 1.185.0)");
    expect(text).toContain("12 times, 3 people; first seen");
    expect(text).toContain("at CandidateBanner (/assets/CandidateDetail-1a2b.js)");
    expect(text).toContain("Seen before (1):");
    expect(text.indexOf("Server error")).toBeLessThan(text.indexOf("Seen before"));
    Reflect.deleteProperty(navigator, "clipboard");
  });

  it("writes the report in plain words, a problem at a time", () => {
    const text = helperReport(list({ items: [problem({ times: 1, people: 1 })], newProblems: 1, newPeople: 1 }), new Date("2026-12-13T03:00:00Z"));
    expect(text.split("\n").slice(0, 3)).toEqual([
      expect.stringMatching(/^HyPlug problems \(version 1\.185\.0\), copied /) as string,
      "New since 1.185.0: 1 problem, 1 person",
      "",
    ]);
    expect(text).toContain("1 time, 1 person; first seen");
    expect(text).not.toContain("Seen before");
  });

  it("is for owners and admins, from Settings › System", async () => {
    const owner: Permission[] = ["settings:manage", "problems:read"];
    expect(resolve("#/system/problems", owner).route.section).toBe("problems");
    expect(resolve("#/system", owner).route.section).toBe("system");
    expect(menu("settings", owner).map((r) => r.menu?.label)).toEqual(expect.arrayContaining(["System", "Problems"]));
    expect(resolve("#/system/problems", ["settings:manage"]).route.section).not.toBe("problems");

    vi.spyOn(api, "GET").mockResolvedValue(ok({ jobs: [], failed: [], backup: null, backupAuto: false, held: [], heldEveryCompany: false,
      restore: null, server: null, paidAi: { paused: false, reason: null, changedAt: null, pausedByServer: false, canChange: false } }));
    renderWithClient(<System canSeeProblems />);
    expect((await screen.findByRole("link", { name: "Problems" })).getAttribute("href")).toBe("#/system/problems");
  });
});
