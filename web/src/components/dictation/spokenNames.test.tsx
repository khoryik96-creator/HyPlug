// An email said aloud keeps the people it names from the AI in the Outlook
// editor (the candidate whose page it was opened from) and in a contact's
// email (the candidates put in it), however the speech reader writes them.
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import { ok, renderWithClient, testMe } from "../../test-utils";
import { EmailComposer } from "../EmailComposer";
import { OutlookDraftEditor } from "../outlook/OutlookDraftEditor";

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

const devices = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
beforeAll(() => {
  if (typeof HTMLDialogElement.prototype.showModal !== "function") {
    Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value(this: HTMLDialogElement) { this.open = true; } });
  }
});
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
  if (devices) Object.defineProperty(navigator, "mediaDevices", devices);
  else Reflect.deleteProperty(navigator, "mediaDevices");
});

/** The server: the words read as `said`; the AI on; the candidates' names as their fields. */
function server(said: string) {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ id: "dic_1", status: "reading" }), { status: 202 }));
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/me" ? testMe(["dictations:create", "assistant:use", "candidates:read"])
      : path === "/v1/assistant" ? { enabled: true, used: 0, limit: 100 }
        : path === "/v1/email-signature" ? { bodyHtml: "", version: 0, updatedAt: null }
          : path === "/v1/email-templates" ? { items: [], fields: [] }
            : path === "/v1/candidates" ? { items: [{ id: "cand_one", fullName: "First Person", currentTitle: "Analyst" }] }
              : path === "/v1/dictations/{dictationId}" ? { id: "dic_1", status: "done", text: said }
                : path === "/v1/assistant/email-drafts/{draftId}" ? { id: "aem_1", status: "queued" }
                  : { items: [] },
  ))) as never);
  return vi.spyOn(api, "POST").mockImplementation(((path: string, init?: { body?: { candidateId?: string } }) => Promise.resolve(ok(
    path === "/v1/email-previews"
      ? { subject: "", bodyHtml: "", missing: [], salary: false, clientEmail: null, withheldFields: [],
        fieldValues: { "[Full name]": init?.body?.candidateId === "cand_one" ? "First Person" : "Safwat Ahmad" } }
      : { id: "aem_1", status: "queued", subject: null, body: null, error: null, createdAt: "" },
  ))) as never);
}

const draftSent = (post: { mock: { calls: unknown[][] } }) =>
  (post.mock.calls.find((c) => c[0] === "/v1/assistant/email-drafts")?.[1] as { body: { draft: string } } | undefined)?.body.draft;

async function speak() {
  fireEvent.click(await screen.findByRole("button", { name: "Speak the message" }));
  fireEvent.click(await screen.findByRole("button", { name: "Stop and write it in the message" }));
}

describe("the people an email said aloud names", () => {
  it("in Outlook, keeps the candidate whose page it was opened from, written in lower case, from the AI", async () => {
    const post = server("hi safwat, thanks for sending your CV.");
    renderWithClient(<OutlookDraftEditor id={null} onClose={vi.fn()} about={{ candidateId: "cand_safwat" }}
      permissions={["candidates:read", "dictations:create"]} />);
    await waitFor(() => { expect(post.mock.calls.some((c) => c[0] === "/v1/email-previews")).toBe(true); });
    await speak();
    await waitFor(() => { expect(draftSent(post)).toBeDefined(); }, { timeout: 8000 });
    expect(draftSent(post)).toBe("hi ⟦NAME⟧, thanks for sending your CV.");
  });

  it("in a contact's email, keeps the candidates put in it from the AI", async () => {
    const post = server("First Person is available from Monday.");
    renderWithClient(<EmailComposer contactId="contact_client" defaultTo="client@example.test" canManageTemplates={false} onDone={vi.fn()}
      permissions={["emails:send", "candidates:read", "dictations:create"]} />);
    fireEvent.click(screen.getByText("Candidates and CVs (0)"));
    fireEvent.change(screen.getByLabelText("Add candidates"), { target: { value: "Person" } });
    fireEvent.click(await screen.findByRole("button", { name: "First Person · Analyst" }));
    await speak();
    await waitFor(() => { expect(draftSent(post)).toBeDefined(); }, { timeout: 8000 });
    expect(draftSent(post)).not.toContain("First Person");
    expect(draftSent(post)).toMatch(/^⟦\d+⟧ is available from Monday\.$/);
  });
});
