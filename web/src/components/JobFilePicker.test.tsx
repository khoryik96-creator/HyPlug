import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { ok, renderWithClient } from "../test-utils";
import { useEmailAttach } from "./clientEmail/Attachments";
import { adLinkHtml } from "./JobFilePicker";
import { useDraftAttach } from "./outlook/OutlookDraftFiles";
import { WhatsAppDialog } from "./WhatsApp";

beforeAll(() => {
  if (typeof HTMLDialogElement.prototype.showModal !== "function") {
    Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value(this: HTMLDialogElement) { this.open = true; } });
  }
  if (typeof HTMLDialogElement.prototype.close !== "function") {
    Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value(this: HTMLDialogElement) { this.open = false; } });
  }
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

/** An email's Attach buttons and what they open, as its toolbar shows them. */
function EmailAttach({ onUploads, onInsert, jobId }: { onUploads: (v: Schemas["EmailAttachment"][]) => void; onInsert?: (html: string) => void; jobId?: string }) {
  const attach = useEmailAttach({ uploads: [], onUploads, onInsert, jobId });
  return <>{attach.tools}{attach.panel}</>;
}
function DraftAttach({ onAdd, onInsert }: { onAdd: (file: File) => void; onInsert?: (html: string) => void }) {
  const attach = useDraftAttach({ disabled: false, onAdd, onInsert });
  return <>{attach.tools}{attach.panel}</>;
}

const WORD = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
/** Two open jobs: Finance Manager (the candidate's) and Accountant, each with an original JD,
 * a published ad and a draft one. */
function serveJobs() {
  vi.spyOn(api, "GET").mockImplementation(((path: string, init?: { params?: { path?: { jobId?: string } } }) => {
    const job = init?.params?.path?.jobId;
    const name = job === "job_1" ? "Finance Manager" : "Accountant";
    return Promise.resolve(ok(
      path === "/v1/me" ? { permissions: ["emails:send", "notes:create", "pipeline:read"], tenant: { careersSlug: "hyppies" } }
        : path === "/v1/whatsapp-templates" ? { items: [], placeholders: [], fields: [] }
          : path === "/v1/candidates/{candidateId}/applications"
            ? { items: [{ id: "appl_1", jobId: "job_1", jobTitle: "Finance Manager", companyName: "Contoh Berhad" }], nextCursor: null }
            : path === "/v1/jobs" ? { items: [{ id: "job_2", title: "Accountant", companyName: "Maju Foods" }], nextCursor: null }
              : path === "/v1/jobs/{jobId}" ? { id: "job_1", title: "Finance Manager", companyName: "Contoh Berhad" }
                : path === "/v1/jobs/{jobId}/jd-files"
                  ? { items: [{ id: `jdf_${job ?? ""}`, fileName: job === "job_1" ? "Contoh - Finance Manager JD.docx" : "Accountant JD.pdf", contentType: job === "job_1" ? WORD : "application/pdf", status: "read" }] }
                  : path === "/v1/jobs/{jobId}/ads" ? { items: [
                    // Finance Manager's ad is published blind; Accountant's as written.
                    job === "job_1"
                      ? { id: "ad_job_1", title: "Finance Manager, Contoh Berhad", blindTitle: "Finance Manager", publishBlind: true, status: "published" }
                      : { id: "ad_job_2", title: "Accountant", blindTitle: "Accounts executive", publishBlind: false, status: "published" },
                    { id: `addraft_${job ?? ""}`, title: "y", blindTitle: `${name} (draft)`, status: "draft" },
                    { id: `adold_${job ?? ""}`, title: `${name} (expired)`, status: "published", closesOn: "2020-01-31" },
                  ] }
                    : {},
    ));
  }) as never);
}
/** The files fetched, and attachments uploaded, as the browser asks for them. */
function serveFiles() {
  return vi.spyOn(globalThis, "fetch").mockImplementation(((_input: string, init?: RequestInit) => Promise.resolve(
    init?.method === "POST"
      ? new Response(JSON.stringify({ id: "eatt_1", fileName: ((init.body as FormData).get("file") as File).name, contentType: "application/pdf", sizeBytes: 3 }), { status: 201 })
      : new Response("PDF", { status: 200 }),
  )) as never);
}
const adUrl = (adId: string) => `${window.location.origin}/careers/hyppies/${adId}`;

it("puts the link to the job's ad on the careers page in a WhatsApp message, the candidate's job first", async () => {
  serveJobs();
  const post = vi.spyOn(api, "POST").mockImplementation((() => Promise.resolve(ok(
    { text: "Hi Siti, the role: ", missing: [], numbers: [{ label: "Phone", number: "+60123456789", chatNumber: "60123456789" }] },
  ))) as never);
  renderWithClient(<WhatsAppDialog subject={{ kind: "candidate", id: "cand_1", name: "Siti Aminah" }} onClose={vi.fn()} />);
  fireEvent.change(await screen.findByLabelText("Job"), { target: { value: "appl_1" } });
  await waitFor(() => { expect(screen.getByLabelText<HTMLTextAreaElement>("Message").value).toBe("Hi Siti, the role: "); });
  fireEvent.click(screen.getByRole("button", { name: /JD link/ }));
  const picker = await screen.findByRole("region", { name: "The job's JD" });
  expect(await within(picker).findByRole("radio", { name: "Finance Manager · Contoh Berhad" })).toHaveProperty("checked", true);
  fireEvent.click(await within(picker).findByRole("button", { name: "Finance Manager (blind)" }));
  await waitFor(() => { expect(screen.getByLabelText<HTMLTextAreaElement>("Message").value).toContain(`Finance Manager: ${adUrl("ad_job_1")}`); });
  expect(post).not.toHaveBeenCalledWith("/v1/jobs/{jobId}/shared-files", expect.anything());
  expect(screen.queryByRole("region", { name: "The job's JD" })).toBeNull();
});

it("puts a private link to the job's original JD in a WhatsApp message", async () => {
  serveJobs();
  const post = vi.spyOn(api, "POST").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/jobs/{jobId}/shared-files"
      ? { url: "https://hyplug.example/v1/public/shared-files/tnt_1.secret", fileName: "Contoh - Finance Manager JD.docx", expiresAt: "2026-12-16T08:00:00Z" }
      : { text: "Hi Siti, the role: ", missing: [], numbers: [{ label: "Phone", number: "+60123456789", chatNumber: "60123456789" }] },
  ))) as never);
  renderWithClient(<WhatsAppDialog subject={{ kind: "candidate", id: "cand_1", name: "Siti Aminah" }} onClose={vi.fn()} />);
  fireEvent.change(await screen.findByLabelText("Job"), { target: { value: "appl_1" } });
  await waitFor(() => { expect(screen.getByLabelText<HTMLTextAreaElement>("Message").value).toBe("Hi Siti, the role: "); });
  fireEvent.click(screen.getByRole("button", { name: /JD link/ }));
  fireEvent.click(await screen.findByRole("button", { name: /Contoh - Finance Manager JD\.docx/ }));
  await waitFor(() => { expect(screen.getByLabelText<HTMLTextAreaElement>("Message").value).toContain("Job description: https://hyplug.example/v1/public/shared-files/tnt_1.secret"); });
  expect(post).toHaveBeenCalledWith("/v1/jobs/{jobId}/shared-files", { params: { path: { jobId: "job_1" } }, body: { jdFileId: "jdf_job_1" } });
  expect(screen.getByRole("status").textContent).toMatch(/Contoh - Finance Manager JD\.docx put in: it opens until 16 Dec 2026, and longer while people keep opening it\./);
  // What is typed next is not part of the link: it would not open.
  const message = screen.getByLabelText<HTMLTextAreaElement>("Message");
  expect(message.value).toBe("Hi Siti, the role: Job description: https://hyplug.example/v1/public/shared-files/tnt_1.secret ");
  expect([message.selectionStart, message.selectionEnd]).toEqual([message.value.length, message.value.length]);
});

it("attaches the job's original JD to an email, as uploaded, saying it may name the client", async () => {
  serveJobs();
  const fetched = serveFiles();
  const onUploads = vi.fn();
  renderWithClient(<EmailAttach onUploads={onUploads} jobId="job_1" />);
  fireEvent.click(screen.getByRole("button", { name: /Attach JD/ }));
  const picker = await screen.findByRole("region", { name: "The job's JD" });
  expect(await within(picker).findByText(/it may name the client/)).toBeTruthy();
  fireEvent.click(await within(picker).findByRole("button", { name: /Contoh - Finance Manager JD\.docx/ }));
  await waitFor(() => { expect(onUploads).toHaveBeenCalledWith([expect.objectContaining({ fileName: "Contoh - Finance Manager JD.docx" })]); });
  expect(fetched.mock.calls[0]?.[0]).toBe("/v1/jd-files/jdf_job_1/file");
  expect(fetched.mock.calls[1]?.[0]).toBe("/v1/email-attachments");
});

it("puts the published ad's careers-page link in an email instead of attaching a blind JD, offering no draft or expired ad", async () => {
  serveJobs();
  const fetched = serveFiles();
  const onUploads = vi.fn();
  const onInsert = vi.fn();
  renderWithClient(<EmailAttach onUploads={onUploads} onInsert={onInsert} jobId="job_1" />);
  fireEvent.click(screen.getByRole("button", { name: /Attach JD/ }));
  const picker = await screen.findByRole("region", { name: "The job's JD" });
  fireEvent.click(await within(picker).findByRole("button", { name: "Finance Manager (blind)" }));
  expect(onInsert).toHaveBeenCalledWith(`<a href="${adUrl("ad_job_1")}">Finance Manager</a>`);
  expect(within(picker).queryByRole("button", { name: /draft/ })).toBeNull();
  expect(within(picker).queryByRole("button", { name: /expired/ }), "past its closing date: not on the careers page").toBeNull();
  expect(fetched).not.toHaveBeenCalled();
  expect(onUploads).not.toHaveBeenCalled();
  expect(screen.queryByRole("region", { name: "The job's JD" })).toBeNull();
});

it("puts another open job's ad link in an Outlook draft's message, titled as the careers page shows it", async () => {
  serveJobs();
  const fetched = serveFiles();
  const onAdd = vi.fn();
  const onInsert = vi.fn();
  renderWithClient(<DraftAttach onAdd={onAdd} onInsert={onInsert} />);
  fireEvent.click(screen.getByRole("button", { name: /Attach JD/ }));
  fireEvent.click(await screen.findByRole("radio", { name: "Accountant · Maju Foods" }));
  fireEvent.click(await screen.findByRole("button", { name: "Accountant" }));
  expect(onInsert).toHaveBeenCalledWith(`<a href="${adUrl("ad_job_2")}">Accountant</a>`);
  expect(onAdd).not.toHaveBeenCalled();
  expect(fetched).not.toHaveBeenCalled();
});

it("says when a job has no published ad yet", async () => {
  serveJobs();
  vi.mocked(api.GET).mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/me" ? { permissions: [], tenant: { careersSlug: "hyppies" } }
      : path === "/v1/jobs" ? { items: [{ id: "job_2", title: "Accountant", companyName: "Maju Foods" }], nextCursor: null }
        : path === "/v1/jobs/{jobId}/jd-files" ? { items: [] }
          : path === "/v1/jobs/{jobId}/ads" ? { items: [{ id: "ad_x", title: "x", blindTitle: "Accountant", status: "draft" }] }
            : {},
  ))) as never);
  renderWithClient(<DraftAttach onAdd={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: /Attach JD/ }));
  fireEvent.click(await screen.findByRole("radio", { name: "Accountant · Maju Foods" }));
  expect(await screen.findByText(/No ad on the careers page now/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Accountant" })).toBeNull();
});

it("escapes an ad's title and link in the message", () => {
  expect(adLinkHtml({ title: 'R&D <Lead> "A"', url: "https://x/careers/a/b?c=1&d=2" }))
    .toBe('<a href="https://x/careers/a/b?c=1&amp;d=2">R&amp;D &lt;Lead&gt; &quot;A&quot;</a>');
});

it("copies the ad's link for an Outlook draft edited only in Outlook (no message box here)", async () => {
  serveJobs();
  const writeText = vi.fn(() => Promise.resolve());
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  renderWithClient(<DraftAttach onAdd={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: /Attach JD/ }));
  fireEvent.click(await screen.findByRole("radio", { name: "Accountant · Maju Foods" }));
  fireEvent.click(await screen.findByRole("button", { name: "Accountant" }));
  expect(writeText).toHaveBeenCalledWith(adUrl("ad_job_2"));
  expect((await screen.findByRole("status")).textContent).toMatch(/copied: paste it in the message in Outlook/);
});

it("gives the ad's link to paste where the browser cannot copy it (HyPlug over plain http; review of 1.136.0)", async () => {
  serveJobs();
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
  Object.defineProperty(document, "execCommand", { configurable: true, value: vi.fn().mockReturnValue(false) });
  renderWithClient(<DraftAttach onAdd={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: /Attach JD/ }));
  fireEvent.click(await screen.findByRole("radio", { name: "Accountant · Maju Foods" }));
  fireEvent.click(await screen.findByRole("button", { name: "Accountant" }));
  expect((await screen.findByRole("status")).textContent).toBe(`Paste this link to the ad in the message in Outlook: ${adUrl("ad_job_2")}`);
  Reflect.deleteProperty(navigator, "clipboard");
  Reflect.deleteProperty(document, "execCommand");
});

it("clears the earlier private link's note when an ad's link goes in a WhatsApp message", async () => {
  serveJobs();
  vi.spyOn(api, "POST").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/jobs/{jobId}/shared-files"
      ? { url: "https://hyplug.example/v1/public/shared-files/tnt_1.secret", fileName: "Contoh - Finance Manager JD.docx", expiresAt: "2026-12-16T08:00:00Z" }
      : { text: "Hi Siti", missing: [], numbers: [{ label: "Phone", number: "+60123456789", chatNumber: "60123456789" }] },
  ))) as never);
  renderWithClient(<WhatsAppDialog subject={{ kind: "candidate", id: "cand_1", name: "Siti Aminah" }} onClose={vi.fn()} />);
  fireEvent.change(await screen.findByLabelText("Job"), { target: { value: "appl_1" } });
  await waitFor(() => { expect(screen.getByLabelText<HTMLTextAreaElement>("Message").value).toBe("Hi Siti"); });
  fireEvent.click(screen.getByRole("button", { name: /JD link/ }));
  fireEvent.click(await screen.findByRole("button", { name: /Contoh - Finance Manager JD\.docx/ }));
  expect(await screen.findByText(/put in: it opens until/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /JD link/ }));
  fireEvent.click(await screen.findByRole("button", { name: "Finance Manager (blind)" }));
  await waitFor(() => { expect(screen.queryByText(/put in: it opens until/)).toBeNull(); });
});
