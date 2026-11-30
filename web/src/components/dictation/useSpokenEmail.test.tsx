import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import { ok, renderWithClient, testMe } from "../../test-utils";
import { RichEditor } from "../clientEmail/RichEditor";
import { useSpokenEmail } from "./useSpokenEmail";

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
function server({ aiOn = true, tidied = TIDIED, failed = false }: { aiOn?: boolean; tidied?: string | null; failed?: boolean } = {}) {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ id: "dic_1", status: "reading" }), { status: 202 }));
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/me" ? testMe(["dictations:create", "assistant:use"])
      : path === "/v1/assistant" ? { enabled: aiOn, used: 0, limit: 100 }
        : path === "/v1/assistant/email-drafts/{draftId}"
          ? { id: "aem_1", status: failed ? "failed" : "done", subject: failed || !tidied ? null : "Today's call", body: failed ? null : tidied,
            error: failed ? "the provider timed out" : null, createdAt: "" }
          : { id: "dic_1", status: "done", text: SAID },
  ))) as never);
  return vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "aem_1", status: "queued", subject: null, body: null, error: null, createdAt: "" }));
}

function Email({ start = "" }: { start?: string }) {
  const [html, setHtml] = useState(start);
  const [reset, setReset] = useState(0);
  const [subject, setSubject] = useState("");
  const [inserting, setInserting] = useState<{ id: number; html: string } | undefined>();
  const spoken = useSpokenEmail({
    recipient: "candidate", names: { them: "Nurul Huda", me: "Ahmad Ali" }, html, subject, canSpeak: true,
    insert: (h) => { setInserting((v) => ({ id: (v?.id ?? 0) + 1, html: h })); },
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

    expect(shown()).toBe("<p>Hi Nurul,</p><p>Thank you for the call today. The allowance is 600.</p><p>Best regards,<br>Ahmad Ali</p>");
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
    expect(shown()).toBe("<p>Dear Nurul,</p>Thank you for the call today.<br><br>The allowance is 600.");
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
    expect(shown()).not.toContain("data-spoken");
  });
});
