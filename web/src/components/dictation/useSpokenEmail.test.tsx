import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import { failure, ok, renderWithClient, testMe } from "../../test-utils";
import { RichEditor } from "../clientEmail/RichEditor";
import { away } from "./callFakes";
import { TIDY_WAIT_MS, useSpokenEmail } from "./useSpokenEmail";

class FakeRecorder {
  static isTypeSupported = (t: string) => t === "audio/webm;codecs=opus";
  state = "inactive";
  mimeType = "audio/webm;codecs=opus";
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  start() { this.state = "recording"; }
  stop() {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob(["opus"], { type: "audio/webm" }) });
    this.onstop?.();
  }
}

const SAID = "Hi Nurul, thanks for the call today. The allowance is 600, call me on 012-345 6789.";

/** The server: the speech read as SAID; the AI on (or off), writing `tidied` (or failing). */
const TIDIED = "Hi ⟦NAME⟧,\n\nThank you for the call today. The allowance is ⟦2⟧.\n\nBest regards,\n⟦ME⟧";
function server({ aiOn = true, tidied = TIDIED, failed = false, said = SAID, meAfter = 0, written = () => true }: {
  aiOn?: boolean; tidied?: string | null; failed?: boolean; said?: string;
  /** How long the server takes to say who is signed in. */
  meAfter?: number;
  /** Whether the AI has answered yet. */
  written?: () => boolean;
} = {}) {
  vi.spyOn(globalThis, "fetch").mockImplementation(() => Promise.resolve(new Response(JSON.stringify({ id: "dic_1", status: "reading" }), { status: 202 })));
  vi.spyOn(api, "GET").mockImplementation(((path: string) => (path === "/v1/me"
    ? new Promise((r) => { setTimeout(() => { r(ok(testMe(["dictations:create", "assistant:use"]))); }, meAfter); })
    : Promise.resolve(ok(
      path === "/v1/assistant" ? { enabled: aiOn, used: 0, limit: 100 }
      : path === "/v1/assistant" ? { enabled: aiOn, used: 0, limit: 100 }
        : path === "/v1/assistant/email-drafts/{draftId}"
          ? !written() ? { id: "aem_1", status: "queued", subject: null, body: null, error: null, createdAt: "" } : { id: "aem_1", status: failed ? "failed" : "done", subject: failed || !tidied ? null : "Today's call", body: failed ? null : tidied,
            error: failed ? "the provider timed out" : null, createdAt: "" }
          : { id: "dic_1", status: "done", text: said },
    )))) as never);
  return vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "aem_1", status: "queued", subject: null, body: null, error: null, createdAt: "" }));
}

function Email({ start = "", me = "Ahmad Ali" }: { start?: string; me?: string }) {
  const [html, setHtml] = useState(start);
  const [reset, setReset] = useState(0);
  const [subject, setSubject] = useState("");
  const [inserting, setInserting] = useState<{ id: number; html: string; spaced?: boolean } | undefined>();
  const spoken = useSpokenEmail({
    recipient: "candidate", names: { them: "Nurul Huda", ...(me ? { me } : {}) }, html, subject, canSpeak: true,
    insert: (h, spaced) => { setInserting((v) => ({ id: (v?.id ?? 0) + 1, html: h, ...(spaced ? { spaced } : {}) })); },
    replace: (h) => { setHtml(h); setReset((n) => n + 1); }, setSubject,
  });
  return (
    <>
      <label>Subject<input value={subject} onChange={(e) => { setSubject(e.target.value); }} /></label>
      {spoken.mic}
      <RichEditor compact html={html} resetKey={reset} onChange={setHtml} inserting={inserting} readOnly={spoken.tidying} />
      {spoken.bar}
      <output data-testid="message">{html}</output>
    </>
  );
}

async function speak() {
  fireEvent.click(await screen.findByRole("button", { name: "Speak the message" }));
  fireEvent.click(await screen.findByRole("button", { name: "Stop and write it in the message" }));
}
const go = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const message = () => screen.getByTestId("message").textContent;
const shown = () => screen.getByRole("textbox", { name: "Message" }).innerHTML;

beforeEach(() => {
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true, value: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] }) },
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("speaking an email", () => {
  it("writes what was said as the whole email, keeping names and every number from the AI, and Undo puts it back as said", async () => {
    const post = server();
    renderWithClient(<Email />);
    await speak();
    await waitFor(() => { expect(screen.getByText("Tidied by AI")).toBeTruthy(); }, { timeout: 8000 });

    const [path, init] = post.mock.calls[0] as unknown as [string, { body: Record<string, string> }];
    expect(path).toBe("/v1/assistant/email-drafts");
    expect(init.body).toMatchObject({ mode: "improve", style: "spoken", recipient: "candidate" });
    // One sentence a line; the name, the phone number and every number held back.
    expect(init.body.draft).toBe("Hi ⟦NAME⟧, thanks for the call today.\nThe allowance is ⟦2⟧, call me on ⟦1⟧.");
    expect(init.body.draft).not.toMatch(/600|Nurul|012/);

    await waitFor(() => { expect(shown()).toBe("<p>Hi Nurul,</p><p>Thank you for the call today. The allowance is 600.</p><p>Best regards,<br>Ahmad Ali</p>"); }); // the editor shows it once it has redrawn
    expect(screen.getByLabelText<HTMLInputElement>("Subject").value).toBe("Today's call"); // it had none

    fireEvent.click(screen.getByRole("button", { name: "Undo (as spoken)" }));
    expect(message()).toBe(SAID);
    expect(screen.getByLabelText<HTMLInputElement>("Subject").value).toBe("");
    expect(screen.queryByText("Tidied by AI")).toBeNull();
  });

  it("keeps a subject typed after the AI gave one when Undo is pressed", async () => {
    server();
    renderWithClient(<Email />);
    await speak();
    await waitFor(() => { expect(screen.getByText("Tidied by AI")).toBeTruthy(); }, { timeout: 8000 });
    fireEvent.change(screen.getByLabelText("Subject"), { target: { value: "Finance Manager role" } });
    fireEvent.click(screen.getByRole("button", { name: "Undo (as spoken)" }));
    expect(message()).toBe(SAID);
    expect(screen.getByLabelText<HTMLInputElement>("Subject").value).toBe("Finance Manager role");
  });

  it("says at once when the AI wrote nothing, keeping the words as said", async () => {
    server({ tidied: null });
    renderWithClient(<Email />);
    await speak();
    expect((await screen.findByRole("alert", {}, { timeout: 5000 })).textContent).toContain("The AI wrote nothing: kept as you said it.");
    expect(message()).toBe(SAID);
  });

  it("tidies a passage said into an email being written, without a greeting, where it was said", async () => {
    const post = server({ tidied: "Thank you for the call today.\n\nThe allowance is ⟦2⟧." });
    renderWithClient(<Email start="<p>Dear Nurul,</p>" />);
    await speak();
    await waitFor(() => { expect(screen.getByText("Tidied by AI")).toBeTruthy(); }, { timeout: 8000 });
    expect((post.mock.calls[0] as unknown as [string, { body: { style: string } }])[1].body.style).toBe("spoken_part");
    await waitFor(() => { expect(shown()).toBe("<p>Dear Nurul,</p>Thank you for the call today.<br><br>The allowance is 600."); }); // the editor shows it once it has redrawn
    expect(screen.getByLabelText<HTMLInputElement>("Subject").value).toBe(""); // a passage gives no subject
  });

  it("keeps the words as said when the AI is off, without asking it", async () => {
    const post = server({ aiOn: false });
    renderWithClient(<Email />);
    await speak();
    await waitFor(() => { expect(message()).toBe(SAID); }, { timeout: 8000 });
    expect(post).not.toHaveBeenCalled();
    expect(screen.queryByText(/Tidying|Tidied/)).toBeNull();
  });

  it("keeps the words as said, and says why, when the AI could not tidy them", async () => {
    server({ failed: true });
    renderWithClient(<Email />);
    await speak();
    expect((await screen.findByRole("alert", {}, { timeout: 8000 })).textContent).toContain("The AI could not tidy it (the provider timed out): kept as you said it.");
    expect(message()).toBe(SAID);
    await waitFor(() => { expect(shown()).not.toContain("data-spoken"); }); // the editor shows it once it has redrawn
  });

  it("keeps the words as said when the AI fails before they are in the message", async () => {
    server();
    vi.spyOn(api, "POST").mockResolvedValue(failure("ASSISTANT_LIMIT_REACHED", "no AI allowance left", undefined, 429)); // at once: before the words are drawn in
    renderWithClient(<Email />);
    await speak();
    expect((await screen.findByRole("alert", {}, { timeout: 8000 })).textContent).toContain("The AI could not tidy it (no AI allowance left)");
    await waitFor(() => { expect(message()).toBe(SAID); });
    await waitFor(() => { expect(shown()).not.toContain("data-spoken"); }, { timeout: 3000 });
  });

  it("writes the email when HyPlug is away for 20 seconds meanwhile (an update), asked of the AI once", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let written = false;
    const post = server({ written: () => written });
    let down = false;
    away(() => down);
    renderWithClient(<Email />);
    await speak();
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(1); }, { timeout: 5000 });
    await go(2000);
    down = true;
    await go(10_000);
    written = true; // while HyPlug is away
    await go(10_000);
    expect(screen.getByText(/Tidying what you said/), "the screen goes on as before").toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    down = false;
    await go(2000); // asked every 1.5 seconds
    expect(screen.getByText("Tidied by AI")).toBeTruthy();
    expect(message()).toContain("Thank you for the call today. The allowance is 600.");
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("writes the email when HyPlug is away for 40 seconds as it is sent to the AI; not sent after Keep as said", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const post = server();
    let down = true;
    away((path) => down && path === "/v1/assistant/email-drafts");
    renderWithClient(<Email />);
    await speak();
    await waitFor(() => { expect(post).toHaveBeenCalled(); }, { timeout: 5000 });
    await go(40_000);
    expect(screen.getByText(/Tidying what you said/), "the screen goes on as before").toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    const tries = post.mock.calls.length;
    down = false;
    await go(10_000); // tried every 15 seconds by now
    expect(screen.getByText("Tidied by AI")).toBeTruthy();
    expect(message()).toContain("Thank you for the call today. The allowance is 600.");
    expect(post, "sent once more, then not again").toHaveBeenCalledTimes(tries + 1);

    down = true;
    await speak();
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(tries + 2); }, { timeout: 5000 });
    fireEvent.click(screen.getByRole("button", { name: "Keep as said" }));
    down = false;
    await go(10_000);
    expect(post, "nobody would read it, and it would be paid for").toHaveBeenCalledTimes(tries + 2);
  });

  it("keeps the words as said when the AI does not answer in its time, saying so", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const post = server({ written: () => false });
    renderWithClient(<Email />);
    await speak();
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(1); }, { timeout: 5000 });
    await go(TIDY_WAIT_MS - 5000);
    expect(screen.getByText(/Tidying what you said/)).toBeTruthy();
    await go(7000);
    expect(screen.getByRole("alert").textContent).toContain("The AI took too long: kept as you said it.");
    expect(message()).toBe(SAID);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("writes a whole email without a sign-off when the message has a signature, above it", async () => {
    const post = server({ tidied: "Hi ⟦NAME⟧,\n\nThank you for the call today." });
    renderWithClient(<Email start='<p><br></p><div data-signature="">Ahmad Ali</div>' />);
    await speak();
    await waitFor(() => { expect(screen.getByText("Tidied by AI")).toBeTruthy(); }, { timeout: 8000 });
    const { body } = (post.mock.calls[0] as unknown as [string, { body: Record<string, string> }])[1];
    expect(body.style).toBe("spoken_signed");
    expect(body.instruction).toBeUndefined(); // not told as "what the recruiter wants to say"
    await waitFor(() => { expect(shown()).toBe('<p><br></p><p>Hi Nurul,</p><p>Thank you for the call today.</p><div data-signature="">Ahmad Ali</div>'); }); // the editor shows it once it has redrawn
  });

  it("puts the words above the signature when no place in the message was chosen (the AI off)", async () => {
    server({ aiOn: false });
    renderWithClient(<Email start='<div data-signature="">Ahmad Ali</div>' />);
    await speak();
    await waitFor(() => { expect(message()).toContain(SAID); }, { timeout: 8000 });
    expect(shown()).toBe(`<p>${SAID}</p><div data-signature="">Ahmad Ali</div>`);
  });

  it("waits to know who is signed in before sending, so their name said is kept from the AI", async () => {
    const post = server({ said: "This is Demo from Hyppies.", meAfter: 2500 });
    renderWithClient(<Email me="" />);
    await speak();
    await waitFor(() => { expect(post).toHaveBeenCalled(); }, { timeout: 8000 });
    expect((post.mock.calls[0] as unknown as [string, { body: { draft: string } }])[1].body.draft).toBe("This is ⟦ME⟧ from Hyppies.");
  }, 12000);

  it("no longer offers Undo once the tidied email's look is changed (Undo would lose it)", async () => {
    server();
    renderWithClient(<Email />);
    await speak();
    const editor = screen.getByRole("textbox", { name: "Message" });
    // "Tidied by AI" can show a moment before the tidied words are in the box: changed before then, the
    // change found nothing to centre, or was written over (CI, 1.133.1). Waited for both.
    await waitFor(() => {
      expect(screen.getByText("Tidied by AI")).toBeTruthy();
      expect(editor.innerHTML).toContain("<p>Thank you");
    }, { timeout: 8000 });
    editor.innerHTML = editor.innerHTML.replace("<p>Thank you", '<p style="text-align: center">Thank you'); // centred: the same words
    expect(editor.innerHTML).toContain("text-align: center");
    fireEvent.input(editor);
    await waitFor(() => { expect(screen.queryByText("Tidied by AI")).toBeNull(); }, { timeout: 4000 });
  }, 15_000); // its waits are longer than a test's usual 5 seconds
});
