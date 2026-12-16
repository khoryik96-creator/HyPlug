// Pasting into an Outlook draft (1.207.2): a salary table copied from an
// earlier email (HyPlug put it in) comes in as a table, cleaned; plain text
// pastes as before; a salary field pasted still waits for its value.
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../../api/client";
import { ok, renderWithClient } from "../../test-utils";
import { DETAILS, tableHtml } from "../clientEmail/shortlistHtml";
import { allowDialogs } from "../whatsAppTestApi";
import { OutlookDraftEditor } from "./OutlookDraftEditor";

beforeAll(() => { allowDialogs(); });

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const fields: Schemas["EmailField"][] = [
  { token: "[Expected salary]", key: "candidate.expectedSalary", label: "Expected salary", salary: true },
];
const draft = { messageId: "omg_new", version: "v1", subject: "", body: "", to: [], cc: [], bcc: [], hasAttachments: false,
  bodyTruncated: false, schedule: null, scheduleNeedsReview: false, webUrl: null };

function serve() {
  vi.spyOn(api, "GET").mockImplementation((path) => Promise.resolve(
    path === "/v1/email-signature" ? ok({ bodyHtml: "", version: 0, updatedAt: null })
      : path === "/v1/email-templates" ? ok({ items: [], fields }) : ok({ items: [] })));
  return vi.spyOn(api, "POST").mockImplementation((path) => Promise.resolve(path === "/v1/outlook/drafts" ? ok(draft)
    : ok({ subject: "", bodyHtml: "", missing: [], salary: false, fieldValues: {}, withheldFields: ["[Expected salary]"] })));
}

/** The salary table as HyPlug put it in the earlier email, as the clipboard holds it once copied. */
const details = DETAILS.filter((d) => ["currentSalary", "expectedSalary"].includes(d.id));
const salaryTable = `<meta charset="utf-8"><style>td{color:red}</style><div class="x" onclick="steal()">${tableHtml([
  { name: "Daniel Tan", values: { "[Current salary]": "RM 8,500 / month", "[Expected salary]": "RM 9,800 / month" } },
], details)}</div><script>steal()</script>`;

function paste(message: HTMLElement, clipboard: Record<string, string>) {
  fireEvent.paste(message, { clipboardData: { getData: (type: string) => clipboard[type] ?? "" } });
}

const draftMade = (post: { mock: { calls: unknown[][] } }) =>
  (post.mock.calls.find((c) => c[0] === "/v1/outlook/drafts")?.[1] as { body: { bodyHtml: string } }).body;

async function newMessage() {
  const post = serve();
  renderWithClient(<OutlookDraftEditor id={null} onClose={vi.fn()} permissions={[]} />);
  fireEvent.change(screen.getByLabelText("To"), { target: { value: "client@example.test" } });
  fireEvent.change(screen.getByLabelText("Subject"), { target: { value: "Shortlist" } });
  return { post, message: await screen.findByRole("textbox", { name: "Message" }) };
}

describe("pasting into an Outlook draft", () => {
  it("keeps a salary table copied from an earlier email as a table, cleaned", async () => {
    const { post, message } = await newMessage();
    paste(message, { "text/html": salaryTable, "text/plain": "Candidate\tCurrent salary\nDaniel Tan\tRM 8,500 / month" });
    const rows = [...message.querySelectorAll("tr")].map((r) => [...r.cells].map((c) => c.textContent));
    expect(rows).toEqual([["Candidate", "Current salary", "Expected salary"], ["Daniel Tan", "RM 8,500 / month", "RM 9,800 / month"]]);
    expect(message.querySelector("td")?.getAttribute("style")).toContain("border: 1px solid #c8c8d0");
    expect(message.innerHTML).not.toMatch(/<script|<style|onclick|class=|data-field/);
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => { expect(post.mock.calls.some((c) => c[0] === "/v1/outlook/drafts")).toBe(true); });
    expect(draftMade(post).bodyHtml).toContain("<td style=\"border: 1px solid #c8c8d0; padding: 6px 8px; text-align: left; vertical-align: top\">RM 8,500 / month</td>");
  });

  it("pastes plain text as paragraphs, as before", async () => {
    const { message } = await newMessage();
    paste(message, { "text/plain": "Hi Daniel,\n\nThe role pays well.\nTalk soon" });
    expect(message.innerHTML).toBe("<p>Hi Daniel,</p><p>The role pays well.<br>Talk soon</p>");
  });

  it("asks for a salary field pasted in a table, as when typed: sending waits for it", async () => {
    const { post, message } = await newMessage();
    paste(message, { "text/html": "<table><tr><td>Daniel Tan</td><td>[Expected salary]</td></tr></table>", "text/plain": "Daniel Tan\t[Expected salary]" });
    await waitFor(() => {
      expect(post.mock.calls.some((c) => c[0] === "/v1/email-previews" && (c[1] as { body: { includeSalary?: boolean } }).body.includeSalary)).toBe(true);
    });
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Send now" }).disabled).toBe(true);
  });

  it("still takes nothing dragged into the message (files dropped are attached instead)", async () => {
    const { message } = await newMessage();
    const taken = fireEvent.drop(message, { dataTransfer: { types: ["text/html"], files: [], getData: () => "<b>dragged</b>" } });
    expect(taken, "the drop was refused").toBe(false);
    expect(message.textContent).toBe("");
  });
});
