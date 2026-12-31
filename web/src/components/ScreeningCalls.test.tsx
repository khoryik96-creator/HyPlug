import { cleanup, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Permission } from "../api/client";
import { ok, renderWithClient } from "../test-utils";
import { ScreeningCalls } from "./ScreeningCalls";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const call = (id: string, calledOn: string, calledByName: string, noteId: string | null, salaryRecorded: boolean) =>
  ({ id, calledOn, calledBy: "usr_1", calledByName, noteId, salaryRecorded, createdAt: `${calledOn}T08:00:00Z` });
const note = (id: string, body: string) =>
  ({ id, subjectType: "candidate", subjectId: "cand_1", kind: "screening", body, sensitive: false, authorId: "usr_1", authorName: "Aina", createdAt: "2026-11-08T08:00:00Z" });

/** The calls listed (not the points of their notes, lists of their own). */
const listed = () => [...document.querySelectorAll<HTMLElement>(".call-list > li")];

describe("a candidate's screening calls", () => {
  it("lists them latest first, the latest open, with who, when and whether it set the salary", async () => {
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/notes"
      ? { items: [note("note_2", "RFL: wants regional scope"), note("note_1", "RFL: restructuring")], hiddenSensitive: 0 }
      : { items: [call("scl_2", "2026-11-08", "Aina", "note_2", true), call("scl_1", "2026-10-21", "Hafiz", "note_1", false), call("scl_0", "2026-10-01", "Hafiz", null, false)] }))) as never);
    renderWithClient(<ScreeningCalls candidateId="cand_1" permissions={["candidates:read", "notes:read"]} />);
    expect(await screen.findByText("wants regional scope")).toBeTruthy(); // as question and answer
    const items = listed();
    expect(items).toHaveLength(3);
    expect(items[0]?.textContent).toContain("8 Nov 2026");
    expect(items[0]?.textContent).toContain("Latest");
    expect(items[0]?.textContent).toContain("Salary updated");
    expect(items[1]?.textContent).toContain("Hafiz");
    expect(items[1]?.textContent).not.toContain("Salary updated");
    expect(items[0]?.querySelector("details")?.open).toBe(true);
    expect(items[1]?.querySelector("details")?.open).toBe(false);
    expect(items[2]?.textContent).toContain("No notes were written on this call.");
  });
});

it("highlights who is tagged in a call (1.307.1)", async () => {
  const tagged = { ...note("note_1", "RFL: Ask @Ben Lee first"), mentions: [{ id: "usr_2", name: "Ben Lee" }] };
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/notes" ? { items: [tagged], hiddenSensitive: 0 }
    : { items: [call("scl_1", "2026-11-08", "Aina", "note_1", false)] }))) as never);
  renderWithClient(<ScreeningCalls candidateId="cand_1" permissions={["candidates:read", "notes:read"]} />);
  expect((await screen.findByText("@Ben Lee")).tagName).toBe("MARK");
});

it("keeps a call's salary wording and notes separate from the current profile and hides them without salary access", async () => {
  vi.spyOn(api,"GET").mockResolvedValue(ok({items:[{...call("scl_old","2026-10-21","Hafiz",null,true),salarySnapshot:{currentSalary:{amount:"9500",currency:"MYR",period:"month",description:"9k + 500 fixed allowance"},expectedSalary:{min:"11000",max:"12000",currency:"MYR",period:"month",description:"Negotiable"},salaryNotes:"Old discussion retained"}}]}));
  const view=renderWithClient(<ScreeningCalls candidateId="cand_1" permissions={["candidates:read","candidates.compensation:read"]}/>);
  expect(await screen.findByText("9k + 500 fixed allowance")).toBeTruthy();
  expect(screen.getByText("Old discussion retained")).toBeTruthy();
  expect(screen.getByText("RM 11,000 – 12,000 / month")).toBeTruthy(); // written as salary is everywhere (1.133.6)
  view.rerender(<ScreeningCalls candidateId="cand_1" permissions={["candidates:read"]}/>);
  expect(screen.queryByText("Old discussion retained")).toBeNull();
  expect(screen.queryByText("9k + 500 fixed allowance")).toBeNull();
});

describe("update calls a salary was given on, among them (1.257.0)", () => {
  const updated = { ...call("scl_3", "2026-12-23", "Aina", "note_3", true), kind: "update_call", salarySnapshot: { currentSalary: null, expectedSalary: { min: "11000", max: null, currency: "MYR", period: "month" }, salaryNotes: null } };
  const plain = { ...call("scl_4", "2026-12-22", "Aina", "note_4", false), kind: "update_call" };
  const screening = { ...call("scl_1", "2026-10-21", "Hafiz", "note_1", true), kind: "screening", salarySnapshot: { currentSalary: { amount: "9500", currency: "MYR", period: "month" }, expectedSalary: null, salaryNotes: null } };
  const show = (items: unknown[], permissions: Permission[]) => {
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/notes" ? { items: [note("note_3", "Next steps: Monday"), note("note_1", "RFL: restructuring")], hiddenSensitive: 0 } : { items }))) as never);
    renderWithClient(<ScreeningCalls candidateId="cand_1" permissions={permissions} />);
  };
  const SEES: Permission[] = ["candidates:read", "notes:read", "candidates.compensation:read"];

  it("reads as one salary history for who sees salaries, each by its own name", async () => {
    show([updated, plain, screening], SEES);
    expect(await screen.findByRole("heading", { name: "Screening calls and salary updates (2)" })).toBeTruthy();
    const [latest, before] = listed();
    expect(latest?.textContent).toMatch(/23 Dec 2026 · Update call · Aina.*RM 11,000 \/ month/);
    expect(before?.textContent).toMatch(/21 Oct 2026 · Screening call · Hafiz.*RM 9,500 \/ month/);
  });

  it("leaves an update call with no salary to the notes below, and every one for who sees none", async () => {
    show([plain, screening], SEES);
    expect(await screen.findByRole("heading", { name: "Screening calls (1)" })).toBeTruthy();
    cleanup();
    show([updated, screening], ["candidates:read", "notes:read"]);
    expect(await screen.findByRole("heading", { name: "Screening calls (1)" })).toBeTruthy();
    expect(screen.queryByText(/Update call/)).toBeNull();
    cleanup();
    show([updated], SEES);
    expect(await screen.findByRole("heading", { name: "Salary updates (1)" })).toBeTruthy();
  });
});
