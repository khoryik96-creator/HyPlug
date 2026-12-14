// How a call ended, in one tap, on the call pages (1.195.0): a screening
// call and a contact's business development call; never a client meeting.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Candidate, type Permission } from "../api/client";
import { setToken } from "../auth";
import { writeCallDraft } from "../components/callDraft";
import { ok, RECRUITER, renderWithClient, testCandidate, testFieldSettings, testMe } from "../test-utils";
import { localDay } from "../components/noteDates";
import { ContactCall } from "./ContactCall";
import { ScreeningCall } from "./ScreeningCall";

afterEach(() => { cleanup(); vi.restoreAllMocks(); sessionStorage.clear(); window.location.hash = ""; });

const CALLER: Permission[] = [...RECRUITER, "notes:create", "automations.tasks:read"];
const contact = { id: "cont_01jbz6w0m0k8q9x2r3s4t5v6w7", fullName: "Aisyah Rahman", companyName: "Maju Foods", version: 1 };

const tokenOf = (sub: string) => `h.${btoa(JSON.stringify({ tid: "tnt_1", sub, jti: `sess_${sub}`, exp: 4_000_000_000 })).replace(/=+$/, "")}.s`;
const reads = (c: Candidate) => vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
  path === "/v1/settings/fields" ? testFieldSettings() : path === "/v1/me" ? testMe(CALLER)
    : path === "/v1/candidates/{candidateId}" ? c : path === "/v1/contacts/{contactId}" ? contact : { items: [] },
))) as never);
const pressed = (name: string) => screen.getByRole("button", { name }).getAttribute("aria-pressed");

function bodyFor(post: { mock: { calls: unknown[][] } }, path: string): Record<string, unknown> | undefined {
  const call = post.mock.calls.find((c) => c[0] === path);
  return (call?.[1] as { body?: Record<string, unknown> } | undefined)?.body;
}

describe("a call's outcome on the call pages", () => {
  it("is saved with a screening call, its name as the note when nothing else was written, Call back with its day", async () => {
    const c = testCandidate({ compensation: null });
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
      path === "/v1/settings/fields" ? testFieldSettings() : path === "/v1/me" ? testMe(CALLER)
        : path === "/v1/candidates/{candidateId}" ? c : { items: [] },
    ))) as never);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ candidate: c, noteId: "note_1", sourceKept: false, salaryApplied: true,
      call: { id: "scl_1", calledOn: "2026-12-13", calledBy: "usr_1", calledByName: "Demo", noteId: "note_1", salaryRecorded: false, createdAt: "2026-12-13T00:00:00Z" } }));
    renderWithClient(<ScreeningCall candidateId={c.id} permissions={CALLER} />);
    const form = await screen.findByRole("form", { name: "Screening call" });
    fireEvent.click(within(form).getByRole("button", { name: "Call back" }));
    fireEvent.click(within(await within(form).findByRole("group", { name: "Remind me on" })).getByRole("button", { name: "In a week" }));
    fireEvent.click(within(form).getByRole("button", { name: "Save the call" }));
    await waitFor(() => { expect(bodyFor(post, "/v1/candidates/{candidateId}/screening-calls")).toBeDefined(); });
    expect(bodyFor(post, "/v1/candidates/{candidateId}/screening-calls")).toMatchObject({
      notes: "Call back", outcome: "call_back", reminders: [localDay(7, new Date(), "Asia/Kuala_Lumpur")],
    });
  });

  it("is saved with a business development call, and not offered on a client meeting", async () => {
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/settings/fields" ? testFieldSettings() : contact))) as never);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "note_1" }));
    renderWithClient(<ContactCall contactId={contact.id} type="bd" permissions={["notes:create"]} />);
    await screen.findByRole("heading", { level: 2 });
    fireEvent.change(screen.getByLabelText("Next steps"), { target: { value: "Send terms on Monday" } });
    fireEvent.click(screen.getByRole("button", { name: "Voicemail" }));
    fireEvent.click(screen.getByRole("button", { name: "Save the business development call" }));
    await waitFor(() => { expect(bodyFor(post, "/v1/notes")).toBeDefined(); });
    expect(bodyFor(post, "/v1/notes")).toMatchObject({ kind: "bd_call", body: "Next steps: Send terms on Monday", outcome: "voicemail" });
    cleanup();
    renderWithClient(<ContactCall contactId={contact.id} type="meeting" permissions={["notes:create"]} />);
    await screen.findByRole("heading", { level: 2 });
    expect(screen.queryByRole("group", { name: "How did it end? (optional)" })).toBeNull();
  });

  it("is kept, with Call back's day, through a reload of a screening call and of a contact's call", async () => {
    setToken(tokenOf("usr_aina"));
    const c = testCandidate({ compensation: null });
    const tomorrow = localDay(1, new Date(), "Asia/Kuala_Lumpur");
    reads(c);
    renderWithClient(<ScreeningCall candidateId={c.id} permissions={CALLER} />);
    let form = await screen.findByRole("form", { name: "Screening call" });
    fireEvent.change(within(form).getByLabelText("Other notes"), { target: { value: "Driving, ring after lunch" } });
    fireEvent.click(within(form).getByRole("button", { name: "Call back" }));
    fireEvent.click(within(await within(form).findByRole("group", { name: "Remind me on" })).getByRole("button", { name: "Tomorrow" }));
    cleanup(); // the page reloaded
    reads(c);
    renderWithClient(<ScreeningCall candidateId={c.id} permissions={CALLER} />);
    form = await screen.findByRole("form", { name: "Screening call" });
    expect(pressed("Call back")).toBe("true");
    expect(within(await within(form).findByRole("group", { name: "Remind me on" })).getByRole("button", { name: "Tomorrow" })
      .getAttribute("aria-pressed")).toBe("true");
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ candidate: c, noteId: "note_1", sourceKept: false, salaryApplied: true,
      call: { id: "scl_1", calledOn: "2026-12-13", calledBy: "usr_1", calledByName: "Demo", noteId: "note_1", salaryRecorded: false, createdAt: "2026-12-13T00:00:00Z" } }));
    fireEvent.click(within(form).getByRole("button", { name: "Save the call" }));
    await waitFor(() => { expect(bodyFor(post, "/v1/candidates/{candidateId}/screening-calls")).toBeDefined(); });
    expect(bodyFor(post, "/v1/candidates/{candidateId}/screening-calls")).toMatchObject({ outcome: "call_back", reminders: [tomorrow] });
    cleanup();
    vi.restoreAllMocks();

    reads(c);
    renderWithClient(<ContactCall contactId={contact.id} type="bd" permissions={["notes:create"]} />);
    await screen.findByRole("heading", { level: 2 });
    fireEvent.click(screen.getByRole("button", { name: "Voicemail" })); // only how it ended: kept all the same
    cleanup();
    reads(c);
    renderWithClient(<ContactCall contactId={contact.id} type="bd" permissions={["notes:create"]} />);
    await screen.findByRole("heading", { level: 2 });
    expect(pressed("Voicemail")).toBe("true");
  });

  it("brings back no Call back day that has gone by, and sends none", async () => {
    setToken(tokenOf("usr_aina"));
    writeCallDraft("contact.bd_call", contact.id, { answers: { next_steps: "Busy, ring on Monday" }, other: "", spoken: "", sensitive: false,
      call: null, waits: null, outcome: "call_back", remindOn: localDay(-1, new Date(), "Asia/Kuala_Lumpur") });
    reads(testCandidate());
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "note_1" }));
    renderWithClient(<ContactCall contactId={contact.id} type="bd" permissions={["notes:create"]} />);
    await screen.findByRole("heading", { level: 2 });
    expect(pressed("Call back")).toBe("true");
    const day = await screen.findByRole("group", { name: "Remind me on" });
    expect(within(day).getByLabelText<HTMLInputElement>("Day to call back").value, "yesterday is gone").toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Save the business development call" }));
    await waitFor(() => { expect(bodyFor(post, "/v1/notes")).toBeDefined(); });
    expect(bodyFor(post, "/v1/notes")).toMatchObject({ kind: "bd_call", outcome: "call_back" });
    expect(bodyFor(post, "/v1/notes")?.reminders).toBeUndefined();
  });
});
