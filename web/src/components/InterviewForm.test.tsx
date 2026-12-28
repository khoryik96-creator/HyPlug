import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { failure, ok, RECRUITER, renderWithClient, sentBody, testMe } from "../test-utils";
import { InterviewForm } from "./InterviewForm";
import { instructionsAfter } from "./interviewMessage";

// Changing an interview: what is changed in the form reaches the candidate through Outlook (1.292.3).
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const me = testMe(RECRUITER);
const CALENDAR: Schemas["Permission"][] = [...RECRUITER, "interviews:read", "interviews:schedule", "calendars:use"];
const connected = { connected: true, ready: true, status: "ok", callbackUrl: "", version: 1, address: "me@agency.test", calendarName: null, lastSyncAt: null, error: null, teamsAvailable: true };
const signedOff = '<p><br></p><div data-signature="true"><p>Best, Demo</p></div>';
const interview = (over: Partial<Schemas["Interview"]> = {}): Schemas["Interview"] => ({
  id: "intv_01jbz6w0m0k8q9x2r3s4t5v6w7", version: 4, applicationId: "appl_1", candidateId: "cand_1", candidateName: "Dana Lim",
  jobId: "jo_1", jobTitle: "Accountant", title: "First interview", startsAt: "2027-02-10T02:00:00Z", durationMinutes: 60,
  mode: "video", location: "https://zoom.us/j/1", instructions: "Bring your portfolio.", status: "scheduled",
  interviewers: [{ userId: me.user.id, name: "Demo" }], feedback: [], feedbackHidden: 0, myFeedbackDue: false,
  createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z", outlookChangedAt: null,
  invitation: { status: "sent", canSend: false, issue: null }, ...over,
});
const invitation = (over: Partial<Schemas["InterviewInvitation"]> = {}): Schemas["InterviewInvitation"] => ({
  status: "sent", canSend: false, teamsAvailable: true, teams: false, reminderMinutes: 15, recipient: null, joinUrl: null, issue: null,
  bodyHtml: `<p>Bring your portfolio.</p>${signedOff}`, ...over,
});

/** Opens the form on an interview whose invitation is read like this ("fails": it cannot be read). */
async function change(iv: Schemas["Interview"], stands: Schemas["InterviewInvitation"] | "fails") {
  const get = vi.spyOn(api, "GET").mockImplementation(((path: string) => {
    if (path === "/v1/interviews/{interviewId}/outlook-invitation") return Promise.resolve(stands === "fails" ? failure("INTERNAL", "No answer.", undefined, 500) : ok(stands));
    if (path === "/v1/calendar/connection") return Promise.resolve(ok(connected));
    if (path === "/v1/calendar/events") return Promise.resolve(ok({ items: [], connection: connected }));
    if (path === "/v1/email-signature") return Promise.resolve(ok({ bodyHtml: "<p>Best, Demo</p>", version: 1 }));
    return Promise.resolve(ok({ items: [] }));
  }) as never);
  const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok(interview({ version: 5 })));
  const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ status: "pending" }));
  const onDone = vi.fn();
  renderWithClient(<InterviewForm applicationId="appl_1" interview={iv} onDone={onDone} permissions={CALENDAR} />);
  await screen.findByLabelText("Title");
  return { get, patch, post, onDone };
}
const box = () => document.querySelector(".rich-box") as HTMLElement;
const write = (html: string) => { box().innerHTML = html; fireEvent.input(box()); };
const press = (name: string) => { fireEvent.click(screen.getByRole("button", { name })); };

describe("changing an interview the candidate is invited to", () => {
  it("opens with the message they have, and sends the changed one", async () => {
    const { patch, post, onDone } = await change(interview(), invitation());
    expect(box().innerHTML).toContain("Best, Demo");
    write(box().innerHTML.replace("your portfolio", "your IC, and come to level 5"));
    press("Send update");
    await waitFor(() => { expect(onDone).toHaveBeenCalled(); });
    const sent = sentBody(patch) as Schemas["InterviewUpdate"];
    expect(sent).toMatchObject({ version: 4, instructions: "Bring your IC, and come to level 5." });
    expect(sent.invitation?.bodyHtml).toContain("Bring your IC, and come to level 5.");
    expect(sent.invitation?.bodyHtml, "with the signature it had").toContain('data-signature="true"');
    expect(sent.invitation).not.toHaveProperty("teams");
    expect(post, "the change takes the invitation along: no second one").not.toHaveBeenCalled();
  });

  it("leaves the message alone when only the time changes", async () => {
    const { patch } = await change(interview(), invitation());
    fireEvent.change(screen.getByLabelText("Start time"), { target: { value: "15:00" } });
    press("Send update");
    await waitFor(() => { expect(patch).toHaveBeenCalled(); });
    const sent = sentBody(patch);
    expect(sent).not.toHaveProperty("instructions");
    expect(sent).not.toHaveProperty("invitation");
  });

  it("asks Outlook for a Teams meeting where the invitation has none, and says when it cannot make one", async () => {
    const { patch } = await change(interview(), invitation());
    patch.mockResolvedValueOnce(failure("VALIDATION_FAILED", "Some fields need attention.", { fields: [{ field: "invitation.teams", message: "the organizer's Outlook cannot make a Teams meeting: paste its link" }] }, 400));
    fireEvent.click(screen.getByRole("radio", { name: "Teams" }));
    press("Send update");
    expect(await screen.findByText(/cannot make a Teams meeting: paste its link/)).toBeTruthy();
    expect(sentBody(patch)).toMatchObject({ mode: "video", location: "Microsoft Teams Meeting", invitation: { teams: true } });
  });

  it("says that the Teams link is in the invitation, and asks for no second meeting", async () => {
    const teams = interview({ location: "Microsoft Teams Meeting" });
    const { patch } = await change(teams, invitation({ teams: true, joinUrl: "https://teams.microsoft.com/l/meetup-join/1" }));
    expect(await screen.findByText(/The Teams link is in the invitation\./)).toBeTruthy();
    expect(screen.queryByText(/Outlook adds the Teams link/)).toBeNull();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Second interview" } });
    press("Send update");
    await waitFor(() => { expect(patch).toHaveBeenCalled(); });
    expect(sentBody(patch)).toMatchObject({ title: "Second interview", location: "Microsoft Teams Meeting" });
    expect(sentBody(patch)).not.toHaveProperty("invitation");
  });

  it.each(["failed", "conflict"] as const)("sends one again that Outlook did not have (%s), also when nothing was changed", async (status) => {
    const stuck = interview({ invitation: { status, canSend: true, issue: "This was deleted in Outlook." } });
    const { patch, post, onDone } = await change(stuck, invitation({ status, canSend: true }));
    patch.mockResolvedValue(ok(stuck));
    press("Send update");
    await waitFor(() => { expect(onDone).toHaveBeenCalled(); });
    expect(post).toHaveBeenCalledTimes(1);
    expect(sentBody(post), "as it was made").toEqual({ version: 4, teams: false, reminderMinutes: 15 });
  });

  it("leaves one that a colleague sent to them", async () => {
    const theirs = interview({ invitation: { status: "failed", canSend: false, issue: "Only the person who sent it can send it again." } });
    const { patch, post, onDone } = await change(theirs, invitation({ status: "failed" }));
    patch.mockResolvedValue(ok(theirs));
    press("Send update");
    await waitFor(() => { expect(onDone).toHaveBeenCalled(); });
    expect(post).not.toHaveBeenCalled();
  });

  it("has only the instructions to go by when the invitation cannot be read", async () => {
    const { patch } = await change(interview(), "fails");
    expect(box().textContent).toBe("Bring your portfolio.");
    write("<p>Bring your IC.</p>");
    press("Save");
    await waitFor(() => { expect(patch).toHaveBeenCalled(); });
    expect(sentBody(patch)).toMatchObject({ instructions: "Bring your IC." });
    expect(sentBody(patch)).not.toHaveProperty("invitation"); // their place in the message is found by the server
  });
});

describe("changing an interview nobody was invited to", () => {
  const saved = { status: "none", canSend: true, issue: null } as const;
  const none = invitation({ status: "none", canSend: true, recipient: "dana.lim@example.com", bodyHtml: undefined });

  it("sends the invitation with what is written now", async () => {
    const { patch, post, onDone } = await change(interview({ invitation: saved }), none);
    await waitFor(() => { expect(box().innerHTML).toContain("Best, Demo"); }); // the signature, as a new one starts with
    write(box().innerHTML.replace("your portfolio", "your IC"));
    fireEvent.change(await screen.findByLabelText("Reminder"), { target: { value: "60" } });
    press("Send");
    await waitFor(() => { expect(onDone).toHaveBeenCalled(); });
    expect(sentBody(patch)).toMatchObject({ version: 4, instructions: "Bring your IC." });
    expect(post.mock.calls[0]?.[0]).toBe("/v1/interviews/{interviewId}/outlook-invitation");
    const sent = sentBody(post) as Schemas["InterviewInvitationInput"];
    expect(sent).toMatchObject({ version: 5, teams: false, reminderMinutes: 60 });
    expect(sent.bodyHtml).toContain("Bring your IC.");
    expect(sent.bodyHtml).toContain('data-signature="true"');
  });

  it("is saved without inviting them when that is what is pressed", async () => {
    const { patch, post, onDone } = await change(interview({ invitation: saved }), none);
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Second interview" } });
    fireEvent.click(await screen.findByRole("button", { name: "Save without inviting" }));
    await waitFor(() => { expect(onDone).toHaveBeenCalled(); });
    expect(sentBody(patch)).toMatchObject({ title: "Second interview" });
    expect(sentBody(patch), "the signature is the invitation's, no instruction").not.toHaveProperty("instructions");
    expect(post).not.toHaveBeenCalled();
  });

  it("keeps the saved interview when Outlook does not take the invitation", async () => {
    const { post, onDone } = await change(interview({ invitation: saved }), none);
    post.mockResolvedValueOnce(failure("INTERVIEW_NOT_ALLOWED", "The candidate opted out of being contacted.", undefined, 422));
    fireEvent.click(await screen.findByRole("button", { name: "Send" }));
    expect(await screen.findByText("The interview is saved.")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("opted out of being contacted");
    expect(onDone).not.toHaveBeenCalled();
  });

  it("says why there is none when none can be sent", async () => {
    const { post } = await change(interview({ invitation: saved }), { ...none, canSend: false, recipient: null, issue: "Add a valid email address to the candidate profile before sending." });
    expect(screen.getByText(/has no Outlook invitation: Add a valid email address/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save without inviting" })).toBeNull();
    press("Save");
    await waitFor(() => { expect(api.PATCH).toHaveBeenCalled(); });
    expect(post).not.toHaveBeenCalled();
  });
});

describe("the instructions kept with an interview once its message was changed", () => {
  it.each([
    ["their own text", "Bring your IC.", "<p>Bring your IC.</p>", "<p>Come to level 5.</p>", "Come to level 5."],
    ["none left", "Bring your IC.", "<p>Bring your IC.</p>", "", null],
    ["the first of a message that had none", null, signedOff, `<p>Bring your IC.</p>${signedOff}`, "Bring your IC."],
    ["a template's message is not kept: it says a time", null, "<p>We meet on Tuesday.</p>", "<p>We meet on Tuesday at the back door.</p>", undefined],
    ["what stands above a template's message", "Bring your IC.", "<p>Bring your IC.</p><p>We meet on Tuesday.</p>", "<p>Come to level 5.</p><p>We meet on Tuesday.</p>", "Come to level 5."],
    ["the whole text, both changed", "Bring your IC.", "<p>Bring your IC.</p><p>We meet on Tuesday.</p>", "<p>Come to level 5.</p><p>See you.</p>", "Come to level 5.\nSee you."],
    ["one with paragraphs", "Bring your IC.\n\nLevel 5.", "<p>Bring your IC.</p><p>Level 5.</p><p>We meet on Tuesday.</p>", "<p>Bring your IC.</p><p>Level 6.</p><p>We meet on Tuesday.</p>", "Bring your IC.\nLevel 6."],
  ])("%s", (_name, was, opened, written, kept) => {
    expect(instructionsAfter(was, opened, written)).toBe(kept);
  });
});
