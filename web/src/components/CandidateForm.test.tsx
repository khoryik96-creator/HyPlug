import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { failure, invalidField, ok, renderWithClient, sentBody, testCandidate, testFieldSettings } from "../test-utils";
import { CandidateForm } from "./CandidateForm";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const change = (label: string, value: string) => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
};
const save = () => {
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
};

describe("candidate form", () => {
  it("saves with the version it was opened with, so a newer save by someone else is a conflict", async () => {
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok(testCandidate({ version: 4 })));
    const onDone = vi.fn();
    const { rerender } = renderWithClient(<CandidateForm candidate={testCandidate({ version: 3 })} onDone={onDone} />);
    // Meanwhile someone else saved a phone number; a background refresh brings version 4.
    rerender(<CandidateForm candidate={testCandidate({ version: 4, phone: "+60123456789" })} onDone={onDone} />);
    change("Current title", "Senior Accountant");
    change("LinkedIn profile", " linkedin.com/in/siti-aisyah ");
    save();
    await waitFor(() => { expect(onDone).toHaveBeenCalled(); });
    // Version 3 makes the API answer CONFLICT_STALE_VERSION instead of wiping their phone number.
    expect(sentBody(patch)).toMatchObject({ version: 3, currentTitle: "Senior Accountant", linkedinUrl: "linkedin.com/in/siti-aisyah" });
  });

  it("saves over a change made meanwhile to other fields, keeping both; refuses a clash (1.176.4)", async () => {
    const opened = testCandidate({ version: 3, phone: null, currentTitle: null });
    // The AI read a CV into the profile meanwhile: a job title, nothing this form changed.
    const latest = { ...opened, version: 4, currentTitle: "Finance Manager" };
    const patch = vi.spyOn(api, "PATCH")
      .mockResolvedValueOnce(failure("CONFLICT_STALE_VERSION", "Changed meanwhile.", undefined, 409))
      .mockResolvedValueOnce(ok({ ...latest, version: 5, phone: "+60123456789" }));
    vi.spyOn(api, "GET").mockImplementation(((path: string) => (path === "/v1/candidates/{candidateId}" ? Promise.resolve(ok(latest))
      : Promise.reject(new Error(`not asked for here: ${path}`)))) as never);
    const onDone = vi.fn();
    renderWithClient(<CandidateForm candidate={opened} onDone={onDone} />);
    change("Phone", "+60123456789");
    save();
    await waitFor(() => { expect(onDone).toHaveBeenCalled(); });
    const again = sentBody(patch, 1) as { version: number; phone: string; currentTitle: string };
    expect([again.version, again.phone, again.currentTitle], "the newest version, the AI's title and this form's phone").toEqual([4, "+60123456789", "Finance Manager"]);

    patch.mockReset().mockResolvedValue(failure("CONFLICT_STALE_VERSION", "Changed meanwhile.", undefined, 409));
    cleanup();
    renderWithClient(<CandidateForm candidate={opened} onDone={vi.fn()} />);
    change("Current title", "Accountant"); // the AI changed this one too
    save();
    expect(await screen.findByRole("button", { name: /Reload their version/ }), "a real clash is shown").toBeTruthy();
    expect(patch).toHaveBeenCalledTimes(1);
  });

  it("waits to save while the AI reads a CV into the profile (1.176.2)", () => {
    const { rerender } = renderWithClient(<CandidateForm candidate={testCandidate()} onDone={vi.fn()} filling />);
    expect(screen.getByRole("button", { name: "Save" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByText(/The AI is reading a CV into this profile now/)).toBeTruthy();
    rerender(<CandidateForm candidate={testCandidate()} onDone={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Save" }).hasAttribute("disabled")).toBe(false);
  });

  it("names the candidate who already has the email, with a link", async () => {
    vi.spyOn(api, "PATCH").mockResolvedValue(failure("CANDIDATE_DUPLICATE_EMAIL", "Another candidate already has this email.",
      { existingCandidateId: "cand_9", existingCandidateName: "Siti Aishah", existingOwnerName: "Aina" }, 409));
    renderWithClient(<CandidateForm candidate={testCandidate()} onDone={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "taken@example.com" } });
    save();
    expect((await screen.findByRole("link", { name: "Siti Aishah" })).getAttribute("href")).toBe("#/candidates/cand_9");
    expect(screen.getByText(/owned by Aina/)).toBeTruthy();
  });

  it("saves an alternate email and phone, each beside its first, and an emptied one as none", async () => {
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok(testCandidate()));
    renderWithClient(<CandidateForm candidate={testCandidate({ altPhone: "+6591234567" })} onDone={vi.fn()} />);
    const labels = [...screen.getByRole("form", { name: "Edit profile" }).querySelectorAll("label")].map((l) => l.textContent);
    expect(labels.indexOf("Alternate email")).toBe(labels.findIndex((l) => l.startsWith("Email")) + 1);
    expect(labels.indexOf("Alternate phone")).toBe(labels.findIndex((l) => l.startsWith("Phone")) + 1);
    change("Alternate email", "siti.home@example.com");
    change("Alternate phone", "");
    save();
    await waitFor(() => { expect(patch).toHaveBeenCalled(); });
    expect(sentBody(patch)).toMatchObject({ altEmail: "siti.home@example.com", altPhone: null });
  });

  it("closes without saving when nothing changed", async () => {
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok(testCandidate()));
    const onDone = vi.fn();
    renderWithClient(<CandidateForm candidate={testCandidate()} onDone={onDone} />);
    save();
    await waitFor(() => { expect(onDone).toHaveBeenCalled(); });
    expect(patch).not.toHaveBeenCalled();
  });

  it("shows the API's message about the note under the note", async () => {
    vi.spyOn(api, "PATCH").mockResolvedValue(invalidField("workAuthorization.note", "maximum string length is 500"));
    renderWithClient(<CandidateForm candidate={testCandidate({ workAuthorization: { status: "local" } })} onDone={vi.fn()} />);
    change("Work authorization note", "x".repeat(600));
    save();
    const message = await screen.findByText("maximum string length is 500");
    expect(message.closest(".field")?.querySelector("label")?.textContent).toBe("Work authorization note");
    // Linked to the input, so a screen reader reads it with the field.
    const note = screen.getByLabelText("Work authorization note");
    expect(note.getAttribute("aria-invalid")).toBe("true");
    expect(note.getAttribute("aria-describedby")).toBe(message.id);
  });

  it("says a mandatory notice period or work authorization is missing under its box, not again below", async () => {
    vi.spyOn(api, "PATCH").mockResolvedValue(failure("VALIDATION_FAILED", "Some fields are invalid.",
      { fields: ["noticePeriod", "workAuthorization"].map((field) => ({ field, message: "is mandatory in your company's settings" })) }));
    renderWithClient(<CandidateForm candidate={testCandidate()} onDone={vi.fn()} />);
    change("Current title", "Senior Accountant");
    save();
    const said = await screen.findAllByText("is mandatory in your company's settings");
    expect(said.map((e) => e.closest(".field")?.querySelector("label, span")?.textContent)).toEqual(["Work authorization", "Notice period"]);
    expect(screen.getByRole("alert").textContent).not.toContain("noticePeriod");
  });

  it("lists messages that no field shows, so a failed save is never silent", async () => {
    vi.spyOn(api, "PATCH").mockResolvedValue(invalidField("body", "The request body could not be read."));
    renderWithClient(<CandidateForm candidate={testCandidate()} onDone={vi.fn()} />);
    change("Current title", "Senior Accountant");
    save();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Some fields are invalid.");
    expect(alert.textContent).toContain("body: The request body could not be read.");
  });

  it("says when someone else saved first, with the reference, and offers their version", async () => {
    const message = "This candidate was changed by someone else. Reload it and try again.";
    vi.spyOn(api, "PATCH").mockResolvedValue(failure("CONFLICT_STALE_VERSION", message, undefined, 409));
    const onDone = vi.fn();
    renderWithClient(<CandidateForm candidate={testCandidate()} onDone={onDone} />);
    change("Current title", "Senior Accountant");
    save();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(message);
    expect(alert.textContent).toContain("req_test");
    fireEvent.click(within(alert).getByRole("button", { name: /Reload their version/ }));
    expect(onDone).toHaveBeenCalled();
  });

  it("accepts every email the API accepts, e.g. josé@example.com", async () => {
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok(testCandidate()));
    renderWithClient(<CandidateForm candidate={testCandidate({ email: "josé@example.com" })} onDone={vi.fn()} />);
    change("Current title", "Senior Accountant");
    save();
    await waitFor(() => { expect(patch).toHaveBeenCalled(); });
  });

  it("refuses a country name rather than cutting it into another country's code", async () => {
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok(testCandidate()));
    renderWithClient(<CandidateForm candidate={testCandidate()} onDone={vi.fn()} />);
    change("Nationality (2-letter code)", "China");
    save();
    expect(await screen.findByText(/Use the 2-letter country code/)).toBeTruthy();
    expect(patch).not.toHaveBeenCalled();
  });

  it("chooses work authorization, with the pass an expat holds, in one row of choices", () => {
    renderWithClient(<CandidateForm candidate={testCandidate()} onDone={vi.fn()} />);
    const group = screen.getByRole("radiogroup", { name: "Work authorization" });
    expect(within(group).getAllByRole("radio").map((r) => r.textContent)).toEqual(["Local", "PR", "RP-T", "Spouse visa", "Other pass", "Needs pass", "Not known"]);
    fireEvent.click(within(group).getByRole("radio", { name: "Spouse visa" }));
    expect(within(group).getByRole("radio", { name: "Spouse visa" }).getAttribute("aria-checked")).toBe("true");
    expect(within(group).getByRole("radio", { name: "RP-T" }).getAttribute("aria-checked")).toBe("false");
    // A radio group: one tab stop, arrows move the choice.
    const spouse = within(group).getByRole("radio", { name: "Spouse visa" });
    expect(within(group).getAllByRole("radio").filter((r) => r.tabIndex === 0)).toEqual([spouse]);
    fireEvent.keyDown(spouse, { key: "ArrowRight" });
    expect(within(group).getByRole("radio", { name: "Other pass" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.keyDown(within(group).getByRole("radio", { name: "Other pass" }), { key: "ArrowLeft" });
    expect(spouse.getAttribute("aria-checked")).toBe("true");
  });

  it("has their name, contact and job boxes only: the rest is changed on the Details tab (1.261.1)", async () => {
    const asked: string[] = [];
    vi.spyOn(api, "GET").mockImplementation(((path: string) => {
      asked.push(path);
      return Promise.resolve(path === "/v1/settings/fields" ? ok(testFieldSettings()) : ok({ favourites: { country: ["SG"] } }));
    }) as never);
    renderWithClient(<CandidateForm candidate={testCandidate({ industry: "Education", specialization: "Cybersecurity", tags: ["Relocate"], skills: ["SAP"], certifications: ["ACCA"] })} onDone={vi.fn()} />);
    const residence = screen.getByLabelText<HTMLSelectElement>("Country of residence");
    await waitFor(() => { expect(residence.querySelector("optgroup")?.label, "a favourite country is on top").toBe("★ Your favourites"); });
    expect([...residence.querySelectorAll("optgroup")[0]?.querySelectorAll("option") ?? []].map((o) => o.value)).toEqual(["SG"]);
    const form = screen.getByRole("form", { name: "Edit profile" });
    expect([...form.querySelectorAll("label, .full > span")].map((l) => l.textContent)).toEqual([
      "First name", "Last name", "Email", "Alternate email", "Phone", "Alternate phone", "LinkedIn profile", "Nationality (2-letter code)",
      "Country of residence", "Work authorization", "Notice period", "Current title", "Current company", "Location"]);
    for (const gone of ["Education", "Cybersecurity", "Relocate", "SAP", "ACCA", "JobStreet"]) expect(within(form).queryByText(gone), gone).toBeNull();
    expect(asked, "nothing read that it does not show").not.toContain("/v1/candidates/used-values");
  });

  it("never sends what it does not show, so a tag or an industry changed meanwhile stays (1.261.1)", async () => {
    const opened = testCandidate({ version: 3, phone: null, tags: ["Relocate"], skills: ["SAP"], source: "jobstreet" });
    // Meanwhile a colleague changed all seven on the Details tab.
    const latest = testCandidate({ version: 9, phone: null, tags: ["Audit"], skills: [], certifications: ["ACCA"], source: "referral", specialization: "Cybersecurity",
      industry: "Financial Services", industrySelections: { catalogueVersion: 1, ids: ["industry_banking"], primaryId: "industry_banking" } });
    const patch = vi.spyOn(api, "PATCH")
      .mockResolvedValueOnce(failure("CONFLICT_STALE_VERSION", "Changed meanwhile.", undefined, 409))
      .mockResolvedValueOnce(ok({ ...latest, version: 10, phone: "+60123456789" }));
    vi.spyOn(api, "GET").mockImplementation(((path: string) => (path === "/v1/candidates/{candidateId}" ? Promise.resolve(ok(latest))
      : Promise.reject(new Error(`not asked for here: ${path}`)))) as never);
    const onDone = vi.fn();
    renderWithClient(<CandidateForm candidate={opened} onDone={onDone} />);
    change("Phone", "+60123456789");
    save();
    await waitFor(() => { expect(onDone, "no conflict to solve").toHaveBeenCalled(); });
    const sent = [sentBody(patch, 0), sentBody(patch, 1)] as { version: number; phone: string }[];
    expect(sent.map((b) => [b.version, b.phone])).toEqual([[3, "+60123456789"], [9, "+60123456789"]]);
    for (const body of sent) {
      expect(Object.keys(body).filter((k) => ["industry", "industrySelections", "specialization", "source", "tags", "skills", "certifications"].includes(k))).toEqual([]);
    }
  });

  it("names a mandatory field it does not have, so a refused save says what is missing", async () => {
    vi.spyOn(api, "PATCH").mockResolvedValue(invalidField("industry", "is mandatory in your company's settings"));
    renderWithClient(<CandidateForm candidate={testCandidate()} onDone={vi.fn()} />);
    change("Current title", "Senior Accountant");
    save();
    expect((await screen.findByRole("alert")).textContent).toContain("industry: is mandatory in your company's settings");
  });
});
