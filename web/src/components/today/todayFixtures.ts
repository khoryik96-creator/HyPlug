// Made-up Today rows for the list's tests (and a small server that keeps
// their marks), one of each kind the preview showed.
import { vi } from "vitest";

import { api, type Permission } from "../../api/client";
import { ok, testMe } from "../../test-utils";
import type { TodayItem, TodayList } from "./todayModel";

const text = (...parts: (string | [string])[]) => parts.map((p) => (typeof p === "string" ? { text: p, strong: false } : { text: p[0], strong: true }));
const hours = (n: number) => new Date(Date.now() - n * 3_600_000).toISOString();

export const ROWS: TodayItem[] = [
  { key: "offer_ends:off_1", kind: "offer_ends", category: "candidates", label: "Offer ends", at: hours(100), due: "2026-12-14",
    title: text(["Nurul Huda"], "'s offer for Finance Manager · Maju Foods Bhd ends ", ["tomorrow"]), why: "Sent 4 days ago, no answer yet",
    action: { kind: "call", label: "Call Nurul", href: "#/candidates/cand_nurul" }, choices: ["done", "later"],
    refs: { candidateId: "cand_nurul", applicationId: "appl_nurul", offerId: "off_1" } },
  { key: "client_answer:ans_1", kind: "client_answer", category: "clients", label: "Client answered", at: hours(0.5),
    title: text(["Maju Foods Bhd"], " approved ", ["Farid Hassan"], " for Finance Manager on the shortlist link"), why: "35 minutes ago · \"Can he start in January?\"",
    action: { kind: "tell", label: "Tell Farid", href: "#/candidates/cand_farid" }, choices: ["done", "later"],
    refs: { candidateId: "cand_farid", applicationId: "appl_farid", jobId: "job_1" },
    draft: { subject: "Good news about the Finance Manager role", body: "Hi Farid,\n\nGood news: Maju Foods Bhd would like to meet you for the Finance Manager role." } },
  { key: "new_applicant:appl_aisyah", kind: "new_applicant", category: "candidates", label: "New applicant", at: hours(2),
    title: text(["Aisyah Rahman"], " applied for Finance Manager · Maju Foods Bhd"), why: "2 hours ago, from the careers page",
    action: { kind: "screen", label: "Screen", href: "#/candidates/cand_aisyah" }, choices: ["not_a_fit", "later"],
    refs: { candidateId: "cand_aisyah", applicationId: "appl_aisyah", applicationVersion: 1, jobId: "job_1" } },
  { key: "interview:iv_1", kind: "interview", category: "candidates", label: "Interview", at: new Date(Date.now() + 3_600_000).toISOString(),
    title: text(["Priya Nair"], " · 1st interview for Finance Manager · Maju Foods Bhd"), why: "Today, 2:30 PM",
    action: { kind: "open", label: "Open", href: "#/candidates/cand_priya" }, choices: ["done"], refs: { candidateId: "cand_priya", interviewId: "iv_1" } },
  { key: "client_quiet:link_1", kind: "client_quiet", category: "clients", label: "Client quiet", at: hours(96),
    title: text(["Mei Tan"], " (Maju Foods Bhd) opened the Finance Manager shortlist ", ["4 days ago"], " and hasn't answered"), why: "3 candidates waiting on that link",
    action: { kind: "send_chaser", label: "Send chaser", href: "#/jobs/job_1" }, choices: ["later", "stop"], refs: { jobId: "job_1", contactId: "cont_mei", linkId: "link_1" },
    draft: { contactId: "cont_mei", contactName: "Mei Tan", to: "mei.tan@maju.example", subject: "Finance Manager: the shortlist I sent",
      body: "Hi Mei,\n\nAny thoughts on the 3 profiles I shared for the Finance Manager role?\n\nThank you," } },
  { key: "mention:note_1", kind: "mention", category: "candidates", label: "You were mentioned", at: hours(3),
    title: text(["Hafiz Osman"], " tagged you in a note on ", ["Siti Aminah"]), why: "3 hours ago",
    action: { kind: "reply", label: "Reply", href: "#/candidates/cand_siti?tab=activity&note=note_1" }, choices: ["done"], refs: { candidateId: "cand_siti", noteId: "note_1" } },
  { key: "task:task_1", kind: "task", category: "tasks", label: "Call back", at: hours(0), due: "2026-12-13",
    title: text("Call Ahmad back", " · ", ["Ahmad Faizal"]), why: "Due today",
    action: { kind: "call", label: "Call", href: "#/candidates/cand_ahmad" }, choices: ["done", "later"], refs: { taskId: "task_1", candidateId: "cand_ahmad" } },
  { key: "automation_approval:aut_1:job_1", kind: "automation_approval", category: "approvals", label: "To approve", at: hours(5),
    title: text(["3 emails"], " from \"Not progressing\" wait for your OK"), why: "Finance Manager · Maju Foods Bhd",
    action: { kind: "review", label: "Review", href: "#/automations" }, choices: ["later"], refs: { automationId: "aut_1", jobId: "job_1" } },
  { key: "lead_follow_up:lead_1", kind: "lead_follow_up", category: "clients", label: "Follow up", at: hours(0), due: "2026-12-13",
    title: text("Follow up ", ["Sinar Kapital"], " about Accountant"), why: "Contacted 4 days ago · Follow-up 1 of 3",
    action: { kind: "send_follow_up", label: "Follow up", href: "#/leads/today" }, choices: ["done", "later", "stop"],
    refs: { leadId: "lead_1", leadVersion: 4 }, draft: { subject: "Accountant", body: "Hi,\n\nFollowing up on the Accountant role." } },
];

/** A list as the server answers it, from the rows still on it. */
export function listOf(items: TodayItem[], done = 6, putOff = 2, filter?: string): TodayList {
  const of = (c: string) => items.filter((i) => i.category === c).length;
  const shown = filter ? items.filter((i) => i.category === filter) : items;
  return {
    items: shown, total: shown.length, asOf: new Date().toISOString(), doneToday: done, totalToday: done + items.length, putOff,
    counts: { all: items.length, candidates: of("candidates"), clients: of("clients"), approvals: of("approvals"), tasks: of("tasks") },
  };
}

type Call = [string, { params?: { query?: Record<string, unknown>; path?: Record<string, string> }; body?: Record<string, unknown> }?];

/** A server that keeps the marks: a row marked leaves the list, done today and put off count up. */
export function serveToday(permissions: Permission[], rows: TodayItem[] = ROWS) {
  let left = [...rows];
  let done = 6, putOff = 2;
  const get = vi.spyOn(api, "GET").mockImplementation(((...[path, init]: Call) => Promise.resolve(ok(
    path === "/v1/today" ? listOf(left, done, putOff, init?.params?.query?.category as string | undefined)
      : path === "/v1/me" ? testMe(permissions)
        : path === "/v1/candidates/{candidateId}" ? { id: init?.params?.path?.candidateId, fullName: "Nurul Huda", email: "nurul@mail.example", phone: "+60 12-345 6789", altPhone: null }
          : { items: [], fields: [] },
  ))) as never);
  const post = vi.spyOn(api, "POST").mockImplementation(((...[path, init]: Call) => {
    const body = init?.body ?? {};
    if (path === "/v1/today/marks") {
      left = left.filter((i) => i.key !== body.key);
      if (body.mark === "done") done++;
      if (body.mark === "later" && body.later !== "later_today") putOff++;
      return Promise.resolve(ok({ key: body.key, mark: body.mark }));
    }
    return Promise.resolve(ok({ id: "x" }));
  }) as never);
  const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok({}));
  const del = vi.spyOn(api, "DELETE").mockImplementation((() => {
    left = [...rows];
    return Promise.resolve({ data: undefined, error: undefined, response: new Response(null, { status: 204 }) });
  }) as never);
  return { get, post, patch, del };
}
