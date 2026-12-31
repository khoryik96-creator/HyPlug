// A salary never stops a call from being saved (1.307.1, the owner's ask): the
// figures are kept as they stand, and what is no figure goes to Salary notes.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { failure, ok, renderWithClient } from "../test-utils";
import { ScreeningCall } from "./ScreeningCall";
import { bodyOf, CALLER, DANA, dana, openForm, SAVE, saved, savedLine, sent, serve, type, workedOut } from "./updateCallTestKit";

beforeEach(() => { sessionStorage.clear(); localStorage.clear(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); window.location.hash = ""; });

const screening = async () => {
  renderWithClient(<ScreeningCall candidateId={dana.id} permissions={CALLER} />);
  return screen.findByRole("form", { name: "Screening call" });
};
/** The server, reading a wording with `read` (null: it cannot be asked just now) and saving the call with `answer`. */
function reader(read: Record<string, unknown> | null, answer: () => unknown = () => saved()) {
  const post = serve(dana);
  post.mockImplementation(((path: string) => Promise.resolve(path !== "/v1/salary-calculations" ? answer()
    : read === null ? failure("SERVICE_UNAVAILABLE", "Could not calculate.", undefined, 503)
      : ok({ base: "0", allowances: "0", bonus: "0", monthly: "0", annualMonths: 12, hasCurrent: false, reviewRequired: true, warnings: ["A point to check."], excluded: [], currentPeriod: "month", expectedPeriod: "month", ...read }))) as never);
  return post;
}
const amount = (form: HTMLElement, name: string, value: string) => { fireEvent.change(within(form).getByRole("textbox", { name }), { target: { value } }); };
/** What was sent of the salary, once the call was saved and its page left. */
async function salarySent(form: HTMLElement, post: ReturnType<typeof serve>) {
  fireEvent.click(within(form).getByRole("button", { name: /^Save the (update )?call$/ }));
  await waitFor(() => { expect(window.location.hash).toBe(DANA); }, { timeout: 3000 });
  expect(sent(post)).toHaveLength(1);
  return (bodyOf(post) as { compensation?: Record<string, unknown> }).compensation;
}

describe.each([["a screening call", screening], ["an update call", openForm]] as const)("%s is saved", (_call, open) => {
  it("with points to check in the wording, the figures as they were read", async () => {
    const post = reader({ base: "9000", monthly: "9000.00", hasCurrent: true, expectedMin: "11000.00", expectedMax: "12000.00" });
    const form = await open();
    type(form, "Current salary breakdown", "9k + 2-4 months bonus");
    type(form, "Expected salary", "11-12k or so");
    await workedOut(form, "Current salary amount", "9,000");
    expect(within(form).getByText("A point to check.")).toBeTruthy();
    expect(within(form).queryByRole("button", { name: "keep these figures" }), "nothing to press first").toBeNull();
    expect(await salarySent(form, post)).toMatchObject({ currentSalary: { amount: "9000.00", description: "9k + 2-4 months bonus" }, expectedSalary: { min: "11000.00", max: "12000.00", description: "11-12k or so" } });
    expect(savedLine()).not.toContain("Salary notes");
  });

  it("with no figure in the wording, the words in Salary notes, and says so on the profile", async () => {
    const post = reader({});
    const form = await open();
    type(form, "Expected salary", "Negotiable");
    expect(await within(form).findByText("No figure could be read from the expected salary, so the figure above stays. Your words go to Salary notes.", {}, { timeout: 3000 })).toBeTruthy();
    const salary = await salarySent(form, post);
    expect(salary).toMatchObject({ salaryNotes: "Bonus paid in March\nES: Negotiable" });
    expect(JSON.stringify(salary), "never as the wording of a figure").not.toContain('"description":"Negotiable"');
    expect(savedLine()).toContain("No figure could be read from the expected salary: what you typed is in Salary notes.");
  });

  it("with something else than a figure in its box, or a range the wrong way round", async () => {
    const post = reader({});
    const form = await open();
    amount(form, "Current salary amount", "nine");
    amount(form, "Expected salary from", "13k");
    amount(form, "Expected salary to", "12,000");
    expect(await salarySent(form, post)).toMatchObject({ expectedSalary: { min: "12000", max: "13000" }, salaryNotes: "Bonus paid in March\nCS: MYR nine per month" });
    expect(savedLine()).toContain("No figure could be read from the current salary");
  });

  it("when Save is pressed before the wording was read, which is read first", async () => {
    const post = reader({ base: "9000", monthly: "9000.00", hasCurrent: true, reviewRequired: false, warnings: [] });
    const form = await open();
    type(form, "Current salary breakdown", "9k");
    expect(await salarySent(form, post)).toMatchObject({ currentSalary: { amount: "9000.00", description: "9k" } });
    expect((post.mock.calls as unknown[][]).slice(-2)).toMatchObject([["/v1/salary-calculations", { body: { current: "9k" } }], [SAVE, {}]]);
  });

  it("when the wording cannot be read just now", async () => {
    const post = reader(null);
    const form = await open();
    type(form, "Current salary breakdown", "9k");
    expect(await within(form).findByText("You can still save the call: what you typed is kept.", {}, { timeout: 3000 })).toBeTruthy();
    expect(await salarySent(form, post)).toMatchObject({ salaryNotes: "Bonus paid in March\nCS: 9k" });
  });

  it("only once, with the same salary, when the first answer is lost and Save is pressed again", async () => {
    let tries = 0;
    const post = reader({}, () => { tries += 1; return tries === 1 ? Promise.reject(new TypeError("Failed to fetch")) : saved(); });
    const form = await open();
    type(form, "Expected salary", "Negotiable");
    const save = () => { fireEvent.click(within(form).getByRole("button", { name: /^Save the (update )?call$/ })); };
    save();
    expect(await within(form).findByText(/press Save again, and it is saved only once/)).toBeTruthy();
    expect(within(form).getByLabelText<HTMLTextAreaElement>("Salary notes").value, "as it was sent").toBe("Bonus paid in March\nES: Negotiable");
    save();
    await waitFor(() => { expect(sent(post)).toHaveLength(2); });
    expect(bodyOf(post, 1)).toEqual(bodyOf(post, 0));
  });
});
