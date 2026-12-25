import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Permission, type Schemas } from "../../api/client";
import { failure, ok, renderWithClient, sentBody, testMe } from "../../test-utils";
import { CallNotesAside } from "../cvEditor/CallNotesAside";

const answer = (over: Partial<Schemas["AssistantAnswer"]>): Schemas["AssistantAnswer"] => ({
  id: "ask_1", people: [], actions: [], subjectType: "chat", subjectId: "me", kind: "question", question: "Shorter", status: "done", answer: "Short.",
  error: null, model: "m", read: null, createdAt: "2026-12-13T02:00:00Z", answeredAt: null, ...over,
});

let kept: Schemas["AssistantAnswer"][] = [];
/** The panel beside a formatted CV, as the editor shows it, inside something that closes on Escape. */
function beside({ permissions = ["assistant:use", "notes:read"] as Permission[], enabled = true } = {}) {
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(path === "/v1/me" ? ok(testMe(permissions))
    : path === "/v1/assistant" ? ok({ enabled, usedPercent: 10 }) : path === "/v1/assistant/answers" ? ok({ items: kept })
      : path === "/v1/notes" ? ok({ items: [], hiddenSensitive: 0 }) : ok({}))) as never);
  const closed = vi.fn();
  renderWithClient(<div onKeyDown={(e) => { if (e.key === "Escape") closed(); }}><CallNotesAside candidateId="cand_1" cvId="doc_1" /></div>);
  return closed;
}
const openBola = async () => { fireEvent.click(await screen.findByRole("radio", { name: "Bola" })); return screen.findByLabelText<HTMLTextAreaElement>("Ask Bola about this CV"); };

const copied = vi.fn();
beforeEach(() => { kept = []; copied.mockReset().mockResolvedValue(undefined); Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: copied } }); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); Reflect.deleteProperty(navigator, "clipboard"); });

describe("Bola beside the CV being edited (1.268.0)", () => {
  it("asks about the CV in the editor, whatever the words, and shows the answer there", async () => {
    beside();
    const box = await openBola();
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(answer({})));
    fireEvent.change(box, { target: { value: "Shorter" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(sentBody(post)).toEqual({ subjectType: "chat", subjectId: "me", kind: "question", question: "Shorter", candidateId: "cand_1", editingCvId: "doc_1" });
    expect(await screen.findByText("Short.")).toBeTruthy();
    expect(box.value).toBe("");
  });

  it("starts with what it can be asked, each in one press", async () => {
    beside();
    await openBola();
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(answer({})));
    fireEvent.click(await screen.findByRole("button", { name: "Find the mistakes" }));
    await waitFor(() => { expect(sentBody(post)).toMatchObject({ question: expect.stringMatching(/^Find the mistakes in this CV/) as string, editingCvId: "doc_1" }); });
  });

  it("copies an answer as it goes into the CV, and says where money is to be put back", async () => {
    kept = [answer({ answer: "- Runs payroll for **400 staff**\n- Cut costs by [amount removed]" })];
    beside();
    await openBola();
    fireEvent.click(await screen.findByRole("button", { name: "Copy" }));
    expect(await screen.findByText("Copied")).toBeTruthy();
    expect(copied).toHaveBeenCalledWith("Runs payroll for 400 staff\nCut costs by [amount removed]");
    expect(screen.getByText(/Money is hidden from me: put it back/)).toBeTruthy();
  });

  it("keeps what was typed on another tab and when it could not be sent; Escape leaves the editor open", async () => {
    const closed = beside();
    const box = await openBola();
    fireEvent.change(box, { target: { value: "Rewrite this part: ran payroll" } });
    fireEvent.keyDown(box, { key: "Escape" });
    expect(closed).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("radio", { name: "Call notes" }));
    expect(box.closest<HTMLElement>(".bola-beside")?.hidden).toBe(true);
    expect(await openBola()).toBe(box);
    expect(box.value).toBe("Rewrite this part: ran payroll");
    vi.spyOn(api, "POST").mockResolvedValue(failure("INTERNAL", "It did not work.", undefined, 500));
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText(/It did not work/)).toBeTruthy();
    expect(box.value).toBe("Rewrite this part: ran payroll");
  });

  it("is not offered to a role without the AI, and says so when the AI is off", async () => {
    beside({ permissions: ["notes:read"] });
    await screen.findByText(/No screening, update/);
    expect(screen.queryByRole("radio", { name: "Bola" })).toBeNull();
    cleanup();
    beside({ enabled: false });
    const box = await openBola();
    expect(await screen.findByText(/no AI provider is set up/)).toBeTruthy();
    fireEvent.change(box, { target: { value: "Shorter" } });
    expect(within(box.closest("form") as HTMLElement).getByRole<HTMLButtonElement>("button", { name: "Send" }).disabled).toBe(true);
  });

  it("says when no more fits", async () => {
    beside();
    const box = await openBola();
    expect(box.maxLength).toBe(4000);
    fireEvent.change(box, { target: { value: "x".repeat(4000) } });
    expect(screen.getByText(/Full: 4,000 characters fit/)).toBeTruthy();
  });
});
