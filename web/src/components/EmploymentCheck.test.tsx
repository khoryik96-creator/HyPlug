import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { ok, renderWithClient } from "../test-utils";
import { EmploymentCheck, monthYear } from "./EmploymentCheck";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const contact: Schemas["Contact"] = {
  ownerId: null, ownerName: null,
  id: "cont_1", version: 2, companyId: "comp_1", companyName: "Maju Sdn Bhd", firstName: "Nur", lastName: "Aina", fullName: "Nur Aina",
  title: "HR Manager", email: null, emailCheck: null, phone: null, mobile: null, linkedinUrl: null, status: "active", role: null, notes: null, mailboxCheck: null, linkedinCheck: null,
  createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z", employment: null,
};
const moved: Schemas["ContactEmployment"] = {
  id: "cec_1", status: "read", verdict: "moved", fileName: "Profile.pdf", error: null, profileName: "Nur Aina", profileUrl: null,
  current: { title: "Talent Lead", company: "Contoh Bank Berhad", startDate: "2026-04", endDate: null, current: true },
  positions: [
    { title: "Talent Lead", company: "Contoh Bank Berhad", startDate: "2026-04", endDate: null, current: true },
    { title: "HR Manager", company: "Maju Sdn Bhd", startDate: "2021-03", endDate: "2026-03", current: false },
  ],
  nameMatches: true, urlMatches: null, checkedAt: "2026-11-06T00:00:00Z",
};

describe("employment check", () => {
  it("shows nothing without a profile read, or of one that could not be", () => {
    renderWithClient(<EmploymentCheck contact={contact} canFollow />);
    expect(document.body.textContent).toBe("");
    cleanup();
    const failed = { ...moved, status: "failed" as const, error: "No name or jobs were found in it." };
    renderWithClient(<EmploymentCheck contact={{ ...contact, employment: failed }} canFollow />);
    expect(document.body.textContent).toBe("");
  });

  it("says when the contact has moved", () => {
    renderWithClient(<EmploymentCheck contact={{ ...contact, employment: moved }} canFollow={false} />);
    expect(screen.getByRole("heading", { name: "From their LinkedIn PDF" })).toBeTruthy();
    expect(screen.getByText("No longer at Maju Sdn Bhd")).toBeTruthy();
    expect(screen.getByText(/now Talent Lead at Contoh Bank Berhad, since Apr 2026/)).toBeTruthy();
    expect(screen.getByText("Mar 2021 – Mar 2026")).toBeTruthy();
  });

  it("offers to add them where they are now, matched by its name here (the PDF has no company page)", async () => {
    const get = vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/companies"
      ? { items: [{ id: "comp_contoh", name: "Contoh Bank", city: null, linkedinUrl: null }], nextCursor: null } : { items: [], nextCursor: null }))) as never);
    renderWithClient(<EmploymentCheck contact={{ ...contact, employment: moved }} canFollow />);
    fireEvent.click(screen.getByRole("button", { name: "Add at Contoh Bank Berhad" }));
    expect(await screen.findByRole("button", { name: "Add at Contoh Bank" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "None of these: create Contoh Bank Berhad" })).toBeTruthy();
    // No LinkedIn page to look up by: straight to the names (more fetched than offered, so the exact one is among them).
    expect((get.mock.calls as unknown[][]).filter((c) => c[0] === "/v1/companies").map((c) => c[1])).toEqual([{ params: { query: { q: "Contoh Bank", limit: 25 } } }]);
  });

  it("warns when the profile may be someone else's", () => {
    renderWithClient(<EmploymentCheck contact={{ ...contact, employment: { ...moved, nameMatches: false, profileName: "Lim Wei" } }} canFollow={false} />);
    expect(screen.getByText(/the name on it is Lim Wei/)).toBeTruthy();
  });

  it("formats months", () => {
    expect(monthYear("2026-04")).toBe("Apr 2026");
    expect(monthYear("2019")).toBe("2019");
    expect(monthYear(null)).toBe("");
  });
});

describe("company suggestions", () => {
  it("offers the company with exactly the name even when many share its first words", async () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ id: `comp_${String(i)}`, name: `Contoh Bank Branch ${String(i)}`, city: null, linkedinUrl: null }));
    vi.spyOn(api, "GET").mockImplementation((() => Promise.resolve(ok({ items: [...many, { id: "comp_exact", name: "CONTOH BANK (M) BERHAD", city: null, linkedinUrl: null }], nextCursor: null }))) as never);
    const { companiesNamed } = await import("./contactLinkedin");
    const got = await companiesNamed("Contoh Bank Berhad");
    expect(got).toHaveLength(8);
    expect(got[0]?.id).toBe("comp_exact");
  });
});
