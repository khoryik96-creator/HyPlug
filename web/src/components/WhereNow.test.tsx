import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Permission, type Schemas } from "../api/client";
import { candidateApplicationsKey, notesKey } from "../api/keys";
import { CandidateDetail } from "../pages/CandidateDetail";
import { ok, RECRUITER, renderWithClient, testCandidate, testFieldSettings, testMe } from "../test-utils";
import { CandidateBanner } from "./CandidateBanner";
import { WhereNow } from "./WhereNow";
import { justQueued, lastContact, liveApplications, nextInterview } from "./whereNowRules";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

type Application = Schemas["Application"];
const NOW = Date.parse("2026-12-13T09:00:00Z");
const ago = (d: number) => new Date(NOW - d * 86_400_000).toISOString();
const ahead = (d: number) => new Date(NOW + d * 86_400_000).toISOString();
const app = (n: number, stage: Application["stage"], days: number, job = `Job ${String(n)}`, jobStatus: Schemas["JobStatus"] = "open"): Application => ({
  id: `appl_${String(n)}`, version: 1, jobId: `jo_${String(n)}`, jobTitle: job, jobStatus, companyId: `comp_${String(n)}`, companyName: `Client ${String(n)}`,
  candidateId: "cand_1", candidateName: "Farid Hassan", candidateTitle: null, candidateAvailability: null, stage, category: null, reason: null,
  reasonNote: null, channel: null, stageChangedAt: ago(days), createdAt: ago(40), updatedAt: ago(days),
});
const interview = (applicationId: string, startsAt: string, status: Schemas["InterviewStatus"] = "scheduled") =>
  ({ id: `iv_${startsAt}`, applicationId, startsAt, status }) as Schemas["Interview"];
const note = (kind: Schemas["NoteKind"], at: string, by = "Aisyah Rahman", body = "Said the salary is RM 9,000, keep it quiet") =>
  ({ id: `note_${kind}_${at}`, kind, createdAt: at, authorName: by, body, sensitive: false }) as Schemas["Note"];
const email = (to: string, at: string, status: Schemas["EmailStatus"] = "sent", by = "Daniel Lee", bouncedTo: string[] = []) =>
  ({ id: `em_${at}`, to: [to], status, sentAt: status === "sent" ? at : null, createdAt: at, sentByName: by, subject: "", body: "", bouncedTo }) as Schemas["Email"];

const ALL: Permission[] = ["pipeline:read", "interviews:read", "notes:read", "emails:read"];
const candidate = testCandidate({ id: "cand_1", fullName: "Farid Hassan", email: "farid@example.com", altEmail: "farid.h@example.net" });

/** Answers the line's reads; anything else fails the test. */
function reads(data: { apps?: Application[]; stages?: Record<string, Schemas["JobStages"]>; interviews?: Record<string, Schemas["Interview"][]>; notes?: Schemas["Note"][]; emails?: Schemas["Email"][] | (() => Schemas["Email"][]) }) {
  return vi.spyOn(api, "GET").mockImplementation(((path: string, init?: { params?: { path?: { applicationId?: string; jobId?: string } } }) => {
    if (path === "/v1/candidates/{candidateId}/applications") return Promise.resolve(ok({ items: data.apps ?? [] }));
    const stages = data.stages?.[init?.params?.path?.jobId ?? ""];
    if (path === "/v1/jobs/{jobId}/stages" && stages) return Promise.resolve(ok(stages));
    if (path === "/v1/stage-categories") return Promise.resolve(ok({ items: [] }));
    if (path === "/v1/applications/{applicationId}/interviews") return Promise.resolve(ok({ items: data.interviews?.[init?.params?.path?.applicationId ?? ""] ?? [] }));
    if (path === "/v1/notes") return Promise.resolve(ok({ items: data.notes ?? [], hiddenSensitive: 0 }));
    if (path === "/v1/emails") return Promise.resolve(ok({ items: typeof data.emails === "function" ? data.emails() : data.emails ?? [] }));
    return Promise.reject(new Error(`unexpected GET ${path}`));
  }) as never);
}

describe("where they are now", () => {
  it("names each job's own stage (its template's), e.g. Shortlisted", async () => {
    const steps: Schemas["StageStep"][] = [{ key: "s_screen", label: "Screening", stage: "screening", category: "screening" },
      { key: "s_short", label: "Shortlisted", stage: "screening", category: "screening" }, { key: "s_intv", label: "Client interview", stage: "interview", category: "interview" }];
    reads({ apps: [{ ...app(1, "screening", 2, "Auditor"), step: "s_short", category: "screening" }],
      stages: { jo_1: { jobId: "jo_1", version: 1, source: "template", templateId: null, templateName: "Shortlist first", steps } } });
    renderWithClient(<WhereNow candidate={candidate} permissions={ALL} onMore={vi.fn()} now={NOW} />);
    const list = await screen.findByRole("list", { name: "Jobs they are on now" });
    expect(await within(list).findByText("Shortlisted")).toHaveProperty("className", "now-stage");
  });

  it("shows two live jobs, furthest along first, then +N more for the Jobs tab", async () => {
    reads({ apps: [app(1, "screening", 2), app(2, "interview", 3, "Finance Manager"), app(3, "rejected", 1), app(4, "placed", 1),
      app(5, "submitted", 1), app(6, "offer", 20, "Head of Finance")] });
    const more = vi.fn();
    renderWithClient(<WhereNow candidate={candidate} permissions={ALL} onMore={more} now={NOW} />);
    const list = await screen.findByRole("list", { name: "Jobs they are on now" });
    const chips = within(list).getAllByRole("link");
    expect(chips.map((c) => c.textContent)).toEqual(["Head of Finance · Client 6Offer20 days", "Finance Manager · Client 2Interview3 days"]);
    expect(chips[1]?.getAttribute("href"), "a chip opens the job's pipeline").toBe("#/jobs/jo_2");
    fireEvent.click(within(list).getByRole("button", { name: "+2 more" })); // submitted and screening; not rejected nor placed
    expect(more).toHaveBeenCalledOnce();
  });

  it("leaves out a job filled or closed, where an application was left open; keeps one on hold", async () => {
    reads({ apps: [app(1, "offer", 2, "Head of Finance", "filled"), app(2, "interview", 3, "Financial Controller", "closed"),
      app(3, "submitted", 4, "Finance Manager", "on_hold"), app(4, "screening", 5, "Accountant")] });
    renderWithClient(<WhereNow candidate={candidate} permissions={ALL} onMore={() => {}} now={NOW} />);
    const list = await screen.findByRole("list", { name: "Jobs they are on now" });
    expect(within(list).getAllByRole("link").map((c) => c.getAttribute("href"))).toEqual(["#/jobs/jo_3", "#/jobs/jo_4"]);
    expect(within(list).queryByRole("button", { name: /more/ }), "the filled and closed jobs are not counted in +N more").toBeNull();
  });

  it("turns the days in a stage red after 14 days", async () => {
    reads({ apps: [app(1, "offer", 15), app(2, "interview", 3)] });
    renderWithClient(<WhereNow candidate={candidate} permissions={ALL} onMore={() => {}} now={NOW} />);
    expect((await screen.findByText("15 days")).className).toBe("now-days red");
    expect(screen.getByText("3 days").className).toBe("now-days");
    expect(screen.queryByRole("button", { name: /more/ }), "two jobs: no more").toBeNull();
  });

  it("keeps them plain while they stand as JobAdder had them: no one waits here (1.286.0)", async () => {
    reads({ apps: [{ ...app(1, "interview", 250), asInJobadder: true }] });
    renderWithClient(<WhereNow candidate={candidate} permissions={ALL} onMore={() => {}} now={NOW} />);
    expect((await screen.findByText("250 days")).className).toBe("now-days");
  });

  it("gives the next interview booked, not a past or cancelled one", async () => {
    const soon = ahead(2);
    reads({ apps: [app(1, "interview", 3)], interviews: { appl_1: [interview("appl_1", ago(1)), interview("appl_1", ahead(1), "cancelled"),
      interview("appl_1", ahead(9)), interview("appl_1", soon)] } });
    renderWithClient(<WhereNow candidate={candidate} permissions={ALL} onMore={() => {}} now={NOW} />);
    const chip = await screen.findByRole("link", { name: /Job 1/ });
    const shown = new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(soon));
    expect(await within(chip).findByText(shown)).toBeTruthy();
    expect(chip.textContent).toContain(`Interview ${shown}`); // said to a screen reader too
    expect(nextInterview([interview("a", ago(1)), interview("a", ahead(1), "completed")], NOW)).toBeNull();
  });

  it("says the last contact and who made it, never what a note says", async () => {
    reads({ notes: [note("update_call", ago(3)), note("transcript", ago(1)), note("reference", ago(1))],
      emails: [email("farid@example.com", ago(5)), email("mei.tan@majufoods.example", ago(0.5))] });
    renderWithClient(<WhereNow candidate={candidate} permissions={ALL} onMore={() => {}} now={NOW} />);
    expect(await screen.findByText("Last contact: Update call 3 days ago, by Aisyah Rahman")).toBeTruthy();
    expect(document.body.textContent).not.toContain("RM 9,000");
    expect(screen.queryByRole("list"), "no live job: no chips").toBeNull();
    // An email to them (either address, any case) once sent; one to a client about them or still queued is not.
    expect(lastContact([note("call", ago(4))], [email("Farid.H@example.net", ago(2))], [candidate.email, candidate.altEmail]))
      .toEqual({ kind: "Email", at: ago(2), by: "Daniel Lee" });
    expect(lastContact([], [email("farid@example.com", ago(1), "queued")], [candidate.email])).toBeNull();
    // One that came back from their address never reached them; one that reached their other address did.
    expect(lastContact([note("call", ago(4))], [email("farid@example.com", ago(1), "sent", "Daniel Lee", ["Farid@example.com"])], [candidate.email]))
      .toEqual({ kind: "Call", at: ago(4), by: "Aisyah Rahman" });
    const both = { ...email("farid@example.com", ago(1)), to: ["farid@example.com", "farid.h@example.net"], bouncedTo: ["farid@example.com"] };
    expect(lastContact([], [both], [candidate.email, candidate.altEmail])?.kind).toBe("Email");
  });

  it("dates a note copied from JobAdder as it was written there, made by no one here", async () => {
    const copied = { ...note("general", ago(400), "Daniel Lee"), importedFrom: "jobadder" as const };
    reads({ notes: [copied], emails: [] });
    renderWithClient(<WhereNow candidate={candidate} permissions={ALL} onMore={() => {}} now={NOW} />);
    expect(await screen.findByText(/^Last contact: Note from JobAdder /)).toBeTruthy();
    expect(screen.getByText(/^Last contact:/).textContent).not.toContain("Daniel Lee");
    expect(lastContact([copied, note("call", ago(500))], [], [candidate.email])).toEqual({ kind: "Note from JobAdder", at: ago(400), by: null });
  });

  it("is not there with no live job and no contact, nor reads what the role may not", async () => {
    const get = reads({ apps: [app(1, "rejected", 2), app(2, "placed", 30)], notes: [note("transcript", ago(1))] });
    const { client } = renderWithClient(<CandidateBanner candidate={candidate} canEdit={false}
      whereNow={<WhereNow candidate={candidate} permissions={["pipeline:read", "notes:read"]} onMore={() => {}} now={NOW} />} />);
    // Both read and answered, and still nothing to show.
    await vi.waitFor(() => {
      expect(client.getQueryState(notesKey("candidate", candidate.id))?.status).toBe("success");
      expect(client.getQueryState(candidateApplicationsKey(candidate.id))?.status).toBe("success");
    });
    expect(screen.getByRole("region", { name: "Candidate" }).querySelector(".banner-now")).toBeNull();
    expect(get.mock.calls.map((c) => c[0]), "no emails:read, no interviews:read").not.toContain("/v1/emails");
    expect(liveApplications([app(1, "withdrawn", 1), app(2, "applied", 1)]).map((a) => a.id)).toEqual(["appl_2"]);
  });

  it("reads nothing of the pipeline, its stage names included, for a role without pipeline:read", async () => {
    const get = reads({ notes: [note("whatsapp", ago(2))] });
    renderWithClient(<WhereNow candidate={candidate} permissions={["notes:read"]} onMore={() => {}} now={NOW} />);
    expect(await screen.findByText("Last contact: WhatsApp 2 days ago, by Aisyah Rahman")).toBeTruthy();
    expect(get.mock.calls.map((c) => c[0])).toEqual(["/v1/notes"]);
  });

  it("says an email just written once it is sent, without opening the page again", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: NOW });
    try {
      let sent = false;
      const get = reads({ emails: () => [email("farid@example.com", ago(0.0001), sent ? "sent" : "queued")] });
      renderWithClient(<WhereNow candidate={candidate} permissions={["emails:read"]} onMore={() => {}} now={NOW} />);
      await vi.waitFor(() => { expect(get).toHaveBeenCalledTimes(1); });
      expect(screen.queryByText(/Last contact/), "still on its way").toBeNull();
      sent = true;
      await vi.advanceTimersByTimeAsync(3000);
      expect(await screen.findByText("Last contact: Email today, by Daniel Lee")).toBeTruthy();
      // Not asked again once sent, nor for one queued for later (an interview reminder written long ago).
      const asked = get.mock.calls.length;
      await vi.advanceTimersByTimeAsync(9000);
      expect(get.mock.calls.length).toBe(asked);
      expect(justQueued([email("farid@example.com", ago(1), "queued")], NOW)).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("the candidate page", () => {
  it("opens with where they are now under the name, and +N more opens the Jobs tab", async () => {
    const c = testCandidate();
    const apps = [app(1, "interview", 3, "Finance Manager"), app(2, "offer", 1), app(3, "applied", 2)];
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
      path === "/v1/candidates/{candidateId}" ? c : path === "/v1/settings/fields" ? testFieldSettings()
        : path === "/v1/candidates/{candidateId}/applications" ? { items: apps } : path === "/v1/pipeline/moves" ? { items: [] }
          : path === "/v1/me" ? testMe([...RECRUITER, "pipeline:read"]) : { items: [] },
    ))) as never);
    renderWithClient(<CandidateDetail id={c.id} permissions={[...RECRUITER, "pipeline:read"]} />);
    const banner = await screen.findByRole("region", { name: "Candidate" });
    const line = await within(banner).findByRole("list", { name: "Jobs they are on now" });
    expect(screen.getByRole("tab", { name: "Details" }).getAttribute("aria-selected"), "still opens on Details").toBe("true");
    expect(within(line).getAllByRole("link").map((l) => l.getAttribute("href"))).toEqual(["#/jobs/jo_2", "#/jobs/jo_1"]);
    fireEvent.click(within(line).getByRole("button", { name: "+1 more" }));
    const jobs = screen.getByRole("tab", { name: "Jobs" });
    expect(jobs.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement, "brought into view, on a phone too").toBe(jobs);
  });
});
