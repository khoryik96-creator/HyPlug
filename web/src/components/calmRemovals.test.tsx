import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { ok, renderWithClient, testCandidate, testFieldSettings } from "../test-utils";
import { IndustryPicker } from "./IndustryPicker";
import { LabelInput } from "./LabelInput";
import { QuickIndustries, QuickWords } from "./ProfileQuickEdit";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const clock = () => { let now = 1_000_000; vi.spyOn(Date, "now").mockImplementation(() => now); return (ms: number) => { now += ms; }; };
/** detail 1: a mouse or a finger; 0: the keyboard. */
const press = (name: string, detail = 1) => { fireEvent.click(screen.getByRole("button", { name }), { detail }); };

it("takes one tag off for a double click, as the next one slides under the finger; the keyboard is not slowed down", () => {
  const later = clock();
  const saved = vi.fn();
  function Tags() {
    const [value, setValue] = useState(["Audit", "Bonds", "Cards", "Relocate"]);
    return <LabelInput value={value} onChange={(v) => { setValue(v); saved(v); }} />;
  }
  renderWithClient(<Tags />);
  press("Remove Audit");
  later(250);
  press("Remove Bonds");
  expect(saved.mock.calls).toEqual([[["Bonds", "Cards", "Relocate"]]]);
  later(300);
  press("Remove Bonds");
  expect(saved).toHaveBeenLastCalledWith(["Cards", "Relocate"]);
  press("Remove Cards", 0);
  press("Remove Relocate", 0);
  expect(saved).toHaveBeenLastCalledWith([]);
});

it("holds for IT skills and industries too: nothing else in the row is pressed by mistake", async () => {
  clock();
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/settings/fields" ? testFieldSettings() : { favourites: {} }))) as never);
  const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok(testCandidate()));
  const c = testCandidate({ skills: ["Java", "SAP"], industrySelections: { catalogueVersion: 1, ids: ["industry_education", "industry_banking"], primaryId: "industry_education" } });
  renderWithClient(<><QuickWords candidate={c} canEdit field="skills" /><QuickIndustries candidate={c} canEdit /></>);
  press("Remove Java");
  press("Remove SAP");
  press("Remove Education"); // another row: its own
  press("Remove FSI – Banking"); // in its place now
  await waitFor(() => { expect(patch).toHaveBeenCalledTimes(2); });
  await new Promise((done) => setTimeout(done, 30));
  expect(patch.mock.calls.map((call) => Object.keys((call[1] as { body: object }).body))).toEqual([["version", "skills"], ["version", "industrySelections", "industry"]]);
});

it("holds for the Industries box of a form too", async () => {
  clock();
  vi.spyOn(api, "GET").mockResolvedValue(ok({ favourites: {} }));
  const changed = vi.fn();
  renderWithClient(<IndustryPicker legacy="" value={{ catalogueVersion: 1, ids: ["industry_education", "industry_banking"], primaryId: "industry_education" }} onChange={changed} />);
  await waitFor(() => { expect(api.GET).toHaveBeenCalled(); });
  press("Remove Education");
  press("Remove FSI – Banking");
  expect(changed.mock.calls.map((call) => (call[0] as { ids: string[] }).ids)).toEqual([["industry_banking"]]);
});
