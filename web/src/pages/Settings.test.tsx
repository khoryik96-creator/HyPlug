import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { failure, invalidField, ok, renderWithClient, sentBody, testFieldSettings, testMe } from "../test-utils";
import { ListSettings, SalarySettings, Settings } from "./Settings";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** Answers the settings page's reads: who is signed in, the policies and the field settings. */
const answerGets = () => vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
  path === "/v1/me" ? testMe(["settings:manage"]) : path === "/v1/settings/policies" ? { emailSalaryVisibility: "salary_roles" } : testFieldSettings(),
))) as never);

describe("settings", () => {
  it("deletes a call's question that comes with HyPlug, and brings back one deleted (1.128.0)", async () => {
    const settings = testFieldSettings() as unknown as Schemas["FieldSettings"];
    settings.lists.push({ name: "screening_call", label: "Screening call", kind: "open", version: "v1", hints: false, colors: false, options: [
      { key: "rfl", label: "RFL", hint: null, color: null, hidden: false, builtIn: true },
      { key: "lf", label: "LF", hint: null, color: null, hidden: false, builtIn: true }] });
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
      path === "/v1/me" ? testMe(["settings:manage"]) : path === "/v1/settings/policies" ? { emailSalaryVisibility: "salary_roles" } : settings,
    ))) as never);
    const put = vi.spyOn(api, "PUT").mockImplementation(((_: string, init: { body: { options: { key?: string; label: string; hidden: boolean }[] } }) =>
      Promise.resolve(ok({ name: "screening_call", label: "Screening call", kind: "open", version: "v2", hints: false, colors: false,
        options: [...init.body.options.map((o) => ({ key: o.key ?? "x", label: o.label, hint: null, color: null, hidden: o.hidden, builtIn: true })),
          { key: "lf", label: "LF", hint: null, color: null, hidden: true, builtIn: true, removed: true }] }))) as never);
    renderWithClient(<ListSettings />);
    const calls = await screen.findByRole("region", { name: "Screening call" });
    fireEvent.click(within(calls).getByRole("button", { name: "Delete LF" }));
    fireEvent.click(within(calls).getByRole("button", { name: "Save screening call" }));
    await waitFor(() => { expect(put).toHaveBeenCalled(); });
    expect((sentBody(put) as { options: { key?: string }[] }).options.map((o) => o.key)).toEqual(["rfl"]);
    // Kept for the calls that have it: listed under the list, to bring back.
    const back = await within(calls).findByRole("button", { name: "Bring back LF" });
    expect(within(calls).getByText(/Deleted, kept for the records that have them/)).toBeTruthy();
    expect(within(calls).queryByRole("textbox", { name: "Screening call option 2" })).toBeNull();
    fireEvent.click(back);
    expect(within(calls).getByRole<HTMLInputElement>("textbox", { name: "Screening call option 2" }).value).toBe("LF");
    expect(within(calls).queryByRole("button", { name: "Bring back LF" })).toBeNull();
  });

  it("deletes work types but adds none: job boards need their values", async () => {
    answerGets();
    renderWithClient(<ListSettings />);
    const types = await screen.findByRole("region", { name: "Work type" });
    expect(within(types).getByRole("button", { name: "Delete Contract" })).toBeTruthy();
    expect(within(types).queryByRole("button", { name: "Add" })).toBeNull();
    expect(within(types).getByText(/no new ones/)).toBeTruthy();
  });

  it("adds, reorders and hides options, then saves the list in order", async () => {
    answerGets();
    const put = vi.spyOn(api, "PUT").mockImplementation(((_: string, init: { body: { options: { key?: string; label: string; hidden: boolean }[] } }) =>
      Promise.resolve(ok({ name: "candidate_source", label: "Candidate source", kind: "open",
        options: init.body.options.map((o) => ({ key: o.key ?? "job_fair", label: o.label, hidden: o.hidden, builtIn: !!o.key })) }))) as never);
    renderWithClient(<ListSettings />);
    const sources = await screen.findByRole("region", { name: "Candidate source" });
    expect(within(sources).getByRole("button", { name: "Delete LinkedIn" })).toBeTruthy(); // those that come with HyPlug too (1.128.0)

    fireEvent.change(within(sources).getByLabelText("New candidate source option"), { target: { value: "Job fair" } });
    fireEvent.click(within(sources).getByRole("button", { name: "Add" }));
    fireEvent.click(within(sources).getByRole("button", { name: "Move Job fair up" }));
    const [, linkedIn] = within(sources).getAllByRole("checkbox");
    if (linkedIn) fireEvent.click(linkedIn); // hide LinkedIn
    fireEvent.click(within(sources).getByRole("button", { name: "Save candidate source" }));
    await waitFor(() => { expect(put).toHaveBeenCalled(); });
    const body = sentBody(put) as { options: { key?: string; label: string; hidden: boolean }[] };
    expect(body.options.map((o) => o.label)).toEqual(["JobStreet", "LinkedIn", "Referral", "Careers page", "Direct", "Job fair", "Other"]);
    expect(body.options[1]).toEqual({ key: "linkedin", label: "LinkedIn", hidden: true });
    expect(body.options[5]).toEqual({ label: "Job fair", hidden: false });
  });

  it("renames an IT skill under its old word, saying candidates get the new one", async () => {
    answerGets();
    const put = vi.spyOn(api, "PUT").mockImplementation(((_: string, init: { body: { options: { label: string }[] } }) =>
      Promise.resolve(ok({ name: "it_skill", label: "IT skills", kind: "open", hints: false, colors: false,
        options: init.body.options.map((o) => ({ key: o.label, label: o.label, hint: null, color: null, hidden: false, builtIn: false })) }))) as never);
    const { client } = renderWithClient(<ListSettings />);
    const refreshed = vi.spyOn(client, "invalidateQueries");
    const skills = await screen.findByRole("region", { name: "IT skills" });
    expect(within(skills).getByText("Renaming a word renames it on the candidates who have it. A word removed stays on the candidates who have it.")).toBeTruthy();
    expect(within(await screen.findByRole("region", { name: "Candidate source" })).queryByText(/Renaming a word/)).toBeNull();
    fireEvent.change(within(skills).getByLabelText("IT skills option 3"), { target: { value: "SAP S/4HANA" } });
    fireEvent.click(within(skills).getByRole("button", { name: "Save it skills" }));
    await waitFor(() => { expect(put).toHaveBeenCalled(); });
    expect((sentBody(put) as { options: unknown[] }).options[2]).toEqual({ key: "SAP", label: "SAP S/4HANA", hidden: false });
    expect((sentBody(put) as { version: string }).version, "the list as loaded, so a colleague's change is not undone").toBe("it_skill-v1");
    // Candidates who had it (and their versions) and everyone's favourites changed on the server.
    await waitFor(() => {
      const keys = refreshed.mock.calls.map(([f]) => JSON.stringify((f as { queryKey: unknown }).queryKey));
      expect(keys).toEqual(expect.arrayContaining(['["candidates"]', '["candidate"]', '["me","preferences"]']));
    });
  });

  it("asks before renaming a word on candidates, saying on how many", async () => {
    answerGets();
    const saved = (options: { key?: string; label: string }[]) => ok({ name: "it_skill", label: "IT skills", kind: "open", hints: false, colors: false, version: "it_skill-v2",
      options: options.map((o) => ({ key: o.label, label: o.label, hint: null, color: null, hidden: false, builtIn: false })) });
    const put = vi.spyOn(api, "PUT").mockImplementation(((_: string, init: { body: { options: { key?: string; label: string }[]; confirmRenames?: boolean } }) =>
      Promise.resolve(init.body.confirmRenames || !init.body.options.some((o) => o.key && o.key !== o.label)
        ? saved(init.body.options)
        : failure("SETTINGS_RENAME_NOT_CONFIRMED", "This save renames words on candidates: confirm it to go ahead.",
          { renamed: [{ from: "SAP", to: "SAP S/4HANA", records: 1240, favourites: 3 }] }, 409))) as never);
    renderWithClient(<ListSettings />);
    const skills = await screen.findByRole("region", { name: "IT skills" });
    fireEvent.change(within(skills).getByLabelText("IT skills option 3"), { target: { value: "SAP S/4HANA" } });
    fireEvent.click(within(skills).getByRole("button", { name: "Save it skills" }));
    const ask = await within(skills).findByRole("alertdialog", { name: "Confirm the rename" });
    expect(within(ask).getByText("Rename “SAP” to “SAP S/4HANA” on 1,240 candidates?")).toBeTruthy();
    expect(ask.textContent).toContain("and in 3 people's favourites");
    expect(screen.queryByRole("status"), "nothing saved yet").toBeNull();

    fireEvent.click(within(ask).getByRole("button", { name: "Rename on candidates" }));
    await waitFor(() => { expect(put).toHaveBeenCalledTimes(2); });
    expect(sentBody(put, 1)).toMatchObject({ confirmRenames: true, options: expect.arrayContaining([{ key: "SAP", label: "SAP S/4HANA", hidden: false }]) as unknown });
    expect(await within(skills).findByText("Saved.")).toBeTruthy();
  });

  it("changes a word in the list only, leaving candidates as they are, when asked", async () => {
    answerGets();
    const put = vi.spyOn(api, "PUT")
      .mockResolvedValueOnce(failure("SETTINGS_RENAME_NOT_CONFIRMED", "Confirm it.", { renamed: [{ from: "SAP", to: "SAP S/4HANA", records: 1, favourites: 0 }] }, 409))
      .mockResolvedValueOnce(ok({ name: "it_skill", label: "IT skills", kind: "open", hints: false, colors: false, version: "it_skill-v2", options: [] }));
    renderWithClient(<ListSettings />);
    const skills = await screen.findByRole("region", { name: "IT skills" });
    fireEvent.change(within(skills).getByLabelText("IT skills option 3"), { target: { value: "SAP S/4HANA" } });
    fireEvent.click(within(skills).getByRole("button", { name: "Save it skills" }));
    const ask = await within(skills).findByRole("alertdialog");
    expect(within(ask).getByText("Rename “SAP” to “SAP S/4HANA” on 1 candidate?")).toBeTruthy();
    fireEvent.click(within(ask).getByRole("button", { name: "Change the list only" }));
    await waitFor(() => { expect(put).toHaveBeenCalledTimes(2); });
    const body = sentBody(put, 1) as { options: unknown[]; confirmRenames?: boolean };
    expect(body.options[2], "a new word, the old one removed").toEqual({ label: "SAP S/4HANA", hidden: false });
    expect(body.confirmRenames).toBeUndefined();
  });

  it("reloads a list a colleague changed meanwhile, instead of a dead end", async () => {
    let version = 1;
    vi.spyOn(api, "GET").mockImplementation(((path: string) => {
      if (path !== "/v1/settings/fields") return Promise.resolve(ok(path === "/v1/me" ? testMe(["settings:manage"]) : { emailSalaryVisibility: "salary_roles" }));
      const fields = testFieldSettings() as { lists: { name: string; version: string; options: { key: string; label: string }[] }[] };
      return Promise.resolve(ok({ ...fields, lists: fields.lists.map((l) => (l.name !== "candidate_source" || version === 1 ? l
        : { ...l, version: "candidate_source-v2", options: [...l.options, { key: "walk_in", label: "Walk-in", hint: null, hidden: false, builtIn: false }] })) }));
    }) as never);
    const put = vi.spyOn(api, "PUT")
      .mockResolvedValueOnce(failure("CONFLICT_STALE_VERSION", "This list was changed by someone else. Reload it and try again.", undefined, 409))
      .mockResolvedValueOnce(ok({ name: "candidate_source", label: "Candidate source", kind: "open", version: "candidate_source-v3", options: [] }));
    renderWithClient(<ListSettings />);
    const sources = await screen.findByRole("region", { name: "Candidate source" });
    fireEvent.change(within(sources).getByLabelText("New candidate source option"), { target: { value: "Job fair" } });
    fireEvent.click(within(sources).getByRole("button", { name: "Add" }));
    fireEvent.click(within(sources).getByRole("button", { name: "Save candidate source" }));
    version = 2; // a colleague saved meanwhile
    fireEvent.click(await within(sources).findByRole("button", { name: "Reload the list" }));
    expect(await within(sources).findByDisplayValue("Walk-in")).toBeTruthy();
    expect(within(sources).queryByDisplayValue("Job fair"), "the list as it is now").toBeNull();
    expect(within(sources).queryByRole("alert")).toBeNull();
    fireEvent.click(within(sources).getByRole("button", { name: "Save candidate source" }));
    await waitFor(() => { expect(put).toHaveBeenCalledTimes(2); });
    expect((sentBody(put, 1) as { version: string }).version, "based on the list reloaded").toBe("candidate_source-v2");
  });

  it("edits the company benefits template: items with what to write for each", async () => {
    answerGets();
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok({ name: "company_benefits", label: "Company benefits", kind: "open", hints: true, options: [] }));
    renderWithClient(<ListSettings />);
    fireEvent.click(await screen.findByText("Company benefits template", { selector: "summary" }));
    const benefits = await screen.findByRole("region", { name: "Company benefits" });
    expect(within(benefits).getByLabelText<HTMLInputElement>("Hint for Annual leave").value).toBe("If it grows with service or grade, give the detail");
    expect(within(screen.getByRole("region", { name: "Candidate source" })).queryByLabelText(/Hint/)).toBeNull();

    fireEvent.change(within(benefits).getByLabelText("Hint for Dental & optical"), { target: { value: "Yearly limit" } });
    fireEvent.change(within(benefits).getByLabelText("New company benefits option"), { target: { value: "Car allowance" } });
    fireEvent.change(within(benefits).getByLabelText("Hint for the new company benefits item"), { target: { value: "Amount, from which grade" } });
    fireEvent.click(within(benefits).getByRole("button", { name: "Add" }));
    fireEvent.click(within(benefits).getByRole("button", { name: "Save company benefits" }));
    await waitFor(() => { expect(put).toHaveBeenCalled(); });
    const body = sentBody(put) as { options: { key?: string; label: string; hint: string }[] };
    expect(body.options[1]).toEqual({ key: "dental_optical", label: "Dental & optical", hidden: false, hint: "Yearly limit" });
    expect(body.options.at(-1)).toEqual({ label: "Car allowance", hidden: false, hint: "Amount, from which grade" });
  });

  it("renames the agency, showing how formatted CVs will be named", async () => {
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/me"
      ? { user: { id: "usr_1", email: "o@x.my", name: "Owner" }, tenant: { id: "tnt_1", name: "Demo Recruitment", careersSlug: "demo" }, role: "owner", permissions: [] }
      : testFieldSettings()))) as never);
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok({ id: "tnt_1", name: "Hyppies", careersSlug: "demo" }));
    renderWithClient(<Settings />);
    const agency = await screen.findByRole("region", { name: "Agency" });
    const input = await within(agency).findByDisplayValue("Demo Recruitment");
    expect(agency.textContent).toContain("Demo Recruitment CV - Siti Aisyah.docx");
    fireEvent.change(input, { target: { value: "Hyppies" } });
    expect(agency.textContent).toContain("“Hyppies CV - Siti Aisyah.docx”");
    fireEvent.click(within(agency).getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(put).toHaveBeenCalled(); });
    expect(sentBody(put)).toEqual({ name: "Hyppies" });
  });

  it("adds a notice period as a number and unit", async () => {
    answerGets();
    const put = vi.spyOn(api, "PUT").mockResolvedValue(invalidField("options[4].key", "a number of days, weeks or months"));
    renderWithClient(<ListSettings />);
    const notice = await screen.findByRole("region", { name: "Notice period" });
    fireEvent.change(within(notice).getByLabelText("Number"), { target: { value: "6" } });
    fireEvent.click(within(notice).getByRole("button", { name: "Add" }));
    expect(within(notice).getByDisplayValue("6 months")).toBeTruthy();
    fireEvent.click(within(notice).getByRole("button", { name: "Save notice period" }));
    await waitFor(() => { expect(put).toHaveBeenCalled(); });
    expect((sentBody(put) as { options: { key: string }[] }).options.at(-1)?.key).toBe("6_month");
    expect(await within(notice).findByText("a number of days, weeks or months")).toBeTruthy();
  });

  it("chooses mandatory fields; the app's own stay on", async () => {
    const fields = { ...(testFieldSettings() as object), mandatory: [
      { form: "candidate", field: "firstName", label: "First name", mandatory: true, alwaysRequired: true },
      { form: "candidate", field: "email", label: "Email", mandatory: false, alwaysRequired: false },
      { form: "job", field: "location", label: "Location", mandatory: false, alwaysRequired: false },
    ] };
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/me" ? testMe([]) : fields))) as never);
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok(testFieldSettings()));
    renderWithClient(<Settings />);
    const panel = await screen.findByRole("region", { name: "Mandatory fields" });
    expect(within(panel).getByRole<HTMLInputElement>("checkbox", { name: /First name/ }).disabled).toBe(true);
    fireEvent.click(within(panel).getByRole("checkbox", { name: "Email" }));
    fireEvent.click(within(panel).getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(put).toHaveBeenCalled(); });
    expect(sentBody(put)).toEqual({ fields: [
      { form: "candidate", field: "firstName", mandatory: true },
      { form: "candidate", field: "email", mandatory: true },
      { form: "job", field: "location", mandatory: false },
    ] });
  });

  it("chooses mandatory fields for contacts and companies too", async () => {
    const fields = { ...(testFieldSettings() as object), mandatory: [
      { form: "candidate", field: "email", label: "Email", mandatory: false, alwaysRequired: false },
      { form: "contact", field: "firstName", label: "First name", mandatory: true, alwaysRequired: true },
      { form: "contact", field: "mobile", label: "Mobile", mandatory: false, alwaysRequired: false },
      { form: "company", field: "website", label: "Website", mandatory: false, alwaysRequired: false },
    ] };
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/me" ? testMe([]) : fields))) as never);
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok(testFieldSettings()));
    renderWithClient(<Settings />);
    const panel = await screen.findByRole("region", { name: "Mandatory fields" });
    const contacts = within(panel).getByRole("group", { name: "Contacts" });
    const companies = within(panel).getByRole("group", { name: "Companies" });
    expect(within(contacts).getByRole<HTMLInputElement>("checkbox", { name: /First name/ }).disabled).toBe(true);
    fireEvent.click(within(contacts).getByRole("checkbox", { name: "Mobile" }));
    fireEvent.click(within(companies).getByRole("checkbox", { name: "Website" }));
    fireEvent.click(within(panel).getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(put).toHaveBeenCalled(); });
    expect(sentBody(put)).toEqual({ fields: [
      { form: "candidate", field: "email", mandatory: false },
      { form: "contact", field: "firstName", mandatory: true },
      { form: "contact", field: "mobile", mandatory: true },
      { form: "company", field: "website", mandatory: true },
    ] });
  });

  it("chooses who sees emails that show salary", async () => {
    answerGets();
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok({ emailSalaryVisibility: "everyone" }));
    renderWithClient(<SalarySettings />);
    const choice = await screen.findByLabelText<HTMLSelectElement>("Who sees emails that show salary");
    expect(choice.value).toBe("salary_roles");
    fireEvent.change(choice, { target: { value: "everyone" } });
    await waitFor(() => { expect(put).toHaveBeenCalled(); });
    expect(put.mock.calls[0]?.[0]).toBe("/v1/settings/policies");
    expect(sentBody(put)).toEqual({ emailSalaryVisibility: "everyone" });
    expect(await screen.findByText(/Saved: emails sent from now on follow it/)).toBeTruthy();
  });

  it("chooses the work status new candidates start with, keeping who sees salary in emails as it is now", async () => {
    const get = answerGets();
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok({ emailSalaryVisibility: "salary_roles", newCandidateAvailability: "looking" }));
    renderWithClient(<Settings />);
    const part = await screen.findByRole("region", { name: "New candidates" });
    const group = await within(part).findByRole("radiogroup", { name: "Work status new candidates start with" });
    expect(within(group).getByRole("radio", { name: "Unknown" }).getAttribute("aria-checked")).toBe("true"); // none until chosen
    expect(within(part).getByText(/already in HyPlug keep theirs/)).toBeTruthy();
    get.mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/settings/policies" // another admin changed it meanwhile
      ? { emailSalaryVisibility: "everyone", newCandidateAvailability: null } : path === "/v1/me" ? testMe(["settings:manage"]) : testFieldSettings()))) as never);
    fireEvent.click(within(group).getByRole("radio", { name: "Looking out" }));
    await waitFor(() => { expect(put).toHaveBeenCalled(); });
    expect(put.mock.calls[0]?.[0]).toBe("/v1/settings/policies");
    expect(sentBody(put)).toEqual({ emailSalaryVisibility: "everyone", newCandidateAvailability: "looking" }); // not put back
    expect(await within(part).findByText("Saved: new candidates start as Looking out.")).toBeTruthy();
    expect(within(group).getByRole("radio", { name: "Looking out" }).getAttribute("aria-checked")).toBe("true");
  });
});
