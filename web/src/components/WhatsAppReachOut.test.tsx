import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";

import { api, type Application, type Permission } from "../api/client";
import { CandidateDetail } from "../pages/CandidateDetail";
import { ok, renderWithClient, testCandidate, testMe } from "../test-utils";
import { CandidateApplications } from "./CandidateApplications";
import { WhatsAppDialog } from "./WhatsApp";
import { allowDialogs } from "./whatsAppTestApi";

// WhatsApp from a job on a candidate's Jobs tab (1.306.0): a first message about that job that does not say whose it is.
beforeAll(allowDialogs);
afterEach(() => { cleanup(); vi.restoreAllMocks(); window.location.hash = ""; sessionStorage.clear(); });

const MAY: Permission[] = ["pipeline:read", "pipeline:update", "emails:send", "notes:create"];
const on = (id: string, jobId: string, jobTitle: string, companyName: string) => ({
  id, jobId, jobTitle, companyName, candidateId: "cand_1", candidateName: "Dana Lim", stage: "screening", stageChangedAt: "2026-12-01T00:00:00Z",
}) as Application;
const applications = [on("appl_1", "job_1", "Finance Manager", "Contoh Berhad"), on("appl_2", "job_2", "Accountant", "Maju Foods Bhd")];
const ads: Record<string, unknown[]> = {
  job_1: [
    { id: "ad_named", title: "Finance Manager, Contoh Berhad", blindTitle: "Finance Manager", publishBlind: false, status: "published" },
    { id: "ad_blind", title: "Finance Manager, Contoh Berhad", blindTitle: "Finance Manager", publishBlind: true, status: "published" },
  ],
  job_2: [{ id: "ad_other", title: "Accountant at Maju Foods", blindTitle: "Accountant", publishBlind: false, status: "published" }],
};

const list = <CandidateApplications candidateId="cand_1" hasNumber canUpdate permissions={MAY} />;
/** The Jobs tab of Dana, on both jobs (or `tab`, the page of `dana`); `drafts` are the drafts asked for. */
function jobsTab(tab = list, dana = testCandidate()) {
  vi.spyOn(api, "GET").mockImplementation(((path: string, init?: { params?: { path?: { jobId?: string } } }) => {
    const job = init?.params?.path?.jobId ?? "";
    return Promise.resolve(ok(
      path === "/v1/me" ? { ...testMe(MAY), tenant: { careersSlug: "bintang" } }
        : path === "/v1/candidates/{candidateId}" ? dana : path === "/v1/candidates/{candidateId}/applications" ? { items: applications }
          : path === "/v1/whatsapp-templates" ? { items: [{ id: "wtpl_1", version: 1, name: "Introduce a role", body: "", createdAt: "", updatedAt: "" }], placeholders: [], fields: [] }
            : path === "/v1/jobs/{jobId}" ? { id: job, title: applications.find((a) => a.jobId === job)?.jobTitle, companyName: "" }
              : path === "/v1/jobs/{jobId}/jd-files" ? { items: [{ id: "jdf_1", fileName: "Contoh Berhad JD.pdf", contentType: "application/pdf", status: "read" }] }
                : path === "/v1/jobs/{jobId}/ads" ? { items: ads[job] } : { items: [] },
    ));
  }) as never);
  const drafts: Record<string, unknown>[] = [];
  const post = vi.spyOn(api, "POST").mockImplementation(((path: string, { body }: { body: Record<string, unknown> }) => {
    if (path === "/v1/notes") return Promise.resolve(ok({ id: "note_1" }));
    const asked = { ...body };
    delete asked.timeZone;
    drafts.push(asked);
    return Promise.resolve(ok({
      text: `${asked.templateId ? "Template" : "First message"} about ${String(asked.applicationId)}`, missing: [], fields: [],
      numbers: [{ label: "Phone", number: "+60123456789", chatNumber: "60123456789" }],
    }));
  }) as never);
  const { rerender } = renderWithClient(<>{tab}</>);
  return { post, drafts, alsoOpen: (other: ReactElement) => { rerender(<>{tab}{other}</>); } };
}
/** Presses WhatsApp on a job's row: the window it opens, once its message is there. */
async function reachOutAbout(job: string) {
  const row = (await screen.findByRole("link", { name: job })).closest(".app-card") as HTMLElement;
  fireEvent.click(within(row).getByRole("button", { name: "WhatsApp about this job" }));
  const box = await screen.findByLabelText<HTMLTextAreaElement>("Message");
  await waitFor(() => { expect(box.value).toContain("First message"); });
  return { box, says: async (text: string) => { await waitFor(() => { expect(box.value).toBe(text); }); } };
}

it("drafts a first message about the row's job without its client, and keeps what was sent as a note", async () => {
  const { post, drafts } = jobsTab();
  const opened = vi.spyOn(window, "open").mockReturnValue(null);
  const { box, says } = await reachOutAbout("Accountant");
  await says("First message about appl_2");
  expect(drafts).toEqual([{ candidateId: "cand_1", applicationId: "appl_2", reachOut: true }]);
  const [template, job] = [screen.getByLabelText<HTMLSelectElement>("Template"), screen.getByLabelText<HTMLSelectElement>("Job")];
  expect([...template.options].map((o) => o.text)).toEqual(["First message about the job", "Introduce a role"]);
  expect([...job.options].map((o) => o.text), "it is about a job").toEqual(["Finance Manager · Contoh Berhad", "Accountant · Maju Foods Bhd"]);
  expect(job.value).toBe("appl_2");

  // A template of one's own, and another of their jobs: without the client too.
  fireEvent.change(template, { target: { value: "wtpl_1" } });
  await says("Template about appl_2");
  fireEvent.change(job, { target: { value: "appl_1" } });
  await says("Template about appl_1");
  expect(drafts.slice(1)).toEqual([
    { candidateId: "cand_1", applicationId: "appl_2", templateId: "wtpl_1", reachOut: true },
    { candidateId: "cand_1", applicationId: "appl_1", templateId: "wtpl_1", reachOut: true },
  ]);

  fireEvent.change(box, { target: { value: "Hi Dana, a quick call?" } });
  fireEvent.click(screen.getByRole("button", { name: "Open in WhatsApp" }));
  expect(opened).toHaveBeenCalledWith("https://wa.me/60123456789?text=Hi%20Dana%2C%20a%20quick%20call%3F", "_blank", "noopener,noreferrer");
  await waitFor(() => { expect(screen.queryByRole("dialog")).toBeNull(); });
  expect((post.mock.calls as unknown[][]).at(-1)).toEqual(["/v1/notes", { body: { subjectType: "candidate", subjectId: "cand_1", kind: "whatsapp", body: "WhatsApp to +60123456789:\nHi Dana, a quick call?" } }]);
});

it("offers as a link only what does not name the client: the ad published blind", async () => {
  jobsTab();
  const { box } = await reachOutAbout("Finance Manager");
  fireEvent.click(screen.getByRole("button", { name: /JD link/ }));
  const picker = await screen.findByRole("region", { name: "The job's JD" });
  const blind = await within(picker).findByRole("button", { name: "Finance Manager (blind)" });
  expect([...picker.querySelectorAll(".job-file-files button")], "neither the original JD nor the ad that names them").toEqual([blind]);
  expect(within(picker).queryByText(/Original JD/)).toBeNull();
  expect(within(picker).getByText(/^The blind ad on your careers page/)).toBeTruthy();
  fireEvent.click(blind);
  await waitFor(() => { expect(box.value).toContain(`Finance Manager: ${window.location.origin}/careers/bintang/ad_blind`); });
  expect(box.value).not.toContain("Contoh");
});

it("keeps a first message apart from an ordinary one for the same job, which may name the client", async () => {
  const { drafts, alsoOpen } = jobsTab();
  await reachOutAbout("Finance Manager");
  alsoOpen(<WhatsAppDialog subject={{ kind: "candidate", id: "cand_1", name: "Dana Lim" }} applicationId="appl_1" onClose={() => { /* stays open */ }} />);
  await waitFor(() => { expect(drafts).toHaveLength(2); });
  expect(drafts.map((d) => d.reachOut)).toEqual([true, undefined]);
});

it("needs a number saved for them on their page, be it their second one", async () => {
  window.location.hash = "#/candidates/cand_1?tab=jobs";
  for (const [altPhone, greyed] of [["+60 12-345 6789", false], [null, true]] as const) {
    jobsTab(<CandidateDetail id="cand_1" permissions={MAY} />, testCandidate({ id: "cand_1", phone: null, altPhone }));
    const [button] = await screen.findAllByRole<HTMLButtonElement>("button", { name: "WhatsApp about this job" });
    expect(button?.disabled, String(altPhone)).toBe(greyed);
    cleanup();
  }
});

it("says what to do when no ad of the job is published blind", async () => {
  jobsTab();
  await reachOutAbout("Accountant");
  fireEvent.click(screen.getByRole("button", { name: /JD link/ }));
  const picker = await screen.findByRole("region", { name: "The job's JD" });
  expect(await within(picker).findByText(/No blind ad on the careers page now: publish one blind/)).toBeTruthy();
  expect(picker.querySelectorAll(".job-file-files button")).toHaveLength(0);
});
