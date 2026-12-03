import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { ok, renderWithClient } from "../test-utils";
import { useEmailAttach } from "./clientEmail/Attachments";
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
function EmailAttach({ onUploads, jobId }: { onUploads: (v: Schemas["EmailAttachment"][]) => void; jobId?: string }) {
  const attach = useEmailAttach({ uploads: [], onUploads, jobId });
  return <>{attach.tools}{attach.panel}</>;
}
function DraftAttach({ onAdd }: { onAdd: (file: File) => void }) {
  const attach = useDraftAttach({ disabled: false, onAdd });
  return <>{attach.tools}{attach.panel}</>;
}

const WORD = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
/** Two open jobs: Finance Manager (the candidate's) and Accountant, each with an original JD and an ad. */
function serveJobs() {
  vi.spyOn(api, "GET").mockImplementation(((path: string, init?: { params?: { path?: { jobId?: string } } }) => {
    const job = init?.params?.path?.jobId;
    return Promise.resolve(ok(
      path === "/v1/me" ? { permissions: ["emails:send", "notes:create", "pipeline:read"] }
        : path === "/v1/whatsapp-templates" ? { items: [], placeholders: [], fields: [] }
          : path === "/v1/candidates/{candidateId}/applications"
            ? { items: [{ id: "appl_1", jobId: "job_1", jobTitle: "Finance Manager", companyName: "Contoh Berhad" }], nextCursor: null }
            : path === "/v1/jobs" ? { items: [{ id: "job_2", title: "Accountant", companyName: "Maju Foods" }], nextCursor: null }
              : path === "/v1/jobs/{jobId}" ? { id: "job_1", title: "Finance Manager", companyName: "Contoh Berhad" }
                : path === "/v1/jobs/{jobId}/jd-files"
                  ? { items: [{ id: `jdf_${job ?? ""}`, fileName: job === "job_1" ? "Contoh - Finance Manager JD.docx" : "Accountant JD.pdf", contentType: job === "job_1" ? WORD : "application/pdf", status: "read" }] }
                  : path === "/v1/jobs/{jobId}/ads" ? { items: [{ id: `ad_${job ?? ""}`, title: "x", blindTitle: job === "job_1" ? "Finance Manager" : "Accountant" }] }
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

it("puts a private link to the job's blind JD in a WhatsApp message, the candidate's job first", async () => {
  serveJobs();
  const post = vi.spyOn(api, "POST").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/jobs/{jobId}/shared-files"
      ? { url: "https://hyplug.example/v1/public/shared-files/tnt_1.secret", fileName: "Finance Manager (blind).pdf", expiresAt: "2026-12-16T08:00:00Z" }
      : { text: "Hi Siti, the role: ", missing: [], numbers: [{ label: "Phone", number: "+60123456789", chatNumber: "60123456789" }] },
  ))) as never);
  renderWithClient(<WhatsAppDialog subject={{ kind: "candidate", id: "cand_1", name: "Siti Aminah" }} onClose={vi.fn()} />);
  fireEvent.change(await screen.findByLabelText("Job"), { target: { value: "appl_1" } });
  await waitFor(() => { expect(screen.getByLabelText<HTMLTextAreaElement>("Message").value).toBe("Hi Siti, the role: "); });
  fireEvent.click(screen.getByRole("button", { name: /JD link/ }));
  const picker = await screen.findByRole("region", { name: "The job's JD" });
  expect(await within(picker).findByRole("radio", { name: "Finance Manager · Contoh Berhad" })).toHaveProperty("checked", true);
  fireEvent.click(await within(picker).findByRole("button", { name: /Finance Manager \(blind\)\.pdf/ }));
  await waitFor(() => { expect(screen.getByLabelText<HTMLTextAreaElement>("Message").value).toContain("Job description: https://hyplug.example/v1/public/shared-files/tnt_1.secret"); });
  expect(post).toHaveBeenCalledWith("/v1/jobs/{jobId}/shared-files", { params: { path: { jobId: "job_1" } }, body: { adId: "ad_job_1" } });
  expect(screen.getByRole("status").textContent).toMatch(/Finance Manager \(blind\)\.pdf put in: it opens until 16 Dec 2026/);
  expect(screen.queryByRole("region", { name: "The job's JD" })).toBeNull();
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

it("attaches another open job's blind JD to an Outlook draft", async () => {
  serveJobs();
  const fetched = serveFiles();
  const onAdd = vi.fn();
  renderWithClient(<DraftAttach onAdd={onAdd} />);
  fireEvent.click(screen.getByRole("button", { name: /Attach JD/ }));
  fireEvent.click(await screen.findByRole("radio", { name: "Accountant · Maju Foods" }));
  fireEvent.click(await screen.findByRole("button", { name: /Accountant \(blind\)\.pdf/ }));
  await waitFor(() => { expect(onAdd).toHaveBeenCalledTimes(1); });
  const file = onAdd.mock.calls[0]?.[0] as File;
  expect([file.name, file.type]).toEqual(["Accountant (blind).pdf", "application/pdf"]);
  expect(fetched.mock.calls[0]?.[0]).toBe("/v1/job-ads/ad_job_2/export?version=blind&format=pdf");
});
