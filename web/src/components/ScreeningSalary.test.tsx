import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { api } from "../api/client";
import { failure, ok, renderWithClient, sentBody } from "../test-utils";
import { ScreeningSalary } from "./ScreeningSalary";
import { formFromCompensation, type SalaryFormState, toCompensationBody } from "./salaryFormState";
import { keptSalary } from "./salaryKept";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

/** The part on its own, with what Save would send of it as it stands, and which wording has no figure (yet). */
function Harness({ initial, sorted }: { initial?: SalaryFormState; sorted?: Partial<SalaryFormState> } = {}) {
  const [had] = useState<SalaryFormState>(() => initial ?? formFromCompensation(null));
  const [form, set] = useState(had);
  return <>{sorted && <button type="button" onClick={() => { set((f) => ({ ...f, ...sorted, calculationPending: true })); }}>Sort the notes</button>}<ScreeningSalary form={form} patch={(v) => { set((f) => ({ ...f, ...v })); }} set={(k,v) => { set((f) => ({ ...f, [k]:v })); }} errors={{}} />
    <output data-testid="body">{JSON.stringify(toCompensationBody(keptSalary(form,had).salary,0))}</output>
    <output data-testid="unread">{[form.currentNeedsReview && "current", form.expectedNeedsReview && "expected", form.calculationPending && "to be read"].filter(Boolean).join(" ")}</output></>;
}

const calc = (r: Record<string, unknown>) => ok({ base:"0", allowances:"0", bonus:"0", monthly:"0", annualMonths:12, hasCurrent:true, reviewRequired:false,
  warnings:[], excluded:[], currentPeriod:"month", expectedPeriod:"month", ...r });
const body = () => screen.getByTestId("body").textContent;
const unread = () => screen.getByTestId("unread").textContent;
const type = (label: string, value: string) => { fireEvent.change(screen.getByLabelText(label, { selector: "input, textarea" }), { target: { value } }); };
/** Waits until the figures were worked out (and put in) for the wording as typed. */
const worked = (post: ReturnType<typeof vi.spyOn>, times = 1) => waitFor(() => { expect(post).toHaveBeenCalledTimes(times); expect(screen.getByRole("complementary", { name: "Salary figures" }).getAttribute("aria-busy")).toBe("false"); }, { timeout: 3000 });

it("works the figures out as the wording is typed and puts them in, keeping the wording and notes (1.144.0)", async () => {
  const post = vi.spyOn(api,"POST").mockResolvedValue(calc({ base:"16000.00", allowances:"400.00", bonus:"2000.00", monthly:"18400.00", annualMonths:13.5,
    expectedMin:"20240.00", excluded:["3 months performance", "16% epf"], currentCurrency:"MYR", expectedCurrency:"MYR" }));
  renderWithClient(<Harness initial={{...formFromCompensation(null),salaryNotes:"Original pay notes: confirm next review date."}} />);
  const description="16k monthly + 400 allowance + 13.5th bonus + 3 months performance + 16% epf";
  type("Current salary breakdown", description);
  type("Expected salary", "10% lateral");
  expect(unread()).toBe("current expected to be read");
  expect(screen.queryByRole("button",{name:"Calculate"}), "no Calculate button").toBeNull();
  await worked(post);
  expect(sentBody(post)).toMatchObject({current:description,expected:"10% lateral"});
  expect(sentBody(post)).not.toHaveProperty("rules"); // the server uses the company's saved rules
  expect(screen.queryByRole("button",{name:"Use these figures"}), "no Use button: they went in").toBeNull();
  expect(body()).toContain('"amount":"18400.00"');
  expect(body()).toContain(description);
  expect(body()).toContain('"min":"20240.00"');
  expect(body()).toContain("Original pay notes: confirm next review date.");
  expect(unread()).toBe("");
  expect(screen.getByText("Filled in from the wording. Change any figure here.")).toBeTruthy();
  expect(screen.getByText("Basic salary")).toBeTruthy();
  expect(screen.getByText("Excluded: 3 months performance · 16% epf")).toBeTruthy();
  expect(screen.getByRole<HTMLInputElement>("textbox",{name:"Current salary amount"}).value, "shown as the profile shows it").toBe("18,400");
});

it("keeps a figure changed by hand until the wording changes, then works it out again", async () => {
  const post = vi.spyOn(api,"POST").mockResolvedValueOnce(calc({ base:"16000", monthly:"16000", currentCurrency:"MYR" }))
    .mockResolvedValueOnce(calc({ base:"18000", monthly:"18000", currentCurrency:"MYR" }));
  renderWithClient(<Harness />);
  type("Current salary breakdown", "16k");
  await worked(post);
  expect(body()).toContain('"amount":"16000"');
  type("Current salary amount", "16500");
  expect(body()).toContain('"amount":"16500"');
  expect(unread()).toBe("");
  await new Promise((r) => setTimeout(r, 800));
  expect(post, "a figure changed by hand is not worked out again").toHaveBeenCalledTimes(1);
  expect(body()).toContain('"amount":"16500"');
  type("Current salary breakdown", "18k");
  await worked(post, 2);
  expect(body()).toContain('"amount":"18000"');
});

it("reads a wording again that was typed over and put back (1.307.1)", async () => {
  const post = vi.spyOn(api,"POST").mockResolvedValue(calc({ base:"16000", monthly:"16000", currentCurrency:"MYR" }));
  renderWithClient(<Harness />);
  type("Current salary breakdown", "16k");
  await worked(post);
  type("Current salary breakdown", "16k or");
  type("Current salary breakdown", "16k");
  await worked(post, 2);
  expect(unread()).toBe("");
});

it("does not put worked-out figures over those saved when a call opens", async () => {
  const post = vi.spyOn(api,"POST").mockResolvedValue(calc({ base:"9500", monthly:"9500", currentCurrency:"MYR" }));
  renderWithClient(<Harness initial={{...formFromCompensation(null),currentAmount:"9000",currentDescription:"9.5k"}} />);
  await worked(post);
  expect(body()).toContain('"amount":"9000"');
});

it.each([{current:"",expected:"22k",hasCurrent:false,expectedMin:"22000.00"},{current:"0",expected:"",hasCurrent:true,expectedMin:undefined}])("supports expected-only and known zero salaries: $current / $expected", async ({current,expected,hasCurrent,expectedMin}) => {
  const post = vi.spyOn(api,"POST").mockResolvedValue(calc({monthly:"0.00",hasCurrent,expectedMin}));
  renderWithClient(<Harness />);
  if(current) type("Current salary breakdown", current);
  if(expected) type("Expected salary", expected);
  await worked(post);
  expect(unread()).toBe("");
  expect(body()).toContain(hasCurrent?'"amount":"0.00"':'"currentSalary":null');
  if(expectedMin) expect(body()).toContain(expectedMin);
});

it("reads currency and period from the wording, and each can be changed by hand", async () => {
  const post = vi.spyOn(api,"POST").mockResolvedValue(calc({ base:"30000", monthly:"30000", currentCurrency:"INR", expectedMin:"100000", expectedCurrency:"INR" }));
  renderWithClient(<Harness />);
  type("Current salary breakdown", "INR 30k");
  type("Expected salary", "12 lakhs every year");
  await worked(post);
  expect(screen.getByRole<HTMLSelectElement>("combobox",{name:"Current salary currency"}).value).toBe("INR");
  expect(screen.getByRole<HTMLSelectElement>("combobox",{name:"Expected salary currency"}).value).toBe("INR");
  fireEvent.change(screen.getByRole("combobox",{name:"Expected salary currency"}),{target:{value:"SGD"}});
  fireEvent.change(screen.getByRole("combobox",{name:"Current salary per"}),{target:{value:"year"}});
  expect(body()).toContain('"currency":"SGD"');
  expect(body()).toContain('"period":"year"');
  expect(screen.getByText("Per year")).toBeTruthy();
  // A currency the menu does not list is typed (review of 1.144.0).
  fireEvent.change(screen.getByRole("combobox",{name:"Current salary currency"}),{target:{value:"other"}});
  type("Current salary currency", "JPY");
  fireEvent.blur(screen.getByRole("textbox",{name:"Current salary currency"}));
  expect(screen.getByRole<HTMLSelectElement>("combobox",{name:"Current salary currency"}).value).toBe("JPY");
  expect(body()).toContain('"currency":"JPY"');
});

const KRONER = '"kroner" can be more than one currency: choose it beside the figure.';
const choose = (label: string, code: string) => { fireEvent.change(screen.getByRole("combobox",{name:label}),{target:{value:code}}); };

it("choosing the currency the receipt asks for answers it, for both salaries at once (1.253.21)", async () => {
  const read = { base:"25000", monthly:"25000", expectedMin:"30000" };
  const post = vi.spyOn(api,"POST").mockResolvedValueOnce(calc({ ...read, currentCurrency:"MYR", reviewRequired:true, warnings:[KRONER] }))
    .mockResolvedValueOnce(calc({ ...read, currentCurrency:"DKK", expectedCurrency:"DKK" }));
  renderWithClient(<Harness />);
  type("Current salary breakdown", "25,000 kroner");
  type("Expected salary", "30,000 kroner");
  await worked(post);
  expect(screen.getByText(KRONER).className).toContain("warning");
  expect(unread(), "the figures stand meanwhile").toBe("");
  choose("Current salary currency", "DKK");
  await worked(post, 2);
  expect(sentBody(post, 1)).toMatchObject({ current:"25,000 kroner", expected:"30,000 kroner", currentCurrency:"DKK" });
  await waitFor(() => { expect(screen.queryByText(KRONER)).toBeNull(); });
  expect(JSON.parse(body()) as unknown).toMatchObject({ currentSalary: { amount:"25000", currency:"DKK" }, expectedSalary: { min:"30000", currency:"DKK" } });
});

it("a currency chosen while something else is to be checked keeps the figures and the choice", async () => {
  const other = { base:"8000", monthly:"8000", expectedMin:"30000", currentCurrency:"MYR", reviewRequired:true };
  const post = vi.spyOn(api,"POST").mockResolvedValueOnce(calc({ ...other, warnings:["Choose one fixed salary.", KRONER] }))
    .mockResolvedValueOnce(calc({ ...other, expectedCurrency:"NOK", warnings:["Choose one fixed salary."] }));
  renderWithClient(<Harness />);
  type("Current salary breakdown", "RM 8,000 + 2-4 months bonus");
  type("Expected salary", "30,000 kroner");
  await worked(post);
  type("Expected salary to", "35000");
  choose("Expected salary currency", "NOK");
  await worked(post, 2);
  expect(sentBody(post, 1)).toMatchObject({ currentCurrency:"MYR", expectedCurrency:"NOK" });
  await waitFor(() => { expect(screen.queryByText(KRONER)).toBeNull(); });
  expect(screen.getByText("Choose one fixed salary.").className, "still said").toContain("warning");
  expect(JSON.parse(body()) as unknown).toMatchObject({ expectedSalary: { min:"30000", max:"35000", currency:"NOK" } });
});

it("highlights what needs review, the figures kept as read, with nothing to press first (1.307.1)", async () => {
  const post = vi.spyOn(api,"POST").mockResolvedValue(calc({ base:"15000",allowances:"500",bonus:"1875",monthly:"17375",annualMonths:13.5,reviewRequired:true,
    expectedMin:"19113",expectedMax:"20850",warnings:["Choose one fixed salary or guaranteed bonus figure, not a range."],excluded:["rsu"] }));
  renderWithClient(<Harness />);
  type("Current salary breakdown", "rm15k + 13.5th month + rsu + 500 allowance + 2-4 months bonus");
  type("Expected salary", "10-20%");
  await worked(post);
  expect(screen.getByText("Choose one fixed salary or guaranteed bonus figure, not a range.").className).toContain("warning");
  expect(screen.getByText("These figures are kept: change any that is wrong.")).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(body()).toContain('"amount":"17375"');
  expect(body()).toContain('"min":"19113"');
  expect(body(), "nothing left for Salary notes").not.toContain("salaryNotes");
  expect(unread()).toBe("");
});

it("keeps the saved figure, with the wording it came from, for a salary the calculation could not read, and the words typed in Salary notes", async () => {
  const post = vi.spyOn(api, "POST").mockResolvedValue(calc({ base:"15000",monthly:"15000",reviewRequired:true,warnings:["Enter one expected salary or percentage range."] }));
  renderWithClient(<Harness initial={{ ...formFromCompensation(null), expectedMin: "11000", expectedDescription: "11k flexible" }} />);
  type("Current salary breakdown", "rm15k");
  type("Expected salary", "12k or 20% whichever higher");
  await worked(post);
  expect(JSON.parse(body()) as unknown).toMatchObject({ currentSalary: { amount: "15000", description: "rm15k" },
    expectedSalary: { min: "11000", description: "11k flexible" }, salaryNotes: "ES: 12k or 20% whichever higher" });
  // What is being typed is never put back to the old wording (review of 1.144.0).
  expect(screen.getByRole<HTMLInputElement>("textbox",{name:"Expected salary"}).value).toBe("12k or 20% whichever higher");
  expect(screen.getByText("No figure could be read from the expected salary, so the figure above stays. Your words go to Salary notes.")).toBeTruthy();
  expect(unread(), "read, and no figure in it").toBe("expected");
});

it("works out wording put in for the recruiter, as when the call notes are sorted (review of 1.144.0)", async () => {
  const post = vi.spyOn(api,"POST").mockResolvedValue(calc({ base:"15000", monthly:"15000", currentCurrency:"MYR" }));
  renderWithClient(<Harness sorted={{ currentDescription: "rm15k", currentNeedsReview: true }} />);
  fireEvent.click(screen.getByRole("button",{name:"Sort the notes"}));
  await worked(post);
  expect(body()).toContain('"amount":"15000"');
  expect(unread()).toBe("");
});

it("clears the salary when all its wording is removed, without working anything out (review of 1.144.0)", async () => {
  const post = vi.spyOn(api,"POST");
  renderWithClient(<Harness initial={{ ...formFromCompensation(null), currentAmount:"8000", currentDescription:"8k", expectedMin:"10000", expectedDescription:"10k" }} />);
  type("Current salary breakdown", "");
  type("Expected salary", "");
  expect(JSON.parse(body()) as unknown).toMatchObject({ currentSalary: null, expectedSalary: null });
  expect(unread()).toBe("");
  await new Promise((r) => setTimeout(r, 800));
  expect(post).not.toHaveBeenCalled();
});

it("does not ask for figures already kept when a call opens with wording that cannot be read (review of 1.144.0)", async () => {
  const post = vi.spyOn(api,"POST").mockResolvedValue(calc({ hasCurrent:false,reviewRequired:true,warnings:["Enter a basic salary."] }));
  renderWithClient(<Harness initial={{ ...formFromCompensation(null), currentAmount:"9000", currentDescription:"depends on the offer" }} />);
  await worked(post);
  expect(screen.queryByText(/could be read|could not be read/)).toBeNull();
  expect(body()).toContain('"amount":"9000"');
  expect(body()).not.toContain("salaryNotes");
});

it("clears a salary whose wording was emptied", async () => {
  const post = vi.spyOn(api, "POST").mockResolvedValue(calc({ base:"15000",monthly:"15000" }));
  renderWithClient(<Harness initial={{ ...formFromCompensation(null), expectedMin: "11000", expectedDescription: "11k" }} />);
  type("Current salary breakdown", "rm15k");
  type("Expected salary", ""); // the recruiter removes it
  await worked(post);
  expect(JSON.parse(body()) as { expectedSalary: unknown }).toMatchObject({ expectedSalary: null });
});

it("says so when no figure could be read: the words go to Salary notes, unless a figure is typed", async () => {
  const post = vi.spyOn(api,"POST").mockResolvedValue(calc({ hasCurrent:false,reviewRequired:true,warnings:["Enter a basic salary."] }));
  renderWithClient(<Harness />);
  type("Current salary breakdown", "salary unknown");
  await worked(post);
  expect(screen.getByText("No figure could be read from the current salary. Type it here, or save the call: your words go to Salary notes.")).toBeTruthy();
  expect(screen.queryByText("Enter a basic salary."), "nobody has to").toBeNull();
  expect(JSON.parse(body()) as unknown).toMatchObject({ currentSalary: null, salaryNotes: "CS: salary unknown" });
  type("Current salary amount", "9000");
  expect(unread()).toBe("");
  expect(screen.queryByText(/No figure could be read/)).toBeNull();
  expect(JSON.parse(body()) as unknown).toMatchObject({ currentSalary: { amount: "9000", description: "salary unknown" } });
  expect(body()).not.toContain("salaryNotes");
  type("Expected salary", "negotiable");
  await worked(post, 2);
  expect([unread(), JSON.parse(body()) as unknown]).toMatchObject(["expected", { expectedSalary: null, salaryNotes: "ES: negotiable" }]);
  type("Expected salary from", "11000");
  expect([unread(), JSON.parse(body()) as unknown]).toMatchObject(["", { expectedSalary: { min: "11000", description: "negotiable" } }]);
  expect(body()).not.toContain("salaryNotes");
});

it("keeps the figures as they stand when the calculation fails, and says the call can be saved", async () => {
  vi.spyOn(api,"POST").mockResolvedValue(failure("SERVICE_UNAVAILABLE","Could not calculate.",undefined,503));
  renderWithClient(<Harness initial={{...formFromCompensation(null),currentAmount:"9000",expectedMin:"11000",calculationPending:true}} />);
  expect(await screen.findByText("Could not calculate.", {}, { timeout: 3000 })).toBeTruthy();
  expect(screen.getByText("You can still save the call: what you typed is kept.")).toBeTruthy();
  expect(JSON.parse(body()) as unknown).toMatchObject({ currentSalary: { amount: "9000" }, expectedSalary: { min: "11000" } });
  type("Current salary breakdown", "9.5k");
  expect(screen.queryByText("Could not calculate."), "a failure for other wording is not shown").toBeNull();
});

it.each(["+10%", "10pct", "10 per cent", "10% plus bonus"])("works expected pay out again from a current figure changed by hand for %s", async (expected) => {
  const post = vi.spyOn(api,"POST").mockResolvedValueOnce(calc({base:"10000",monthly:"10000",expectedMin:"11000"}))
    .mockResolvedValue(calc({base:"12000",monthly:"12000",expectedMin:"13200"}));
  renderWithClient(<Harness />);
  type("Current salary breakdown", "10k");
  type("Expected salary", expected);
  await worked(post);
  expect(unread()).toBe("");
  type("Current salary amount", "12,000");
  expect(unread()).toBe("expected to be read");
  await worked(post, 2);
  expect(sentBody(post, 1), "from the figure, not from the wording it was read from").toMatchObject({ current: "MYR 12000 per month", expected });
  expect(JSON.parse(body()) as unknown).toMatchObject({ currentSalary: { amount: "12000" }, expectedSalary: { min: "13200", description: expected } });
  type("Expected salary from", "13500"); // typed over by hand: it stays, also when the current wording is typed again
  type("Current salary breakdown", "10.5k");
  await worked(post, 3);
  expect(JSON.parse(body()) as unknown).toMatchObject({ currentSalary: { amount: "12000", description: "10.5k" }, expectedSalary: { min: "13500" } });
});

it("shows a rate with cents as the profile and CV do: 12.50, not 12.5 (final review of 1.136.1)", async () => {
  const post = vi.spyOn(api,"POST").mockResolvedValue(calc({ base:"12.50", monthly:"12.50", expectedMin:"15.50", currentCurrency:"SGD", expectedCurrency:"SGD", currentPeriod:"hour", expectedPeriod:"hour" }));
  renderWithClient(<Harness />);
  type("Current salary breakdown", "SGD 12.50/hr");
  type("Expected salary", "SGD 15.50/hr");
  await worked(post);
  expect(screen.getByText("Per hour")).toBeTruthy();
  expect(screen.getByText("Expected per hour")).toBeTruthy();
  expect(screen.getByRole<HTMLInputElement>("textbox",{name:"Current salary amount"}).value).toBe("12.50");
  expect(screen.getByRole<HTMLInputElement>("textbox",{name:"Expected salary from"}).value).toBe("15.50");
});

it("brought back after a reload with the figures still being checked: a figure changed by hand is not put over (1.145.0)", async () => {
  const post = vi.spyOn(api,"POST").mockResolvedValue(calc({ base:"5000", monthly:"5000", currentCurrency:"MYR", reviewRequired:true,
    expectedMin:"6000", expectedMax:"6000", expectedCurrency:"MYR" }));
  // Read with points to check; Expected min then corrected by hand, the current still to check: then the page reloaded.
  renderWithClient(<Harness initial={{ ...formFromCompensation(null), currentDescription:"currently 5k", expectedDescription:"expects 20% more",
    currentAmount:"5000", expectedMin:"6500", expectedMax:"6500", calculationPending:true, currentNeedsReview:true, expectedNeedsReview:false }} />);
  await worked(post);
  expect(body(), "the hand-typed expected figure stays").toContain('"min":"6500"');
  expect(body()).toContain('"amount":"5000"');
});

it("lets Salary notes grow with what is in them, two rows at least (1.212.2)", () => {
  renderWithClient(<Harness initial={{ ...formFromCompensation(null), salaryNotes: "CS: RM 8,200 basic\nRM 500 car allowance\nES: RM 9,500" }} />);
  const notes = screen.getByLabelText<HTMLTextAreaElement>("Salary notes");
  expect(notes.rows).toBe(2);
  expect(notes.closest(".call-box")?.getAttribute("data-text"), "the copy that gives it its height").toBe(notes.value);
});
