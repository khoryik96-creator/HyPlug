// A record dropped on Bola's ball or its open chat (1.225.0): one fixed question, the dropped record its only context.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Permission } from "../../api/client";
import { ok, renderWithClient, sentBody } from "../../test-utils";
import { ROWS_TYPE } from "../folders/useFolders";
import { Bola } from "./Bola";
import { RECORD_TYPE } from "./bolaDrop";

vi.mock("../dictation/Dictate", () => ({ DictateButton: () => null }));

const ALLOWED: Permission[] = ["assistant:use"];
const ORIGIN = window.location.origin;
const CANDIDATE_Q = "Summarise this candidate and match them to my open jobs";

function serve(enabled = true) {
  vi.spyOn(api, "GET").mockImplementation(((path: string) => {
    if (path === "/v1/assistant") return Promise.resolve(ok({ enabled, usedPercent: 10 }));
    if (path === "/v1/assistant/answers") return Promise.resolve(ok({ items: [] }));
    return Promise.reject(new Error(`unexpected GET ${path}`));
  }) as never);
}
const answer = (id: string, question: string) =>
  ({ id, subjectType: "chat", subjectId: "me", kind: "question", question, status: "queued", answer: null, error: null, people: [], actions: [], createdAt: new Date().toISOString() });
/** POST /v1/assistant/answers answers each question asked, queued. */
const answering = () => vi.spyOn(api, "POST").mockImplementation(((_: string, init: { body: { question: string } }) =>
  Promise.resolve(ok(answer(`a${String(Math.random()).slice(2, 8)}`, init.body.question)))) as never);

/** A drop's data: the types it carries and their values. */
const carrying = (items: Record<string, string>) => ({ types: Object.keys(items), getData: (t: string) => items[t] ?? "", dropEffect: "" });
const link = (hash: string) => carrying({ "text/uri-list": `${ORIGIN}/${hash}`, "text/plain": `${ORIGIN}/${hash}` });
const grip = (rec: object) => carrying({ [RECORD_TYPE]: JSON.stringify(rec), "text/uri-list": `${ORIGIN}/#/candidates/cand_7k2` });
function dropOn(el: HTMLElement, dataTransfer: ReturnType<typeof carrying>) {
  fireEvent.dragEnter(el, { dataTransfer });
  fireEvent.dragOver(el, { dataTransfer });
  fireEvent.drop(el, { dataTransfer });
}
const ballOf = () => screen.getByRole("button", { name: "Bola" });

// Reduced motion: a thrown ball rests where it is let go.
function calm() {
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduce"), media: q, addEventListener: () => {}, removeEventListener: () => {} }));
}

beforeEach(() => { localStorage.removeItem("hyplug.bola.spot"); localStorage.removeItem("hyplug.bola.side"); window.location.hash = ""; calm(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); window.location.hash = ""; });

describe("dropping a record on Bola", () => {
  it("lights the ball for a link, not for files, and a dropped candidate opens the chat and asks about them alone", async () => {
    serve();
    const post = answering();
    window.location.hash = "#/jobs/jo_1"; // a job's page is open: never sent with the dropped candidate
    renderWithClient(<Bola permissions={ALLOWED} />);
    const ball = ballOf();
    expect(fireEvent.dragOver(ball, { dataTransfer: carrying({ Files: "" }) }), "files are not taken").toBe(true);
    expect(ball.className).not.toContain("drop-over");
    expect(fireEvent.dragOver(ball, { dataTransfer: link("#/candidates/cand_7k2") }), "a link may be a record").toBe(false);
    expect(ball.className).toContain("drop-over");
    fireEvent.drop(ball, { dataTransfer: link("#/candidates/cand_7k2") });
    expect(ballOf().className).not.toContain("drop-over");
    expect(await screen.findByRole("dialog", { name: "Bola" })).toBeTruthy();
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(1); });
    expect(sentBody(post)).toEqual({ subjectType: "chat", subjectId: "me", kind: "question", question: CANDIDATE_Q, candidateId: "cand_7k2", dropped: true });
    expect(await screen.findByText("Dropped: candidate")).toBeTruthy();
  });

  it("sends a dropped job as the job alone while a candidate's page is open, and a dropped CV with its candidate", async () => {
    serve();
    const post = answering();
    window.location.hash = "#/candidates/cand_9";
    renderWithClient(<Bola permissions={ALLOWED} />);
    dropOn(ballOf(), link("#/jobs/jo_1"));
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(1); });
    expect(sentBody(post)).toEqual({ subjectType: "chat", subjectId: "me", kind: "question", question: "Find candidates for this job", onScreen: { type: "job", id: "jo_1" }, dropped: true });
    const chat = await screen.findByRole("dialog", { name: "Bola" });
    dropOn(chat, grip({ kind: "document", id: "doc_1a", candidateId: "cand_7k2", label: "Arif Rahman CV.pdf" }));
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(2); });
    expect(sentBody(post, 1)).toEqual({ subjectType: "chat", subjectId: "me", kind: "question",
      question: "Summarise this CV and match this candidate to my open jobs", candidateId: "cand_7k2", documentId: "doc_1a", dropped: true });
    dropOn(chat, link("#/companies/comp_3"));
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(3); });
    expect(sentBody(post, 2)).toMatchObject({ question: "How are we doing with this client?", onScreen: { type: "company", id: "comp_3" } });
    dropOn(chat, link("#/contacts/cont_4q/calls/bd"));
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(4); });
    expect(sentBody(post, 3)).toMatchObject({ question: "What roles is this contact hiring for?", onScreen: { type: "contact", id: "cont_4q" } });
  });

  it("takes a drop on the open chat while the thrown ball steps aside for it, and asks once under StrictMode", async () => {
    serve();
    const post = answering();
    renderWithClient(<StrictMode><Bola permissions={ALLOWED} /></StrictMode>);
    fireEvent.pointerDown(ballOf(), { clientX: 300, clientY: 20, button: 0, pointerType: "mouse", timeStamp: 1000 });
    fireEvent.pointerMove(window, { clientX: 320, clientY: 60, timeStamp: 1016 });
    fireEvent.pointerMove(window, { clientX: 200, clientY: 500, timeStamp: 1032 });
    fireEvent.pointerUp(window, { clientX: 200, clientY: 500, timeStamp: 1048 });
    await new Promise((r) => { setTimeout(r, 550); }); // past the drag's own clicks
    fireEvent.doubleClick(ballOf());
    const chat = await screen.findByRole("dialog", { name: "Bola" });
    await within(chat).findByText("Ready · drop a record or ask");
    expect(screen.queryByRole("button", { name: "Bola" }), "the thrown ball is hidden behind the open chat").toBeNull();
    fireEvent.dragOver(chat, { dataTransfer: link("#/candidates/cand_7k2") });
    expect(chat.className).toContain("drop-over");
    fireEvent.drop(chat, { dataTransfer: link("#/candidates/cand_7k2") });
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(1); });
    await new Promise((r) => { setTimeout(r, 50); });
    expect(post, "asked once, not twice").toHaveBeenCalledTimes(1);
    expect(chat.className).not.toContain("drop-over");
  });

  it("waits while a question is being sent, then asks about the dropped record", async () => {
    serve();
    let done: (v: unknown) => void = () => undefined;
    const post = vi.spyOn(api, "POST").mockReturnValueOnce(new Promise((r) => { done = r; }))
      .mockResolvedValue(ok(answer("a2", CANDIDATE_Q)));
    renderWithClient(<Bola permissions={ALLOWED} />);
    fireEvent.doubleClick(ballOf());
    const chat = await screen.findByRole("dialog", { name: "Bola" });
    await within(chat).findByText("Ready · drop a record or ask");
    const box = within(chat).getByLabelText("Ask Bola");
    fireEvent.change(box, { target: { value: "Who to call today?" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(1); });
    dropOn(chat, link("#/candidates/cand_7k2"));
    await new Promise((r) => { setTimeout(r, 30); });
    expect(post, "not while the chat is busy").toHaveBeenCalledTimes(1);
    await act(async () => { done(ok(answer("a1", "Who to call today?"))); await Promise.resolve(); });
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(2); });
    expect(sentBody(post, 1)).toMatchObject({ question: CANDIDATE_Q, candidateId: "cand_7k2" });
  });

  it("with the AI off, says so and sends nothing", async () => {
    serve(false);
    const post = vi.spyOn(api, "POST");
    renderWithClient(<Bola permissions={ALLOWED} />);
    dropOn(ballOf(), link("#/candidates/cand_7k2"));
    expect(await screen.findByText("The AI is off, so Bola cannot read what you dropped.")).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
  });

  it("asks for one at a time when several folder rows are dropped, takes one row, and refuses links from elsewhere", async () => {
    serve();
    const post = answering();
    renderWithClient(<Bola permissions={ALLOWED} />);
    dropOn(ballOf(), carrying({ [ROWS_TYPE]: JSON.stringify(["cand_1", "cand_2"]) }));
    const chat = await screen.findByRole("dialog", { name: "Bola" });
    expect(await within(chat).findByText("Drop one candidate, CV, job, company or contact at a time.")).toBeTruthy();
    dropOn(chat, carrying({ "text/uri-list": "https://elsewhere.example/#/candidates/cand_7k2" }));
    expect(await within(chat).findByText("Bola takes HyPlug records only.")).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
    dropOn(chat, carrying({ [ROWS_TYPE]: JSON.stringify(["comp_3"]) }));
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(1); });
    expect(sentBody(post)).toMatchObject({ question: "How are we doing with this client?", onScreen: { type: "company", id: "comp_3" } });
    expect(within(chat).queryByText("Bola takes HyPlug records only."), "the note goes with the next drop").toBeNull();
  });

  it("leaves plain text dragged into the chat's box to land there, refusing nothing", async () => {
    serve();
    const post = answering();
    renderWithClient(<Bola permissions={ALLOWED} />);
    fireEvent.doubleClick(ballOf());
    const chat = await screen.findByRole("dialog", { name: "Bola" });
    await within(chat).findByText("Ready · drop a record or ask");
    const box = within(chat).getByLabelText("Ask Bola");
    expect(fireEvent.drop(box, { dataTransfer: carrying({ "text/plain": "Senior Auditor, Big Four" }) }), "the box takes the text as usual").toBe(true);
    await new Promise((r) => { setTimeout(r, 30); });
    expect(within(chat).queryByText("Bola takes HyPlug records only.")).toBeNull();
    expect(post).not.toHaveBeenCalled();
  });

  it("grows the ball while a record is dragged anywhere, and shows the name dropped beside the question, never sending it", async () => {
    serve();
    const post = answering();
    renderWithClient(<Bola permissions={ALLOWED} />);
    fireEvent.dragStart(document.body, { dataTransfer: carrying({ "text/uri-list": `${ORIGIN}/#/jobs/jo_1` }) });
    expect(ballOf().className).toContain("drop-ready");
    fireEvent.dragEnd(document.body);
    expect(ballOf().className).not.toContain("drop-ready");
    fireEvent.dragStart(document.body, { dataTransfer: carrying({ Files: "" }) });
    expect(ballOf().className, "a file is no record").not.toContain("drop-ready");
    dropOn(ballOf(), grip({ kind: "candidate", id: "cand_7k2", label: "Dana Lim" }));
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(1); });
    expect(JSON.stringify(sentBody(post))).not.toContain("Dana Lim");
    const chip = await screen.findByText("Dropped: Dana Lim");
    expect(chip.closest(".bola-msg.you")?.textContent).toBe(`Dropped: Dana Lim${CANDIDATE_Q}`);
  });

  it("marks a drop as dropped, and a typed follow-up carries no drop: the server remembers it (1.240.0)", async () => {
    serve();
    const post = answering();
    renderWithClient(<Bola permissions={ALLOWED} />);
    dropOn(ballOf(), grip({ kind: "candidate", id: "cand_7k2", label: "Dana Lim" }));
    const chat = await screen.findByRole("dialog", { name: "Bola" });
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(1); });
    expect(sentBody(post)).toMatchObject({ candidateId: "cand_7k2", dropped: true });
    const box = within(chat).getByLabelText("Ask Bola");
    fireEvent.change(box, { target: { value: "What's her notice period?" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(2); });
    expect(sentBody(post, 1)).toEqual({ subjectType: "chat", subjectId: "me", kind: "question", question: "What's her notice period?" });
  });

  it("asks two quick drops in turn, each with its own record, says one at a time past three, and forgets them on close", async () => {
    serve();
    const sent: ((v: unknown) => void)[] = [];
    const post = vi.spyOn(api, "POST").mockImplementation(((_: string, init: { body: { question: string } }) =>
      new Promise((r) => { sent.push(() => { r(ok(answer(`a${String(sent.length)}`, init.body.question))); }); })) as never);
    renderWithClient(<Bola permissions={ALLOWED} />);
    dropOn(ballOf(), grip({ kind: "candidate", id: "cand_7k2", label: "Dana Lim" }));
    const chat = await screen.findByRole("dialog", { name: "Bola" });
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(1); });
    dropOn(chat, link("#/candidates/cand_9")); // dropped while the first is still being sent
    dropOn(chat, link("#/candidates/cand_10"));
    dropOn(chat, link("#/candidates/cand_11"));
    expect(await within(chat).findByText("Drop one candidate, CV, job, company or contact at a time."), "a 4th waiting").toBeTruthy();
    await act(async () => { sent[0]?.(undefined); await Promise.resolve(); });
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(2); });
    expect(sentBody(post, 1)).toMatchObject({ candidateId: "cand_9", dropped: true });
    await act(async () => { sent[1]?.(undefined); await Promise.resolve(); });
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(3); });
    expect(sentBody(post, 2)).toMatchObject({ candidateId: "cand_10", dropped: true });
    expect(sentBody(post)).toMatchObject({ candidateId: "cand_7k2" });
    fireEvent.click(within(chat).getByRole("button", { name: "Back to a ball" }));
    await act(async () => { sent[2]?.(undefined); await Promise.resolve(); });
    await new Promise((r) => { setTimeout(r, 30); });
    expect(post, "closed: the drop still waiting is forgotten").toHaveBeenCalledTimes(3);
  });

  it("shows the Dropped chip again after a reload, from the server's dropped", async () => {
    const done = (id: string, question: string, dropped: object) => ({ ...answer(id, question), status: "done", answer: "Noted.",
      people: [{ label: "Candidate 1", candidateId: "cand_7k2", name: "Dana Lim" }], dropped });
    vi.spyOn(api, "GET").mockImplementation(((path: string) => {
      if (path === "/v1/assistant") return Promise.resolve(ok({ enabled: true, usedPercent: 10 }));
      if (path === "/v1/assistant/answers") return Promise.resolve(ok({ items: [
        done("reload-2", "Find candidates for this job", { kind: "job", id: "jo_1" }),
        { ...done("reload-1", CANDIDATE_Q, { kind: "candidate", id: "cand_7k2" }), createdAt: new Date(Date.now() - 60000).toISOString() },
      ] }));
      return Promise.reject(new Error(`unexpected GET ${path}`));
    }) as never);
    renderWithClient(<Bola permissions={ALLOWED} />);
    fireEvent.doubleClick(ballOf());
    expect(await screen.findByText("Dropped: Dana Lim")).toBeTruthy();
    expect(await screen.findByText("Dropped: job")).toBeTruthy();
  });
});
