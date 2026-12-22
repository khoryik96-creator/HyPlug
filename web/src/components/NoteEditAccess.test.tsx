// Editing a note in a role narrower than the owner's (the owner: "other recruiters cannot edit notes:
// when they click Edit on their own screening call it loads indefinitely"). Their role lacked Edit
// notes, or "See the company's dropdown options" (settings:read), whose refused read the editor waited
// on for ever. Now: no Edit notes, no editor (a greyed Edit and a plain line naming the permission in
// Roles & access, and the same words if it is opened anyway); no settings:read, the call opens in the
// sections it was written in and saves.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Note, type Permission } from "../api/client";
import { setToken } from "../auth";
import { failure, ok, renderWithClient, sentBody, testFieldSettings } from "../test-utils";
import { NoteEdit } from "./NoteEdit";
import { Timeline } from "./Timeline";

const ME = "usr_01dana00000000000000000000a"; // Dana Lim, a recruiter
const tokenOf = (sub: string) => `h.${btoa(JSON.stringify({ tid: "tnt_1", sub, jti: `sess_${sub}`, exp: 4_000_000_000 })).replace(/=+$/, "")}.s`;
const candidateId = "cand_01jbz6w0m0k8q9x2r3s4t5v6w7";
/** A recruiter's defaults, as far as notes go, but no settings:read. */
const RECRUITER: Permission[] = ["notes:read", "notes:create", "notes:update", "notes:delete", "notes.sensitive:read", "candidates:read"];
const NO_EDIT = RECRUITER.filter((p) => p !== "notes:update");

const screening: Note = {
  id: "note_01scr", subjectType: "candidate", subjectId: candidateId, kind: "screening", body: "RFL: wants regional scope\nLF: payroll lead\n\nOpen to Penang",
  sensitive: false, authorId: ME, authorName: "Dana Lim", createdAt: "2026-12-02T09:00:00Z", mentions: [], attendees: [], version: 1,
};
const onTop = (note: Note) => [{ id: "scl_1", calledOn: "2026-12-02", calledBy: ME, calledByName: "Dana Lim", noteId: note.id, salaryRecorded: false, createdAt: "2026-12-02T09:00:00Z" }];
const refused = () => failure("FORBIDDEN", "You do not have permission to do this.", { permission: "settings:read" }, 403);

/** The notes and a candidate's calls; the company's call sections as `fields` answers. */
function serve(notes: Note[], fields: unknown = ok(testFieldSettings())) {
  return vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(
    path === "/v1/settings/fields" ? fields : ok(path === "/v1/notes" ? { items: [...notes], hiddenSensitive: 0 }
      : path === "/v1/candidates/{candidateId}/screening-calls" ? { items: notes.some((n) => n.kind === "screening") ? onTop(notes[0] as Note) : [] } : { items: [] }),
  )) as never);
}

async function editTheCall() {
  const calls = await screen.findByRole("region", { name: "Screening calls" });
  fireEvent.click(await within(calls).findByRole("button", { name: "Edit the call's notes" }));
  return screen.getByRole("article", { name: "Note" });
}

beforeEach(() => { setToken(tokenOf(ME)); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("a role with Edit notes but not settings:read", () => {
  it("opens their own screening call at once, in its sections, and saves it", async () => {
    const get = serve([screening], refused());
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok({ ...screening, version: 2 }));
    renderWithClient(<Timeline subjectType="candidate" subjectId={candidateId} permissions={RECRUITER} />);
    const reader = await editTheCall();
    const form = await within(reader).findByRole("form", { name: "Edit the screening" });
    expect(within(reader).queryByText("Loading…"), "never loading for ever").toBeNull();
    expect(get).toHaveBeenCalledWith("/v1/settings/fields");
    expect(within(form).getByLabelText<HTMLTextAreaElement>("RFL").value).toBe("wants regional scope");
    expect(within(form).getByLabelText<HTMLTextAreaElement>("LF").value).toBe("payroll lead");
    expect(within(form).getByLabelText<HTMLTextAreaElement>("Other notes").value).toBe("Open to Penang");
    expect(within(form).getByRole("status").textContent).toBe(
      "Shown in the sections it was written in, as your role doesn't see the company's call sections. Nothing in it is lost.");
    fireEvent.change(within(form).getByLabelText("LF"), { target: { value: "payroll lead, wants a team" } });
    fireEvent.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(patch).toHaveBeenCalled(); });
    expect(sentBody(patch)).toEqual({ body: "RFL: wants regional scope\nLF: payroll lead, wants a team\n\nOpen to Penang", version: 1 });
  });

  it("keeps the company's own sections a call was written in, read off the note", async () => {
    const theirs = { ...screening, body: "Reason for leaving: no growth since the merger\nLooking for: a regional role\n\nOpen to Penang" };
    serve([theirs], refused());
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok({ ...theirs, version: 2 }));
    renderWithClient(<Timeline subjectType="candidate" subjectId={candidateId} permissions={RECRUITER} />);
    const form = await within(await editTheCall()).findByRole("form", { name: "Edit the screening" });
    expect(within(form).getByLabelText<HTMLTextAreaElement>("Reason for leaving").value).toBe("no growth since the merger");
    expect(within(form).getByLabelText<HTMLTextAreaElement>("Looking for").value).toBe("a regional role");
    expect(within(form).getByLabelText<HTMLTextAreaElement>("RFL").value, "HyPlug's own, to fill in").toBe("");
    fireEvent.change(within(form).getByLabelText("Looking for"), { target: { value: "a regional payroll role" } });
    fireEvent.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(patch).toHaveBeenCalled(); });
    expect(sentBody(patch)).toEqual({ body: "Reason for leaving: no growth since the merger\nLooking for: a regional payroll role\n\nOpen to Penang", version: 1 });
  });

  it("opens a business development call with each answer in its own box, and saves one filled in later in its place", async () => {
    const contactId = "cont_01jbz6w0m0k8q9x2r3s4t5v6w7"; // Mei Tan, at Northwind Trading
    const bd: Note = { ...screening, id: "note_01bd", subjectType: "contact", subjectId: contactId, kind: "bd_call",
      body: "Hiring needs (roles, headcount, seniority): two payroll leads\nHow they hire now (in-house, agencies): in-house\nTiming: from March\n\nMet at the fair" };
    serve([bd], refused());
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok({ ...bd, version: 2 }));
    renderWithClient(<Timeline subjectType="contact" subjectId={contactId} permissions={[...RECRUITER, "contacts:read"]} />);
    const reader = await screen.findByRole("article", { name: "Note" });
    fireEvent.click(await within(reader).findByRole("button", { name: "Edit" }));
    const form = await within(reader).findByRole("form", { name: /^Edit the / });
    const boxes = within(form).getAllByRole<HTMLTextAreaElement>("textbox").map((b) => [b.labels[0]?.textContent, b.value]);
    expect(boxes).toEqual([
      ["Hiring needs (roles, headcount, seniority)", "two payroll leads"], ["How they hire now (in-house, agencies)", "in-house"], ["Challenges", ""],
      ["Fees and terms", ""], ["Decision makers", ""], ["Timing", "from March"], ["Next steps", ""], ["Other notes", "Met at the fair"],
    ]);
    fireEvent.change(within(form).getByLabelText("Challenges"), { target: { value: "slow offers" } });
    fireEvent.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(patch).toHaveBeenCalled(); });
    expect(sentBody(patch)).toEqual({ version: 1, body: "Hiring needs (roles, headcount, seniority): two payroll leads\n"
      + "How they hire now (in-house, agencies): in-house\nChallenges: slow offers\nTiming: from March\n\nMet at the fair" });
  });

  it("opens an update call when the company's sections did not load, saying so", async () => {
    const call = { ...screening, id: "note_01upd", kind: "update_call" as const, body: "Next steps: Call back on Monday" };
    serve([call], failure("INTERNAL", "Something went wrong.", undefined, 500));
    renderWithClient(<Timeline subjectType="candidate" subjectId={candidateId} permissions={RECRUITER} />);
    const reader = await screen.findByRole("article", { name: "Note" });
    fireEvent.click(await within(reader).findByRole("button", { name: "Edit" }));
    const form = await within(reader).findByRole("form", { name: "Edit the update call" });
    expect(within(form).getByLabelText<HTMLTextAreaElement>("Next steps").value).toBe("Call back on Monday");
    expect(within(form).getByRole("status").textContent).toBe(
      "The company's call sections did not load, so this call shows the sections it was written in. Nothing in it is lost.");
  });
});

describe("a role without Edit notes", () => {
  const TIP = "Your role can't edit notes. An admin can allow it in Settings › Roles & access (Edit notes).";

  it("is told plainly on their own screening call, with Edit greyed out, and never sees Loading…", async () => {
    serve([screening]);
    renderWithClient(<Timeline subjectType="candidate" subjectId={candidateId} permissions={NO_EDIT} />);
    const calls = await screen.findByRole("region", { name: "Screening calls" });
    expect(await within(calls).findByText(TIP)).toBeTruthy();
    expect(within(calls).queryByRole("button", { name: "Edit the call's notes" })).toBeNull();
    const reader = screen.getByRole("article", { name: "Note" });
    const edit = await within(reader).findByRole<HTMLButtonElement>("button", { name: "Edit" });
    expect(edit.disabled).toBe(true);
    expect(edit.title).toBe(TIP);
    fireEvent.click(edit);
    expect(within(reader).queryByText("Loading…")).toBeNull();
    expect(within(reader).queryByRole("form")).toBeNull();
    expect(within(reader).getByRole<HTMLButtonElement>("button", { name: "Delete note" }).disabled, "Delete notes: their own").toBe(false);
  });

  it("is told the same in place of the editor, were it opened anyway, never Loading…", () => {
    serve([screening], new Promise(() => undefined)); // the company's sections still loading
    const done = vi.fn();
    renderWithClient(<NoteEdit note={screening} onDone={done} permissions={NO_EDIT} />);
    expect(screen.getByRole("alert").textContent).toContain(TIP);
    expect(screen.queryByRole("form")).toBeNull();
    expect(screen.queryByText("Loading…")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(done).toHaveBeenCalled();
  });

  it("is told so above an open form when their role changes, which keeps what was typed", async () => {
    serve([screening]);
    const { rerender } = renderWithClient(<Timeline subjectType="candidate" subjectId={candidateId} permissions={RECRUITER} />);
    const reader = await editTheCall();
    const form = await within(reader).findByRole("form", { name: "Edit the screening" });
    fireEvent.change(within(form).getByLabelText("LF"), { target: { value: "payroll lead, wants a team" } });
    rerender(<Timeline subjectType="candidate" subjectId={candidateId} permissions={NO_EDIT} />);
    expect((await within(reader).findByRole("status")).textContent).toBe(TIP);
    expect(within(reader).getByLabelText<HTMLTextAreaElement>("LF").value).toBe("payroll lead, wants a team");
    expect(within(reader).queryByText("Loading…")).toBeNull();
  });

  it("is told which permission to ask for when the server refuses the save (the role changed since the page loaded)", async () => {
    const note = { ...screening, id: "note_01gen", kind: "general" as const, body: "Prefers hybrid work" };
    serve([note]);
    vi.spyOn(api, "PATCH").mockResolvedValue(failure("FORBIDDEN", "You do not have permission to do this.", { permission: "notes:update" }, 403));
    renderWithClient(<Timeline subjectType="candidate" subjectId={candidateId} permissions={RECRUITER} />);
    const reader = await screen.findByRole("article", { name: "Note" });
    fireEvent.click(await within(reader).findByRole("button", { name: "Edit" }));
    const form = await within(reader).findByRole("form", { name: "Edit the note" });
    fireEvent.change(within(form).getByLabelText("Note"), { target: { value: "Prefers hybrid work, 3 days in" } });
    fireEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect((await within(form).findByRole("alert")).textContent).toBe(TIP);
  });
});
