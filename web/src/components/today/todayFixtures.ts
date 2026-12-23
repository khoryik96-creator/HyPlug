// Made-up Today rows for the list's tests (and a small server that keeps
// their marks, and what was done), one of each kind the preview showed.
import { vi } from "vitest";

import { api, type Permission } from "../../api/client";
import { ok, testMe } from "../../test-utils";
import type { TodayFinished, TodayItem, TodayList } from "./todayModel";

const text = (...parts: (string | [string])[]) => parts.map((p) => (typeof p === "string" ? { text: p, strong: false } : { text: p[0], strong: true }));
const hours = (n: number) => new Date(Date.now() - n * 3_600_000).toISOString();

/** What each row is about, as the server says it: sent back with Done. */
export const FACT = "2026-12-12T03:00:00.123456Z";

const rows: Omit<TodayItem, "fact">[] = [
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
    action: { kind: "screen", label: "Screen", href: "#/candidates/cand_aisyah" }, choices: ["done", "not_a_fit", "later"], doneSays: "Off your list. Aisyah Rahman stays at Applied.",
    refs: { candidateId: "cand_aisyah", applicationId: "appl_aisyah", applicationVersion: 1, jobId: "job_1" } },
  { key: "interview:iv_1", kind: "interview", category: "candidates", label: "Interview", at: hours(0), // begun just now: today at any hour
    title: text(["Priya Nair"], " · 1st interview for Finance Manager · Maju Foods Bhd"), why: "Today, 2:30 PM",
    action: { kind: "open", label: "Open", href: "#/candidates/cand_priya" }, choices: ["done"], doneSays: "Off your list. The interview stays as arranged.", refs: { candidateId: "cand_priya", interviewId: "iv_1" } },
  { key: "client_quiet:link_1", kind: "client_quiet", category: "clients", label: "Client quiet", at: hours(96),
    title: text(["Mei Tan"], " (Maju Foods Bhd) opened the Finance Manager shortlist ", ["4 days ago"], " and hasn't answered"), why: "3 candidates waiting on that link",
    action: { kind: "send_chaser", label: "Send chaser", href: "#/jobs/job_1" }, choices: ["done", "later", "stop"],
    doneSays: "Off your list. It is back if the client opens the link again and stays quiet.", refs: { jobId: "job_1", contactId: "cont_mei", linkId: "link_1" },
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
    action: { kind: "review", label: "Review", href: "#/automations" }, choices: ["done", "later"],
    doneSays: "Off your list. The 3 emails from \"Not progressing\" still wait for your OK.", refs: { automationId: "aut_1", jobId: "job_1" } },
  { key: "lead_follow_up:lead_1", kind: "lead_follow_up", category: "clients", label: "Follow up", at: hours(0), due: "2026-12-13",
    title: text("Follow up ", ["Sinar Kapital"], " about Accountant"), why: "Contacted 4 days ago · Follow-up 1 of 3",
    action: { kind: "send_follow_up", label: "Follow up", href: "#/leads/today" }, choices: ["done", "later", "stop"],
    doneSays: "The follow-up to Sinar Kapital counts as sent.", refs: { leadId: "lead_1", leadVersion: 4 }, draft: { subject: "Accountant", body: "Hi,\n\nFollowing up on the Accountant role." } },
];
export const ROWS: TodayItem[] = rows.map((r) => ({ ...r, fact: FACT }));

/** Something finished today, as the server words it. */
export const finishedOf = (it: TodayItem, how: TodayFinished["how"] = "done", doneAt = new Date().toISOString()): TodayFinished =>
  ({ key: it.key, kind: it.kind, label: it.label, title: it.title, how, doneAt, day: "2026-12-13", href: it.action.href, gone: false, canPutBack: how === "done" });

/** A list as the server answers it, from the rows still on it. */
export function listOf(items: TodayItem[], done = 6, putOff = 2, filter?: string, finished: TodayFinished[] = []): TodayList {
  const of = (c: string) => items.filter((i) => i.category === c).length;
  const shown = filter ? items.filter((i) => i.category === filter) : items;
  return {
    items: shown, total: shown.length, asOf: new Date().toISOString(), done: finished, doneToday: done, totalToday: done + items.length, putOff,
    counts: { all: items.length, candidates: of("candidates"), clients: of("clients"), approvals: of("approvals"), tasks: of("tasks") },
  };
}

type Call = [string, { params?: { query?: Record<string, unknown>; path?: Record<string, string> }; body?: Record<string, unknown> }?];

/** A server that keeps the marks: a row marked leaves the list, done today and put off count up, what is done is listed. */
export function serveToday(permissions: Permission[], rows: TodayItem[] = ROWS) {
  let left = [...rows];
  let finished: TodayFinished[] = [];
  let done = 6, putOff = 2;
  const get = vi.spyOn(api, "GET").mockImplementation(((...[path, init]: Call) => Promise.resolve(ok(
    path === "/v1/today" ? listOf(left, done, putOff, init?.params?.query?.category as string | undefined, init?.params?.query?.kind ? [] : finished)
      : path === "/v1/me" ? testMe(permissions)
        : path === "/v1/candidates/{candidateId}" ? { id: init?.params?.path?.candidateId, fullName: "Nurul Huda", email: "nurul@mail.example", phone: "+60 12-345 6789", altPhone: null }
          : { items: [], fields: [] },
  ))) as never);
  const post = vi.spyOn(api, "POST").mockImplementation(((...[path, init]: Call) => {
    const body = init?.body ?? {};
    if (path === "/v1/today/marks") {
      const it = left.find((i) => i.key === body.key);
      left = left.filter((i) => i.key !== body.key);
      if (body.mark === "done" || body.mark === "not_a_fit") {
        done++;
        if (it) finished = [finishedOf(it, body.mark === "not_a_fit" ? body.mark : it.kind === "lead_follow_up" ? "sent" : "done"), ...finished];
      }
      if (body.mark === "later" && body.later !== "later_today") putOff++;
      return Promise.resolve(ok({ key: body.key, mark: body.mark }));
    }
    return Promise.resolve(ok({ id: "x" }));
  }) as never);
  const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok({}));
  const del = vi.spyOn(api, "DELETE").mockImplementation(((...[, init]: Call) => {
    const key = init?.params?.query?.key;
    if (finished.some((f) => f.key === key)) done--;
    finished = finished.filter((f) => f.key !== key);
    left = rows.filter((r) => r.key === key || left.includes(r));
    return Promise.resolve({ data: undefined, error: undefined, response: new Response(null, { status: 204 }) });
  }) as never);
  return { get, post, patch, del };
}
