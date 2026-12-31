// The salary part on an update call (`was`): each salary is worked out on its
// own, so typing one never changes the other, nor has it read again; one
// emptied is not said at all (1.257.0).
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { ok, renderWithClient, sentBody } from "../test-utils";
import { ScreeningSalary } from "./ScreeningSalary";
import { formFromCompensation, type SalaryFormState } from "./salaryFormState";
import { keptSalary } from "./salaryKept";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const PAY: SalaryFormState = { ...formFromCompensation(null), currentAmount: "9000", currentDescription: "8.5k basic", expectedMin: "10000", expectedDescription: "10k" };
function Harness({ initial = PAY, update = true }: { initial?: SalaryFormState; update?: boolean }) {
  const [form, set] = useState(initial);
  return <><ScreeningSalary form={form} patch={(v) => { set((f) => ({ ...f, ...v })); }} set={(k, v) => { set((f) => ({ ...f, [k]: v })); }} errors={{}} {...(update ? { was: initial, left: {} } : {})} />
    <output data-testid="unread">{[form.currentNeedsReview && "current", form.expectedNeedsReview && "expected", form.calculationPending && "to be read"].filter(Boolean).join(" ")}</output>
    <output data-testid="notes">{keptSalary(form, initial).salary.salaryNotes}</output></>;
}

/** The figures in a wording ("8.5k basic + 500 allowance" is 8500 and 500). */
const numbers = (t: string) => [...t.matchAll(/([\d.]+)(k?)(?!%)\b/g)].map((m) => Number(m[1]) * (m[2] ? 1000 : 1)).filter((n) => n > 0);
/** The server: the current salary's figures added up, the expected one's figure or a percentage of the current; "OT" and "about" are points to check. */
function works() {
  return vi.spyOn(api, "POST").mockImplementation(((_path: string, { body }: { body: { current: string; expected: string; currentCurrency?: string } }) => {
    const [base = 0, ...more] = numbers(body.current);
    const monthly = base + more.reduce((a, b) => a + b, 0);
    const percent = /(\d+)%/.exec(body.expected)?.[1];
    const min = percent ? monthly && monthly * (1 + Number(percent) / 100) : /same/.test(body.expected) ? monthly : numbers(body.expected)[0];
    const kroner = body.current.includes("kroner") && body.currentCurrency !== "DKK";
    const warnings = [...(/OT|about/.test(body.current + body.expected) ? ["A salary component could not be read."] : []), ...(body.expected && !min ? ["Expected salary needs review."] : []),
      ...(body.current && !base ? ["Enter a basic salary."] : []), ...(kroner ? ["\"kroner\" can be more than one currency"] : [])];
    const currency = body.current.includes("kroner") ? kroner ? "SEK" : "DKK" : /^([A-Z]{3}) \d/.exec(body.current)?.[1] ?? "MYR";
    return Promise.resolve(ok({ base: String(base), allowances: String(monthly - base), bonus: "0", monthly: monthly.toFixed(2), annualMonths: 12, hasCurrent: base > 0, currentCurrency: currency,
      ...(min ? { expectedMin: min.toFixed(2), ...(percent ? { expectedCurrency: currency } : {}) } : {}), reviewRequired: warnings.length > 0, warnings, excluded: [], currentPeriod: "month", expectedPeriod: "month" }));
  }) as never);
}
const figure = (name: string) => screen.getByRole<HTMLInputElement>("textbox", { name }).value;
const type = (label: string, value: string) => { fireEvent.change(screen.getByLabelText(label, { selector: "input, textarea" }), { target: { value } }); };
const worked = (name: string, value: string) => waitFor(() => { expect(figure(name)).toBe(value); }, { timeout: 3000 });
/** Whose wording has no figure (yet), and what of it Save would put in Salary notes. */
const unread = () => screen.getByTestId("unread").textContent;
const noted = () => screen.getByTestId("notes").textContent;
const settled = () => waitFor(() => { expect(unread()).toBe(""); }, { timeout: 3000 });
const profile = (over: Partial<SalaryFormState>) => ({ ...PAY, ...over });
/** What the server was asked last. */
const askedLast = (post: ReturnType<typeof works>) => sentBody(post, post.mock.calls.length - 1);

it("leaves a current salary set by hand as it was when the expected one is typed, and asks nothing of it", async () => {
  const post = works();
  renderWithClient(<Harness />);
  type("Expected salary", "11k");
  await worked("Expected salary from", "11,000");
  expect(figure("Current salary amount")).toBe("9,000");
  expect(unread(), "settled").toBe("");
  expect(askedLast(post)).toMatchObject({ current: "", expected: "11k" });
});

it("leaves it so on a screening call too, but for an expectation that goes by it (1.307.1)", async () => {
  works();
  renderWithClient(<Harness update={false} />);
  type("Expected salary", "11k");
  await worked("Expected salary from", "11,000");
  expect(figure("Current salary amount")).toBe("9,000");
  type("Expected salary", "10%");
  await worked("Expected salary from", "9,350"); // of the wording the call opened with
  type("Current salary breakdown", "12k");
  await worked("Expected salary from", "13,200");
  expect(figure("Current salary amount")).toBe("12,000");
  type("Expected salary from", "13,000");
  type("Current salary breakdown", "12.5k");
  await worked("Current salary amount", "12,500");
  expect(figure("Expected salary from"), "typed over by hand").toBe("13,000");
});

it("does not have a salary read that was not typed on the call", async () => {
  works();
  renderWithClient(<Harness initial={profile({ currentDescription: "9k basic + OT", expectedDescription: "about 10k" })} />);
  type("Expected salary", "13k");
  await worked("Expected salary from", "13,000");
  await settled();
  expect(noted(), "the profile's own wording is no news").toBe("");
  cleanup();
  renderWithClient(<Harness initial={profile({ expectedDescription: "negotiable" })} />);
  type("Current salary breakdown", "9.5k");
  await worked("Current salary amount", "9,500");
  await settled();
  type("Current salary breakdown", "9.6k + OT");
  await worked("Current salary amount", "9,600");
  expect(screen.getByText("A salary component could not be read.").className, "one typed on it is, and its figure stands").toContain("warning");
  expect([unread(), noted()]).toEqual(["", ""]);
});

it("opens with the parts of the salary the profile has, which stay while the other is typed, and nothing to check", async () => {
  works();
  renderWithClient(<Harness initial={profile({ currentDescription: "8.5k basic + 500 allowance + OT" })} />);
  expect(await screen.findByText("Fixed allowances")).toBeTruthy();
  expect(screen.getByText("A salary component could not be read.").className, "for information").not.toContain("warning");
  expect(unread()).toBe("");
  type("Expected salary", "11k");
  await worked("Expected salary from", "11,000");
  expect(screen.getByText("Fixed allowances")).toBeTruthy();
  type("Current salary breakdown", "9k");
  expect(screen.queryByText("Fixed allowances"), "another salary").toBeNull();
});

describe("an expectation that goes by the current salary", () => {
  it("follows a change of it, and one that does not stays", async () => {
    works();
    renderWithClient(<Harness initial={profile({ expectedMin: "9900", expectedDescription: "10%" })} />);
    type("Current salary breakdown", "10k");
    await worked("Current salary amount", "10,000");
    expect(figure("Expected salary from")).toBe("11,000");
    cleanup();
    renderWithClient(<Harness initial={profile({ expectedMin: "9900", expectedDescription: "11k" })} />);
    type("Current salary breakdown", "10k");
    await worked("Current salary amount", "10,000");
    expect(figure("Expected salary from"), "set by hand, not typed on the call").toBe("9,900");
  });

  it("goes by the figure on the form, not by the wording it once came from", async () => {
    const post = works();
    renderWithClient(<Harness />); // the profile has 9,000 beside "8.5k basic"
    type("Expected salary", "10%");
    await worked("Expected salary from", "9,900");
    expect(askedLast(post)).toMatchObject({ current: "MYR 9000 per month", expected: "10%" });
    type("Current salary amount", "9,500"); // changed by hand on the call: it follows
    await worked("Expected salary from", "10,450");
    await settled();
    expect(figure("Current salary amount")).toBe("9,500");
  });

  it("is worked out from what the profile keeps when the current salary was left empty", async () => {
    works();
    renderWithClient(<Harness />);
    type("Current salary breakdown", "");
    type("Expected salary", "10%");
    await worked("Expected salary from", "9,900");
    await settled();
    expect(figure("Current salary amount")).toBe("");
    // One typed on the call, then taken off again: back to the profile's.
    type("Current salary breakdown", "12k");
    await worked("Expected salary from", "13,200");
    type("Current salary breakdown", "");
    await worked("Expected salary from", "9,900");
    await settled();
  });
});

describe("a current salary emptied", () => {
  it.each(["20% increment", "same as current", "negotiable", "around 11k"])("is settled at once, its figure too, beside %s", async (expectedDescription) => {
    const post = works();
    for (const empty of [() => { type("Current salary breakdown", ""); }, () => { type("Current salary amount", ""); }]) {
      renderWithClient(<Harness initial={profile({ expectedDescription, expectedMin: "10800" })} />);
      await waitFor(() => { expect(post).toHaveBeenCalled(); }); // its parts
      const asks = post.mock.calls.length;
      empty();
      expect([figure("Current salary amount"), figure("Expected salary from"), unread(), noted()]).toEqual(["", "10,800", "", ""]);
      await new Promise((r) => setTimeout(r, 800));
      expect(post, "nothing to work out").toHaveBeenCalledTimes(asks);
      expect(screen.queryByText(/Filled in from the wording|These figures are kept|No figure could be read|could not be read/)).toBeNull();
      cleanup(); post.mockClear();
    }
  });

  it("takes an expectation that followed a change of it back to the profile's", async () => {
    works();
    renderWithClient(<Harness initial={profile({ expectedDescription: "10%", expectedMin: "9950" })} />);
    type("Current salary breakdown", "12k");
    await worked("Expected salary from", "13,200");
    type("Current salary breakdown", "");
    expect([figure("Current salary amount"), figure("Expected salary from"), unread()]).toEqual(["", "9,950", ""]);
  });
});

it("empties an expected salary at once, a current one still being read or not", async () => {
  works();
  renderWithClient(<Harness />);
  type("Expected salary", "");
  expect([figure("Current salary amount"), figure("Expected salary from"), unread()]).toEqual(["9,000", "", ""]);
  type("Current salary breakdown", "9.5k");
  type("Expected salary", "12k");
  type("Expected salary", "");
  expect(unread()).toBe("current to be read");
  await worked("Current salary amount", "9,500");
  await settled();
  expect(figure("Expected salary from")).toBe("");
});

it("has a wording typed back as it was read as the profile's, its figure as it was", async () => {
  const post = works();
  renderWithClient(<Harness />);
  await waitFor(() => { expect(post).toHaveBeenCalledTimes(1); }); // its parts
  type("Current salary breakdown", "8.5k basicx");
  type("Current salary breakdown", "8.5k basic");
  type("Expected salary", "11k");
  type("Expected salary", "10k");
  expect([figure("Current salary amount"), figure("Expected salary from"), unread()]).toEqual(["9,000", "10,000", ""]);
  type("Current salary breakdown", "8.5k basic "); // a space on the way to more words is not taken away
  expect(screen.getByLabelText<HTMLTextAreaElement>("Current salary breakdown").value).toBe("8.5k basic ");
  await new Promise((r) => setTimeout(r, 800));
  expect(post).toHaveBeenCalledTimes(1);
});

it("reads a wording again that was typed over and put back", async () => {
  works();
  renderWithClient(<Harness />);
  type("Expected salary", "11k");
  await worked("Expected salary from", "11,000");
  await settled();
  type("Expected salary", "11k to");
  type("Expected salary", "11k");
  await settled();
  expect(figure("Expected salary from")).toBe("11,000");
});

it("takes the currency chosen for both when the expectation goes by the salary it was asked of", async () => {
  works();
  renderWithClient(<Harness initial={formFromCompensation(null)} />);
  type("Current salary breakdown", "25k kroner");
  type("Expected salary", "10%");
  await worked("Expected salary from", "27,500");
  const currency = (which: string) => screen.getByRole<HTMLSelectElement>("combobox", { name: `${which} salary currency` });
  expect([currency("Current").value, currency("Expected").value]).toEqual(["SEK", "SEK"]);
  fireEvent.change(currency("Current"), { target: { value: "DKK" } });
  await waitFor(() => { expect(currency("Expected").value).toBe("DKK"); }, { timeout: 3000 });
  expect(figure("Expected salary from")).toBe("27,500");
});

it("has words with no figure in them for Salary notes, beside the figure the profile has, until one is typed (1.307.1)", async () => {
  works();
  renderWithClient(<Harness initial={profile({ currentAmount: "", currentDescription: "" })} />);
  type("Expected salary", "negotiable");
  expect(await screen.findByText("The expected salary could not be read, so its figure stays as it was. Your words go to Salary notes.", {}, { timeout: 3000 })).toBeTruthy();
  expect([figure("Expected salary from"), noted()]).toEqual(["10,000", "ES: negotiable"]);
  type("Current salary breakdown", "confidential");
  expect(await screen.findByText("No figure could be read from the current salary. Type it here, or save the call: your words go to Salary notes.", {}, { timeout: 3000 })).toBeTruthy();
  expect(noted()).toBe("CS: confidential\nES: negotiable");
  type("Expected salary from", "12000");
  expect([unread(), noted()]).toEqual(["current", "CS: confidential"]);
});
