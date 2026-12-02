import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { ok, RECRUITER, renderWithClient, sentBody, testMe } from "../test-utils";
import { InterviewItem } from "./Interviews";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const me = testMe(RECRUITER);
const interview = (over: Partial<Schemas["Interview"]> = {}): Schemas["Interview"] => ({
  id: "intv_01jbz6w0m0k8q9x2r3s4t5v6w7", version: 1, applicationId: "appl_1", candidateId: "cand_1", candidateName: "Siti Aisyah",
  jobId: "jo_1", jobTitle: "Accountant", title: "First interview", startsAt: "2026-11-10T02:00:00Z", durationMinutes: 60,
  mode: "video", location: "https://meet.example/abc", instructions: null, status: "scheduled",
  interviewers: [{ userId: "usr_2", name: "Aina" }], feedback: [], feedbackHidden: 0, myFeedbackDue: false,
  createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z", outlookChangedAt: null, ...over,
});
const scheduler = [...RECRUITER, "interviews:read", "interviews:schedule", "emails:send"] as const;

function show() {
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/me" ? me : { items: [] }))) as never);
  const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok(interview({ status: "no_show" })));
  renderWithClient(<InterviewItem interview={interview()} permissions={[...scheduler]} />);
  return { patch, row: () => screen.findByRole("toolbar", { name: "First interview: actions" }) };
}

describe("an interview's actions", () => {
  it("are one row of icons, each named for screen readers", async () => {
    const { patch, row } = show();
    const bar = await row();
    const named = within(bar).getAllByRole("button").map((b) => `${b.getAttribute("aria-label") ?? ""}${b.textContent}`);
    expect(named, "icons named for screen readers, no words").toEqual(["Add to calendar", "Edit interview", "Email candidate", "Mark as done", "Did not come", "Cancel interview"]);
    fireEvent.click(within(bar).getByRole("button", { name: "Did not come" }));
    await waitFor(() => { expect(patch).toHaveBeenCalled(); });
    expect(sentBody(patch)).toMatchObject({ status: "no_show" });
  });

  it("cancel only once asked, as it cancels the Outlook invitation too", async () => {
    const { patch, row } = show();
    const ask = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    const cancel = within(await row()).getByRole("button", { name: "Cancel interview" });
    fireEvent.click(cancel);
    expect(ask.mock.calls[0]?.[0]).toContain("Outlook invitation");
    expect(patch, "said no: nothing changes").not.toHaveBeenCalled();
    fireEvent.click(cancel);
    await waitFor(() => { expect(patch).toHaveBeenCalled(); });
    expect(sentBody(patch)).toMatchObject({ status: "cancelled" });
  });
});
