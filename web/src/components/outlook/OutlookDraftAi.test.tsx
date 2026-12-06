// ✦ AI in Outlook's draft window: only what was written goes to it, and its
// version comes back in place of that, the signature and quoted email kept;
// a client's email with candidates added is still written to the client.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../../api/client";
import { ok, renderWithClient, testMe } from "../../test-utils";
import { OutlookDraftEditor } from "./OutlookDraftEditor";

beforeAll(() => {
  if (typeof HTMLDialogElement.prototype.showModal !== "function") {
    Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value(this: HTMLDialogElement) { this.open = true; } });
  }
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const AI_DRAFT = "aem_01jbz6w0m0k8q9x2r3s4t5v6w7";
const signature = "<p><strong>Nurul Huda</strong> · Senior Consultant</p>";
const reply: Schemas["OutlookDraft"] = {
  messageId: "omg_reply", version: "v1", subject: "RE: Profiles", body: "", bodyHtml: "<p><br></p><hr><blockquote>Earlier message from Samuel</blockquote>",
  to: ["samuel@client.test"], cc: [], bcc: [], hasAttachments: false, bodyTruncated: false, schedule: null, scheduleNeedsReview: false, webUrl: null,
};
const fields: Schemas["EmailField"][] = [
  { token: "[First name]", key: "candidate.firstName", label: "First name", salary: false },
  { token: "[Full name]", key: "candidate.fullName", label: "Full name", salary: false },
  { token: "[Notice period]", key: "candidate.noticePeriod", label: "Notice period", salary: false },
  { token: "[Client contact]", key: "client.name", label: "Client contact", salary: false },
];
const template = { id: "etp_cv", name: "CV to client", subject: "Profile", body: "", version: 1,
  bodyHtml: "<p>Dear [Client contact], [Full name] can start in [Notice period].</p>" };

/** The assistant on, writing `written`; Outlook's reply, the templates, the signature and the candidates found. */
function serve(written: string) {
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/assistant" ? { enabled: true, usedTokens: 0, monthlyTokens: 5000, usedPercent: 0 }
      : path === "/v1/me" ? { ...testMe([]), user: { ...testMe([]).user, name: "Nurul Huda" } }
        : path === "/v1/assistant/email-drafts/{draftId}" ? { id: AI_DRAFT, status: "done", subject: null, body: written, error: null, createdAt: "2026-12-01T00:00:00Z" }
          : path === "/v1/outlook/drafts/{messageId}" ? reply
            : path === "/v1/email-templates" ? { items: [template], fields }
              : path === "/v1/email-signature" ? { bodyHtml: signature, version: 1, updatedAt: null }
                : path === "/v1/candidates" ? { items: [{ id: "cand_siti", fullName: "Siti Aminah", currentTitle: "Accountant" }] }
                  : { items: [], more: false },
  ))) as never);
  return vi.spyOn(api, "POST").mockImplementation(((path: string, init: { body: { candidateId?: string; contactId?: string } }) => Promise.resolve(ok(
    path === "/v1/assistant/email-drafts" ? { id: AI_DRAFT, status: "queued", subject: null, body: null, error: null, createdAt: "2026-12-01T00:00:00Z" }
      : { subject: "", bodyHtml: "", missing: [], salary: false, fieldValues: init.body.candidateId
        ? { "[First name]": "Siti", "[Full name]": "Siti Aminah", "[Notice period]": "1 month" }
        : { "[First name]": "Samuel", "[Full name]": "Samuel Tan", "[Client contact]": "Samuel Tan" } },
  ))) as never);
}
/** What was asked of the AI. */
const askedAi = (post: { mock: { calls: unknown[][] } }) => (post.mock.calls.find((c) => c[0] === "/v1/assistant/email-drafts")?.[1] as
  { body: { mode: string; recipient: string; draft?: string; instruction?: string } } | undefined)?.body;

describe("AI help in an Outlook draft", () => {
  it("improves only what was written, keeping the signature and the quoted email (review of 1.136.0)", async () => {
    const post = serve("Dear ⟦NAME⟧,\n\nThank you, I will come back to you tomorrow.");
    renderWithClient(<OutlookDraftEditor id="omg_reply" focusMessage fresh onClose={vi.fn()} about={{ contactId: "con_samuel" }} permissions={[]} />);
    const message = await screen.findByRole("textbox", { name: "Message" });
    await waitFor(() => { expect(message.innerHTML).toContain("Senior Consultant"); });
    fireEvent.click(await screen.findByRole("button", { name: "✦ AI" }));
    expect(screen.getByRole("button", { name: "Write it for me" }).getAttribute("aria-pressed"), "nothing written yet: a quoted email is not a draft").toBe("true");
    const line = message.querySelector("p");
    if (line) line.textContent = "thx will revert tmrw";
    fireEvent.input(message);
    fireEvent.click(screen.getByRole("button", { name: "Improve my draft" }));
    await waitFor(() => { expect(screen.getByRole<HTMLButtonElement>("button", { name: "Check grammar" }).disabled).toBe(false); });
    fireEvent.click(screen.getByRole("button", { name: "Check grammar" }));
    await waitFor(() => { expect(askedAi(post)).toBeTruthy(); });
    expect(askedAi(post)?.draft).toBe("thx will revert tmrw");
    fireEvent.click(await screen.findByRole("button", { name: "Use this" }));
    await waitFor(() => { expect(message.textContent).toContain("I will come back to you tomorrow."); });
    const html = message.innerHTML;
    expect(html).not.toContain("thx will revert");
    expect(html.match(/data-signature/g), "the signature, once").toHaveLength(1);
    expect(html.indexOf("come back to you")).toBeLessThan(html.indexOf("Senior Consultant"));
    expect(html.indexOf("Senior Consultant")).toBeLessThan(html.indexOf("Earlier message from Samuel"));
  });

  it("writes a contact's email to them with a candidate added, and keeps their fields (review of 1.136.0)", async () => {
    const post = serve("Dear ⟦NAME⟧,\n\nPlease find the profile attached.");
    renderWithClient(<OutlookDraftEditor id="omg_reply" focusMessage fresh onClose={vi.fn()} about={{ contactId: "con_samuel" }} permissions={["candidates:read"]} />);
    const message = await screen.findByRole("textbox", { name: "Message" });
    await waitFor(() => { expect(message.innerHTML).toContain("Senior Consultant"); });
    const candidates = screen.getByRole("group", { name: "Candidates" });
    fireEvent.change(within(candidates).getByLabelText("Add candidates"), { target: { value: "Siti" } });
    fireEvent.click(await within(candidates).findByRole("button", { name: /Siti Aminah/ }, { timeout: 2000 }));
    fireEvent.change(within(screen.getByRole("group", { name: "HyPlug tools" })).getByLabelText("Template"), { target: { value: "etp_cv" } });
    // The candidate's details fill theirs; the contact's own field stays the contact's.
    await waitFor(() => { expect(message.textContent.replaceAll("\u200b", "")).toContain("Dear Samuel Tan, Siti Aminah can start in 1 month."); });
    fireEvent.click(screen.getByRole("button", { name: "✦ AI" }));
    fireEvent.click(screen.getByRole("button", { name: "Write it for me" }));
    fireEvent.change(screen.getByLabelText("What should it say?"), { target: { value: "Send Siti Aminah's profile to Samuel" } });
    await waitFor(() => { expect(screen.getByRole<HTMLButtonElement>("button", { name: "Write" }).disabled).toBe(false); });
    fireEvent.click(screen.getByRole("button", { name: "Write" }));
    await waitFor(() => { expect(askedAi(post)).toBeTruthy(); });
    expect(askedAi(post)?.recipient).toBe("client");
    expect(askedAi(post)?.instruction, "the contact greeted; the candidate held back as another person").toMatch(/^Send ⟦\d+⟧'s profile to ⟦NAME⟧$/);
    fireEvent.click(await screen.findByRole("button", { name: "Use this" }));
    await waitFor(() => { expect(message.textContent).toContain("Dear Samuel,"); });
  });
});
