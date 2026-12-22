// A candidate typed in when LinkedIn could not give their profile: opened
// from the import box or by its address, saved as any other candidate.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Permission } from "../../api/client";
import * as companion from "../../companion";
import { failure, ok, RECRUITER, renderWithClient, sentBody, testCandidate, testFieldSettings, testMe } from "../../test-utils";
import { CvImports } from "../CvImports";
import { CandidateByHandAddress } from "./CandidateByHandAddress";

// jsdom has no dialogs of its own.
if (typeof HTMLDialogElement.prototype.showModal !== "function") {
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value(this: HTMLDialogElement) { this.open = true; } });
  Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value(this: HTMLDialogElement) { this.open = false; } });
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  window.location.hash = "";
});

const page = "https://www.linkedin.com/in/dana-lim-4b7a2191";
const dana = testCandidate({ id: "cand_dana", firstName: "Dana", lastName: "Lim", fullName: "Dana Lim", linkedinUrl: page });

function serve(permissions: Permission[] = [...RECRUITER, "intake:create"], mandatory: string[] = []) {
  return vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/settings/fields" ? testFieldSettings(mandatory.map((field) => ({ form: "candidate" as const, field })))
      : path === "/v1/me" ? testMe(permissions) : { items: [], nextCursor: null },
  ))) as never);
}
const companionIs = (version: string | null, ready = true) => vi.spyOn(companion, "useCompanion").mockReturnValue({ ready, version });
const paste = () => { fireEvent.change(screen.getByRole("textbox", { name: "LinkedIn profile link" }), { target: { value: "my.linkedin.com/in/dana-lim-4b7a2191/?trk=x" } }); };
const form = () => screen.findByRole("form", { name: "Add a candidate by hand" });
const value = (label: string) => within(screen.getByRole("form", { name: "Add a candidate by hand" })).getByLabelText<HTMLInputElement>(label).value;
const type = (label: string, text: string) => {
  fireEvent.change(within(screen.getByRole("form", { name: "Add a candidate by hand" })).getByLabelText(label), { target: { value: text } });
};
const add = () => { fireEvent.click(screen.getByRole("button", { name: "Add candidate" })); };
/** The import box after LinkedIn failed to give the PDF, and the form its message opens. */
async function openAfterFailure() {
  paste();
  fireEvent.click(screen.getByRole("button", { name: /Get PDF/ }));
  fireEvent.click(await screen.findByRole("button", { name: "Add them by hand" }));
  return form();
}

describe("a candidate added by hand from the import box", () => {
  it("opens when LinkedIn could not give the PDF, with their link and name in it, and then their page", async () => {
    serve();
    companionIs("1.20.0");
    vi.spyOn(companion, "companionCall").mockRejectedValue(new Error("LinkedIn did not finish loading. Check again."));
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(dana));
    renderWithClient(<CvImports />);
    await openAfterFailure();
    expect([value("First name"), value("Last name"), value("LinkedIn profile")]).toEqual(["Dana", "Lim", page]);
    expect(screen.getByRole("button", { name: "LinkedIn", pressed: true, hidden: false }), "the source is chosen").toBeTruthy();
    type("Current title", "Finance Manager");
    type("Current company", "Contoh Logistik");
    add();
    await waitFor(() => { expect(window.location.hash).toBe("#/candidates/cand_dana"); });
    expect(post.mock.calls[0]?.[0]).toBe("/v1/candidates");
    expect(sentBody(post), "only what was filled in").toEqual({ firstName: "Dana", lastName: "Lim", linkedinUrl: page, source: "linkedin",
      currentTitle: "Finance Manager", currentCompany: "Contoh Logistik", joinExisting: false });
  });

  it("names someone already in HyPlug with a link to them, and keeps what was typed", async () => {
    serve();
    companionIs(null, false);
    vi.spyOn(api, "POST").mockResolvedValue(failure("CANDIDATE_DUPLICATE_PHONE", "Another candidate already has this phone number.",
      { existingCandidateId: "cand_mei", existingCandidateName: "Mei Tan", existingOwnerName: "Aina" }, 409));
    renderWithClient(<CvImports />);
    paste();
    fireEvent.click(await screen.findByRole("button", { name: "Add them by hand" }));
    await form();
    type("Phone", "+60 12 555 0101");
    add();
    const link = await screen.findByRole("link", { name: /Open Mei Tan/ });
    expect(link.getAttribute("href")).toBe("#/candidates/cand_mei");
    expect(link.getAttribute("target"), "in another tab, so nothing typed is lost").toBe("_blank");
    expect(link.closest(".dup-ask")?.textContent).toContain("Mei Tan (owned by Aina) is in HyPlug already, with the same phone number.");
    expect(document.querySelectorAll(".error"), "said once").toHaveLength(0);
    expect([value("First name"), value("Phone")]).toEqual(["Dana", "+60 12 555 0101"]);
  });

  it("someone they may not see: said without a name", async () => {
    serve();
    companionIs(null, false);
    vi.spyOn(api, "POST").mockResolvedValue(failure("CANDIDATE_DUPLICATE_LINKEDIN", "Another candidate already has this LinkedIn profile.", {}, 409));
    renderWithClient(<CvImports />);
    paste();
    fireEvent.click(await screen.findByRole("button", { name: "Add them by hand" }));
    await form();
    add();
    expect((await screen.findByText("Another candidate already has this LinkedIn profile.")).closest("[role=alert]")).toBeTruthy();
  });

  it("asks for what Settings makes mandatory too, and shows what is missing beside its box", async () => {
    serve(undefined, ["nationality", "noticePeriod", "email"]);
    companionIs(null, false);
    const post = vi.spyOn(api, "POST").mockResolvedValue(failure("VALIDATION_FAILED", "Some fields are invalid.", { fields: [{ field: "email", message: "is required" }] }));
    renderWithClient(<CvImports />);
    paste();
    fireEvent.click(await screen.findByRole("button", { name: "Add them by hand" }));
    await form();
    expect(await screen.findByLabelText("Notice period *")).toBeTruthy();
    expect(screen.queryByLabelText("Country of residence"), "not mandatory: not asked").toBeNull();
    type("First name", " ");
    add();
    expect(await screen.findByText("Type their first name.")).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
    type("First name", "Dana");
    type("Nationality (2-letter code) *", "my");
    fireEvent.change(screen.getByLabelText("Notice period *"), { target: { value: "1_month" } });
    add();
    expect((await screen.findByText("is required")).closest(".field")?.querySelector("label")?.textContent).toBe("Email *");
    expect(sentBody(post)).toMatchObject({ nationality: "MY", noticePeriod: { value: 1, unit: "month" } });
  });

  it("a role that may not read Settings: a save says what is missing, and its box comes with the reason under it", async () => {
    const get = serve();
    const answers = get.getMockImplementation();
    get.mockImplementation(((path: string) => (path === "/v1/settings/fields"
      ? Promise.resolve(failure("FORBIDDEN", "You do not have permission to do this.", {}, 403)) : (answers as (p: string) => unknown)(path))) as never);
    companionIs(null, false);
    const said = "is mandatory in your company's settings";
    const post = vi.spyOn(api, "POST").mockResolvedValueOnce(failure("VALIDATION_FAILED", "Some fields are invalid.",
      { fields: ["residenceCountry", "workAuthorization", "noticePeriod", "industry"].map((field) => ({ field, message: said })) }));
    renderWithClient(<CvImports />);
    paste();
    fireEvent.click(await screen.findByRole("button", { name: "Add them by hand" }));
    await form();
    expect(screen.queryByLabelText("Notice period")).toBeNull();
    add();
    expect((await screen.findAllByText(said)).map((e) => e.closest(".field")?.querySelector("label, span")?.textContent))
      .toEqual(["Country of residence", "Work authorization", "Notice period"]);
    expect(screen.getByText(`Industry ${said}`)).toBeTruthy();
    expect(document.querySelector(".error li"), "each said once, in words").toBeNull();
    fireEvent.change(screen.getByLabelText("Notice period"), { target: { value: "1_month" } });
    fireEvent.click(screen.getByRole("radio", { name: "Local" }));
    post.mockResolvedValue(ok(dana));
    add();
    await waitFor(() => { expect(window.location.hash).toBe("#/candidates/cand_dana"); });
    expect(post.mock.lastCall?.[1]).toMatchObject({ body: { noticePeriod: { value: 1, unit: "month" }, workAuthorization: { status: "local" } } });
  });

  it("while LinkedIn is slow: the PDF is stopped, and a late one adds no file", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    serve();
    companionIs("1.20.0");
    let late: (r: unknown) => void = () => undefined;
    const call = vi.spyOn(companion, "companionCall").mockImplementation(((action: string) => (action === "profilePdf"
      ? new Promise((resolve) => { late = resolve; }) : Promise.resolve({}))));
    renderWithClient(<CvImports />);
    paste();
    fireEvent.click(screen.getByRole("button", { name: /Get PDF/ }));
    await screen.findByText(/LinkedIn is saving their profile/);
    await vi.advanceTimersByTimeAsync(10_500);
    expect((await screen.findByText(/LinkedIn is still at it/)).closest("p")?.textContent).toContain("You can wait, or add them by hand: their link is kept.");
    expect(screen.getAllByRole("button", { name: "Stop" }), "one message, one Stop").toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Add them by hand" }));
    await form();
    expect(call.mock.calls.map((c) => c[0])).toEqual(["profilePdf", "cancel"]);
    type("Current title", "Finance Manager");
    late({ url: page, name: "Dana Lim", file_name: "LinkedIn - Dana Lim.pdf", pdf: btoa("%PDF") });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(screen.queryByRole("list", { name: "Files to import" })).toBeNull();
    expect(value("Current title")).toBe("Finance Manager");
  });

  it("with CVs waiting to import: says they are added, and leaves the CVs where they are", async () => {
    serve();
    companionIs(null, false);
    vi.spyOn(api, "POST").mockResolvedValue(ok(dana));
    renderWithClient(<CvImports initialFiles={[new File(["%PDF an invented CV"], "Arif Rahman.pdf", { type: "application/pdf" })]} />);
    paste();
    fireEvent.click(await screen.findByRole("button", { name: "Add them by hand" }));
    await form();
    add();
    expect((await screen.findByRole("link", { name: "Open their page" })).getAttribute("href")).toBe("#/candidates/cand_dana");
    expect(window.location.hash).toBe("");
    expect(screen.getByRole("list", { name: "Files to import" }).textContent).toContain("Arif Rahman.pdf");
    expect(screen.queryByRole("form", { name: "Add a candidate by hand" })).toBeNull();
  });

  it("a role that imports CVs but may not add candidates: waits or stops while it is slow, then is told who can allow it", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    serve(["candidates:read", "intake:create"]);
    companionIs("1.20.0");
    let fail: (e: Error) => void = () => undefined;
    vi.spyOn(companion, "companionCall").mockImplementation(() => new Promise((_, reject) => { fail = reject; }));
    renderWithClient(<CvImports />);
    paste();
    fireEvent.click(screen.getByRole("button", { name: /Get PDF/ }));
    await vi.advanceTimersByTimeAsync(10_500);
    expect((await screen.findByText(/LinkedIn is still at it/)).closest("p")?.textContent, "their import goes on").toMatch(/You can wait, or stop it\.$/);
    expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy();
    fail(new Error("LinkedIn did not finish loading. Check again."));
    expect((await screen.findByText("LinkedIn did not give us their profile just now.")).closest("p")?.textContent)
      .toContain("Your role can't add candidates by hand. An admin can allow it in Settings › Roles & access (Add candidates).");
    expect(screen.queryByRole("button", { name: "Add them by hand" })).toBeNull();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });
});

describe("the form opened by its address", () => {
  const at = (hash: string) => { window.history.replaceState(null, "", hash); };

  it("has the profile's link and name in it; closed, the address no longer opens it", async () => {
    serve();
    at(`#/candidates?owner=me&add=hand&linkedin=${encodeURIComponent("https://my.linkedin.com/in/arif-rahman/")}`);
    renderWithClient(<CandidateByHandAddress />);
    await form();
    expect([value("First name"), value("Last name"), value("LinkedIn profile")]).toEqual(["Arif", "Rahman", "https://www.linkedin.com/in/arif-rahman"]);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("form", { name: "Add a candidate by hand" })).toBeNull();
    expect(window.location.hash, "the rest of the address stays").toBe("#/candidates?owner=me");
  });

  it("takes only a linkedin.com/in link, and shows it as text, never as a link", async () => {
    serve();
    for (const bad of ["https://evil.example.com/in/dana-lim", "javascript:alert(1)//linkedin.com/in/x", "https://www.linkedin.com.evil.example/in/dana-lim", "https://www.linkedin.com/company/contoh"]) {
      at(`#/candidates?add=hand&linkedin=${encodeURIComponent(bad)}`);
      renderWithClient(<CandidateByHandAddress />);
      await form();
      expect(value("LinkedIn profile"), bad).toBe("");
      expect(document.querySelector("a[href*='evil'], a[href^='javascript']")).toBeNull();
      cleanup();
    }
  });

  it("does not open without add=hand; saved, their page opens and going back does not open the form again", async () => {
    serve();
    at("#/candidates?q=dana");
    renderWithClient(<CandidateByHandAddress />);
    expect(screen.queryByRole("form")).toBeNull();
    cleanup();
    vi.spyOn(api, "POST").mockResolvedValue(ok(dana));
    const replaced = vi.spyOn(window.history, "replaceState");
    at(`#/candidates?add=hand&linkedin=${encodeURIComponent(page)}`);
    renderWithClient(<CandidateByHandAddress />);
    await form();
    add();
    await waitFor(() => { expect(window.location.hash).toBe("#/candidates/cand_dana"); });
    expect(replaced.mock.lastCall?.[2]).toBe("#/candidates");
    expect(screen.queryByRole("form")).toBeNull();
  });

  it("tells a role that may not add candidates who can allow it", async () => {
    serve(["candidates:read"]);
    at("#/candidates?add=hand");
    renderWithClient(<CandidateByHandAddress />);
    expect(await screen.findByText(/Your role can't add candidates/)).toBeTruthy();
    expect(screen.queryByRole("form")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(window.location.hash).toBe("#/candidates");
  });
});
