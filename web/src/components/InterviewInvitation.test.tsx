import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { failure, ok, renderWithClient, sentBody } from "../test-utils";
import { InterviewInvitation } from "./InterviewInvitation";

const interview = {
  id: "intv_01jbz6w0m0k8q9x2r3s4t5v6w7", version: 2, applicationId: "app_1", candidateId: "cand_1",
  candidateName: "Nadia", jobId: "jo_1", jobTitle: "Engineer", title: "Technical interview",
  startsAt: "2026-12-15T03:00:00Z", durationMinutes: 45, mode: "video", location: null,
  instructions: null, status: "scheduled", interviewers: [], feedback: [], feedbackHidden: 0,
  myFeedbackDue: false, createdAt: "2026-11-18T00:00:00Z", updatedAt: "2026-11-18T00:00:00Z", outlookChangedAt: null,
} satisfies Schemas["Interview"];

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it("shows the recipient and sends only with the organizer's chosen Teams and reminder options", async () => {
  const state = {
    status: "none", canSend: true, teamsAvailable: true, teams: false, reminderMinutes: 0,
    recipient: "nadia@example.test", joinUrl: null, issue: null,
  } satisfies Schemas["InterviewInvitation"];
  const attach = { ...state, status: "sent", canSend: false, teams: true, joinUrl: "https://teams.microsoft.com/l/meetup-join/test" };
  const get = vi.spyOn(api, "GET").mockResolvedValueOnce(ok(state)).mockResolvedValue(ok(attach));
  const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ ...state, status: "pending", canSend: false }));
  renderWithClient(<InterviewInvitation interview={interview} />);
  expect(get).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Outlook invitation" }));
  expect(await screen.findByText("To nadia@example.test")).toBeTruthy();
  fireEvent.click(screen.getByLabelText("Microsoft Teams meeting"));
  fireEvent.change(screen.getByLabelText("Outlook reminder"), { target: { value: "30" } });
  fireEvent.click(screen.getByRole("button", { name: "Send Outlook invitation" }));
  await waitFor(() => { expect(post).toHaveBeenCalledTimes(1); });
  expect(sentBody(post)).toEqual({ version: 2, teams: true, reminderMinutes: 30 });
  expect((await screen.findByRole("link", { name: "Join Teams" })).getAttribute("href")).toBe(attach.joinUrl);
});

it("starts with Teams ticked for an interview scheduled as a Teams meeting", async () => {
  const state = {
    status: "none", canSend: true, teamsAvailable: true, teams: false, reminderMinutes: 0,
    recipient: "nadia@example.test", joinUrl: null, issue: null,
  } satisfies Schemas["InterviewInvitation"];
  vi.spyOn(api, "GET").mockResolvedValue(ok(state));
  renderWithClient(<InterviewInvitation interview={{ ...interview, location: "Microsoft Teams Meeting" }} />);
  fireEvent.click(screen.getByRole("button", { name: "Outlook invitation" }));
  expect((await screen.findByLabelText<HTMLInputElement>("Microsoft Teams meeting")).checked).toBe(true);
  cleanup();
  renderWithClient(<InterviewInvitation interview={{ ...interview, location: "Room 4B; Microsoft Teams Meeting" }} />);
  fireEvent.click(screen.getByRole("button", { name: "Outlook invitation" }));
  expect((await screen.findByLabelText<HTMLInputElement>("Microsoft Teams meeting")).checked).toBe(true); // a room beside it
  cleanup();
  renderWithClient(<InterviewInvitation interview={{ ...interview, location: "https://zoom.us/j/1" }} />);
  fireEvent.click(screen.getByRole("button", { name: "Outlook invitation" }));
  expect((await screen.findByLabelText<HTMLInputElement>("Microsoft Teams meeting")).checked).toBe(false);
});

const LATER = new Date(Date.now() + 3 * 86400000).toISOString();
/** An interview to come whose invitation stands like this, as the list of interviews has it. */
const withState = (invitation: Schemas["InterviewInvitationState"] | undefined, over: Partial<Schemas["Interview"]> = {}): Schemas["Interview"] =>
  ({ ...interview, startsAt: LATER, invitation, ...over });
const read = {
  status: "pending", canSend: false, teamsAvailable: true, teams: true, reminderMinutes: 15,
  recipient: null, joinUrl: null, issue: null,
} satisfies Schemas["InterviewInvitation"];

it("says on the card why Outlook does not have the invitation, and sends it again from there", async () => {
  const reason = "Outlook answered with an error (400).";
  const get = vi.spyOn(api, "GET").mockResolvedValue(ok({ ...read, status: "sent" }));
  const post = vi.spyOn(api, "POST").mockResolvedValue(ok(read));
  renderWithClient(<InterviewInvitation interview={withState({ status: "failed", canSend: true, issue: reason })} />);
  expect(screen.getByText(reason)).toBeTruthy();
  expect(screen.getByRole("status").textContent).toBe("Not in Outlook as it is here");
  expect(get, "nothing more to read for that").not.toHaveBeenCalled();
  const again = screen.getByRole("button", { name: "Send again" });
  expect(again.className, "stands out: the candidate is waiting for it").toContain("send-again");
  fireEvent.click(again);
  await waitFor(() => { expect(post).toHaveBeenCalledTimes(1); });
  expect(sentBody(post)).toEqual({ version: 2, teams: false, reminderMinutes: 15 });
  await waitFor(() => { expect(screen.getByRole("status").textContent).toBe("Sent in Outlook"); });
  expect(screen.queryByRole("button", { name: "Send again" })).toBeNull();
  expect(screen.queryByText(reason)).toBeNull();
});

it("says why it could not be sent again", async () => {
  vi.spyOn(api, "POST").mockResolvedValue(failure("INTERVIEW_NOT_ALLOWED", "The candidate opted out of being contacted.", undefined, 422));
  renderWithClient(<InterviewInvitation interview={withState({ status: "conflict", canSend: true, issue: "Its text was changed in both." })} />);
  fireEvent.click(screen.getByRole("button", { name: "Send again" }));
  expect(await screen.findByText(/opted out of being contacted/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Send again" })).toHaveProperty("disabled", false);
});

it("offers no button to who cannot send it, and sends a cancellation again", () => {
  vi.spyOn(api, "GET").mockResolvedValue(ok(read));
  const issue = "Only the person who sent it can send it again.";
  renderWithClient(<InterviewInvitation interview={withState({ status: "failed", canSend: false, issue })} />);
  expect(screen.getByText(issue)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Send again" })).toBeNull();
  cleanup();
  renderWithClient(<InterviewInvitation interview={withState({ status: "failed", canSend: true, issue: "Outlook did not take it." }, { status: "cancelled" })} />);
  expect(screen.getByRole("button", { name: "Send the cancellation again" })).toBeTruthy();
});

it("shows whether the candidate was invited, follows one on its way, and is quiet about what is over", async () => {
  const get = vi.spyOn(api, "GET").mockResolvedValue(ok({ ...read, status: "sent" }));
  const said = (iv: Schemas["Interview"]) => { cleanup(); renderWithClient(<InterviewInvitation interview={iv} />); return screen.queryByRole("status")?.textContent; };
  expect(said(withState({ status: "none", canSend: true, issue: null }))).toBe("Not sent");
  expect(said(withState({ status: "sent", canSend: false, issue: null }))).toBe("Sent in Outlook");
  expect(said(withState(undefined)), "you could not send one either").toBeUndefined();
  expect(said(withState({ status: "failed", canSend: false, issue: "Outlook did not take it." }, { startsAt: "2026-12-15T03:00:00Z" }))).toBeUndefined();
  expect(screen.queryByText("Outlook did not take it.")).toBeNull();
  expect(get).not.toHaveBeenCalled();
  expect(said(withState({ status: "pending", canSend: false, issue: null }))).toBe("Waiting for Outlook");
  await waitFor(() => { expect(screen.getByRole("status").textContent).toBe("Sent in Outlook"); });
});
