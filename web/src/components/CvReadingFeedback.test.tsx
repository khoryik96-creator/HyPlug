import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { ok, renderWithClient, sentBody, testCandidate, testFieldSettings } from "../test-utils";
import { CvReview } from "./CvReview";
import { pickedOnProfile, sameReading, suggestions } from "./cvSuggestions";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

// Every name and number here is invented.
const s = (value: string, quote = value) => ({ value, quote });

/** The rules read the home phone, the AI the mobile: read two ways. */
const profile: Schemas["ParsedProfile"] = {
  parser: "rules@16+ai-history+ai-contacts",
  fullName: s("Farid Hassan", "FARID HASSAN"),
  email: s("farid@example.com"),
  phone: s("+60 3-2123 4567"),
  linkedinUrl: null, location: s("Kuala Lumpur"), nationality: null, residenceCountry: null, industry: null, noticePeriod: null,
  skills: [],
  experience: [{ title: s("Accounts Executive"), company: s("Maju Foods Bhd"), dates: s("2019 - Present"), startDate: "2019", endDate: null, current: true }],
  education: [],
  dropped: 0,
  readTwoWays: [{ field: "phone", other: s("+60 12-345 6789") }],
};

function serve(doc: Partial<Schemas["Document"]> = {}) {
  return vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(path === "/v1/settings/fields"
    ? ok(testFieldSettings()) : ok({ id: "doc_1", parsedProfile: profile, readWrong: false, ...doc }))) as never);
}

const history = [{ title: "Accounts Executive", company: "Maju Foods Bhd", startDate: "2019", endDate: null, current: true, description: null }];

describe("a detail read two ways", () => {
  it("is offered amber with both readings, even when the profile has one of them", () => {
    const rows = suggestions(profile, testCandidate({ phone: "+60321234567", location: "Kuala Lumpur" }));
    const phone = rows.find((r) => r.key === "phone");
    expect(phone).toMatchObject({ value: "+60 3-2123 4567", other: { value: "+60 12-345 6789" }, checked: false });
    expect(pickedOnProfile(rows).size, "the profile has the rules' reading").toBe(0);
    expect(pickedOnProfile(suggestions(profile, testCandidate({ phone: "+60123456789" }))).has("phone"), "the AI's is on the profile").toBe(true);
    expect(sameReading("phone", "012-345 6789", "+60 12-345 6789")).toBe(true);
    expect(sameReading("phone", "+60 12-345 6780", "+60 12-345 6789")).toBe(false);
    expect(sameReading("name", "Hassan, Farid", "FARID HASSAN")).toBe(true);
  });

  it("saves the reading the recruiter picks, and tells the server what they unticked", async () => {
    serve();
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok(testCandidate({ version: 4 })));
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "doc_1" }));
    const onDone = vi.fn();
    const candidate = testCandidate({ phone: null, location: null, email: "farid@example.com", fullName: "Farid Hassan",
      firstName: "Farid", lastName: "Hassan", currentTitle: "Accounts Executive", currentCompany: "Maju Foods Bhd", experience: history, version: 3 });
    renderWithClient(<CvReview documentId="doc_1" candidate={candidate} onDone={onDone} />);

    const card = await screen.findByRole("group", { name: "Phone: read two ways" });
    expect(within(card).getByText("Read two ways: check")).toBeTruthy();
    expect(card.className).toContain("two-ways");
    expect(within(card).getByText("+60 3-2123 4567")).toBeTruthy();
    expect(within(card).getByText("+60 12-345 6789")).toBeTruthy();
    fireEvent.click(within(card).getByRole("radio", { name: /read by the AI/ }));
    expect(within(card).getByLabelText<HTMLInputElement>("Use Phone").checked).toBe(true);
    fireEvent.click(screen.getByLabelText("Use Location")); // ticked for them; unticked
    fireEvent.click(screen.getByRole("button", { name: "Use ticked details" }));

    await waitFor(() => { expect(onDone).toHaveBeenCalled(); });
    expect(sentBody(patch)).toMatchObject({ version: 3, phone: "+60 12-345 6789", location: null });
    expect(post).toHaveBeenCalledWith("/v1/documents/{documentId}/reading-feedback", { params: { path: { documentId: "doc_1" } }, body: { unticked: ["location"] } });
  });

  it("sends no feedback when nothing ticked for them was unticked", async () => {
    serve();
    vi.spyOn(api, "PATCH").mockResolvedValue(ok(testCandidate({ version: 4 })));
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "doc_1" }));
    const onDone = vi.fn();
    renderWithClient(<CvReview documentId="doc_1" candidate={testCandidate({ phone: null, location: null, experience: history })} onDone={onDone} />);
    fireEvent.click(await screen.findByRole("button", { name: "Use ticked details" }));
    await waitFor(() => { expect(onDone).toHaveBeenCalled(); });
    expect(post).not.toHaveBeenCalled();
  });
});

describe("This was read wrong", () => {
  it("flags the CV's reading, and Undo takes the flag off", async () => {
    serve();
    const post = vi.spyOn(api, "POST").mockResolvedValueOnce(ok({ id: "doc_1", readWrong: true })).mockResolvedValueOnce(ok({ id: "doc_1", readWrong: false }));
    renderWithClient(<CvReview documentId="doc_1" candidate={testCandidate({ experience: history })} onDone={vi.fn()} canFlag />);
    fireEvent.click(await screen.findByRole("button", { name: "This was read wrong" }));
    expect(await screen.findByText(/Flagged as read wrong/)).toBeTruthy();
    expect(sentBody(post)).toEqual({ readWrong: true });
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByRole("button", { name: "This was read wrong" })).toBeTruthy();
    expect(sentBody(post, 1)).toEqual({ readWrong: false });
  });

  it("is offered only to those who may read CVs again", async () => {
    serve({ readWrong: true });
    renderWithClient(<CvReview documentId="doc_1" candidate={testCandidate({ experience: history })} onDone={vi.fn()} />);
    expect(await screen.findByRole("button", { name: "Use ticked details" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "This was read wrong" })).toBeNull();
    expect(screen.queryByText(/Flagged as read wrong/)).toBeNull();
  });
});
