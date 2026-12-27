// A candidate on one job: the email is about it (1.133.0). A template picked
// before their jobs came is filled again for the job, unless the To, subject
// or message changed since; a fill answered late never replaces a later one.
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { ok, renderWithClient } from "../test-utils";
import { CandidateEmails } from "./CandidateEmails";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const template: Schemas["EmailTemplate"] = {
  id: "etpl_1", version: 1, name: "Interview invitation", subject: "s", body: "b", bodyHtml: null, shared: true, createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z",
};
const preview = { subject: "", bodyHtml: "", missing: [], salary: false, clientEmail: null, fieldValues: {} };
const firstName = [{ token: "[First name]", key: "candidate.firstName", label: "First name", salary: false }];
const oneJob = { items: [{ id: "appl_1", jobId: "job_1", jobTitle: "Accountant", companyName: "Contoh" }] };

/** The templates (with these fields), and the candidate's jobs only when `jobs` is called. */
function jobsLater(fields: Schemas["EmailField"][] = []) {
  let answer: (v: unknown) => void = () => undefined;
  vi.spyOn(api, "GET").mockImplementation(((path: string) => (path === "/v1/candidates/{candidateId}/applications"
    ? new Promise((r) => { answer = r; })
    : Promise.resolve(ok(path === "/v1/email-templates" ? { items: [template], placeholders: [], fields } : { items: [] })))) as never);
  return { jobs: () => { answer(ok(oneJob)); } };
}
/** The applications each template fill was asked for, in order. */
const draftsFor = (post: { mock: { calls: unknown[][] } }) => post.mock.calls
  .filter((c) => c[0] === "/v1/email-drafts").map((c) => (c[1] as { body: { applicationId?: string } }).body.applicationId);
/** The applications the field-value previews were asked for. */
const previewedFor = (post: { mock: { calls: unknown[][] } }) => post.mock.calls
  .filter((c) => c[0] === "/v1/email-previews").map((c) => (c[1] as { body: { applicationId?: string } }).body.applicationId);

async function pickTemplate() {
  renderWithClient(<CandidateEmails candidateId="cand_1" permissions={["emails:read", "emails:send", "pipeline:read"]} />);
  fireEvent.click(await screen.findByRole("button", { name: "Write email" }));
  await screen.findByRole("option", { name: "Interview invitation" }); // the list is there before the templates in it
  fireEvent.change(screen.getByLabelText("Template"), { target: { value: "etpl_1" } });
}

describe("a template for the candidate's one job", () => {
  it("fills a template picked before their one job was known again for it", async () => {
    const { jobs } = jobsLater();
    const post = vi.spyOn(api, "POST").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/email-drafts"
      ? { to: [], subject: "s", body: "b", bodyHtml: null, missing: [] } : preview))) as never);
    await pickTemplate();
    jobs();
    await waitFor(() => { expect(draftsFor(post)).toEqual([undefined, "appl_1"]); });
  });

  it("fills a template with fields again for the job, its fields as the editor filled them (review of 1.136.0)", async () => {
    const { jobs } = jobsLater(firstName);
    // As the server answers: [First name] left for the composer to fill, the job's placeholder only once the job is known.
    const post = vi.spyOn(api, "POST").mockImplementation(((path: string, init: { body: { applicationId?: string } }) => Promise.resolve(ok(path === "/v1/email-drafts"
      ? { to: [], subject: "Interview, [First name]", body: "", bodyHtml: `<p>Dear [First name], about ${init.body.applicationId ? "Accountant" : "[Job title]"}.</p>`,
        missing: init.body.applicationId ? [] : ["Job title"] }
      : { ...preview, fieldValues: { "[First name]": "Siti" } }))) as never);
    await pickTemplate();
    const message = screen.getByRole("textbox", { name: "Message" });
    await waitFor(() => { expect(message.textContent).toContain("Dear Siti"); });
    expect(screen.getByLabelText<HTMLInputElement>("Subject").value).toBe("Interview, Siti");
    jobs();
    await waitFor(() => { expect(draftsFor(post)).toEqual([undefined, "appl_1"]); });
    await waitFor(() => { expect(message.textContent).toContain("about Accountant"); });
    expect(screen.queryByText(/Fill in before sending/)).toBeNull();
  });

  it("does not fill the template again for the job once something was typed (review of 1.133.6)", async () => {
    const { jobs } = jobsLater();
    const post = vi.spyOn(api, "POST").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/email-drafts"
      ? { to: [], subject: "s", body: "b", bodyHtml: null, missing: [] } : preview))) as never);
    await pickTemplate();
    await waitFor(() => { expect(draftsFor(post)).toHaveLength(1); });
    const box = screen.getByRole("textbox", { name: "Message" });
    await waitFor(() => { expect(box.textContent).toContain("b"); });
    box.innerHTML = "<p>My own words</p>";
    fireEvent.input(box);
    jobs();
    await waitFor(() => { expect(previewedFor(post)).toContain("appl_1"); });
    expect(draftsFor(post)).toHaveLength(1);
    expect(box.textContent).toBe("My own words");
  });

  it("does not fill the template again for the job over a To that was changed (review of 1.136.0)", async () => {
    const { jobs } = jobsLater();
    const post = vi.spyOn(api, "POST").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/email-drafts"
      ? { to: ["siti@example.com"], subject: "s", body: "b", bodyHtml: null, missing: [] } : preview))) as never);
    await pickTemplate();
    await waitFor(() => { expect(screen.getByLabelText<HTMLInputElement>("To").value).toBe("siti@example.com"); });
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "siti.home@example.com" } });
    jobs();
    await waitFor(() => { expect(previewedFor(post)).toContain("appl_1"); });
    expect(draftsFor(post)).toHaveLength(1);
    expect(screen.getByLabelText<HTMLInputElement>("To").value).toBe("siti.home@example.com");
  });

  it("keeps the job's fill when the template's first fill comes back after it (review of 1.136.0)", async () => {
    const { jobs } = jobsLater();
    const answers: ((v: unknown) => void)[] = [];
    vi.spyOn(api, "POST").mockImplementation(((path: string) => (path === "/v1/email-drafts"
      ? new Promise((r) => { answers.push(r); }) : Promise.resolve(ok(preview)))) as never);
    await pickTemplate();
    await waitFor(() => { expect(answers).toHaveLength(1); });
    jobs();
    await waitFor(() => { expect(answers).toHaveLength(2); });
    answers[1]?.(ok({ to: ["hr@contoh.test"], subject: "For Accountant", body: "About Accountant", bodyHtml: null, missing: [] }));
    await waitFor(() => { expect(screen.getByLabelText<HTMLInputElement>("Subject").value).toBe("For Accountant"); });
    answers[0]?.(ok({ to: [], subject: "For [Job title]", body: "About [Job title]", bodyHtml: null, missing: ["Job title"] }));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getByLabelText<HTMLInputElement>("Subject").value).toBe("For Accountant");
    expect(screen.getByLabelText<HTMLInputElement>("To").value).toBe("hr@contoh.test");
    expect(screen.getByRole("textbox", { name: "Message" }).textContent).toBe("About Accountant");
  });
});
