import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import { ok, renderWithClient, testFieldSettings, testMe } from "../../test-utils";
import { AdvancedSearch, SearchFields } from "./AdvancedSearch";
import { activeChips, EMPTY, type SearchState, toBody } from "./candidateSearch";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function Harness({ onState }: { onState: (s: SearchState) => void }) {
  const [draft, setDraft] = useState(EMPTY);
  return <SearchFields draft={draft} canSeeSalary={false} setDraft={(f) => { setDraft((d) => { const n = f(d); onState(n); return n; }); }} />;
}

describe("advanced search: IT skills, specialization and certifications", () => {
  it("offers the Settings lists (then words candidates already have) and sends what is chosen", async () => {
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(path === "/v1/settings/fields"
      ? ok(testFieldSettings()) : ok({ tags: [], skills: ["Excel", "java"], industries: [], specializations: ["Audit"], certifications: ["AWS Certified Solutions Architect", "cisco"] }))) as never);
    let state = EMPTY;
    renderWithClient(<Harness onState={(s) => { state = s; }} />);
    const pick = async (filter: RegExp, choice: string) => {
      fireEvent.click(await screen.findByRole("button", { name: filter }));
      const box = await screen.findByRole("checkbox", { name: choice });
      fireEvent.click(box);
      return box.closest("[role=group], ul, div")?.parentElement as HTMLElement;
    };
    const skills = await pick(/^IT skills/, "Python");
    expect(within(skills).getAllByRole("checkbox").map((c) => c.getAttribute("aria-label") ?? c.closest("label")?.textContent.trim()),
      "the list first, then words in use (java is Java already)").toEqual(["Java", "Python", "SAP", "Excel"]);
    await pick(/^Specialization/, "Cybersecurity");
    const certs = await pick(/^Certifications/, "CISCO");
    expect(within(certs).getAllByRole("checkbox").map((c) => c.getAttribute("aria-label") ?? c.closest("label")?.textContent.trim()),
      "the list, then certifications candidates have (cisco is CISCO already)").toEqual(["ACCA", "CISCO", "AWS Certified Solutions Architect"]);

    expect(toBody(state, "", [])).toMatchObject({ skills: ["Python"], specialization: ["Cybersecurity"], certifications: ["CISCO"] });
    expect(activeChips(state, (k) => k).map((c) => c.label)).toEqual(["IT skills: Python", "Specialization: Cybersecurity", "Certifications: CISCO"]);
  });
});

describe("advanced search: on a job now, not spoken to", () => {
  const open = async (permissions: Parameters<typeof testMe>[0]) => {
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(path === "/v1/settings/fields" ? ok(testFieldSettings())
      : path === "/v1/me" ? ok(testMe(permissions)) : ok({ tags: [], skills: [], industries: [], specializations: [], certifications: [] }))) as never);
    const onSearch = vi.fn<(s: SearchState) => void>();
    renderWithClient(<AdvancedSearch value={EMPTY} canSeeSalary={false} onSearch={onSearch} onClose={vi.fn()} />);
    await screen.findByRole("button", { name: /^Status/ });
    return () => {
      fireEvent.click(screen.getByRole("button", { name: "Search" }));
      return onSearch.mock.lastCall?.[0] ?? EMPTY;
    };
  };

  it("narrows to those on a job, and to those nobody spoke to for so long", async () => {
    const searched = await open(["candidates:read", "jobs:read", "pipeline:read", "notes:read"]);
    fireEvent.change(await screen.findByRole("combobox", { name: "Jobs" }), { target: { value: "on" } });
    const quiet = screen.getByRole<HTMLSelectElement>("combobox", { name: "Not spoken to in" });
    expect([...quiet.options].map((o) => o.text)).toEqual(["Any time", "30 days", "60 days", "90 days", "6 months", "a year"]);
    fireEvent.change(quiet, { target: { value: "180" } });
    const state = searched();
    expect(toBody(state, "", [])).toMatchObject({ onJob: true, quietDays: 180 });
    const chips = activeChips(state, (k) => k);
    expect(chips.map((c) => c.label)).toEqual(["On a job now", "Not spoken to in 6 months"]);
    expect(chips.reduce((s, c) => c.clear(s), state)).toEqual(EMPTY);
    fireEvent.change(quiet, { target: { value: "" } });
    expect(toBody(searched(), "", [])).not.toHaveProperty("quietDays");
  });

  it("offers neither to who may not see the jobs or the notes", async () => {
    await open(["candidates:read", "jobs:read"]);
    expect([screen.queryByRole("combobox", { name: "Jobs" }), screen.queryByRole("combobox", { name: "Not spoken to in" })]).toEqual([null, null]);
  });
});
