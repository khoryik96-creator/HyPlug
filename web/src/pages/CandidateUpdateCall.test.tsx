import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { A_SAVE_KEY, ok, renderWithClient, sentBody, testCandidate, testFieldSettings } from "../test-utils";
import { CandidateCall } from "./ReferenceCheck";

afterEach(() => { cleanup(); vi.restoreAllMocks(); window.location.hash = ""; });

it("writes a candidate's update call in its own sections, saved as a note alone by who may write notes but not change candidates", async () => {
  const candidate = testCandidate({ fullName: "Nurul Huda" });
  // The company has not changed the list: the built-in sections are asked. The notice period and salary are for who may
  // change the candidate (CandidateUpdateCallProfile.test.tsx).
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/settings/fields" ? testFieldSettings() : candidate))) as never);
  const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "note_1" }));
  renderWithClient(<CandidateCall candidateId={candidate.id} type="update" permissions={["notes:create"]} />);
  expect((await screen.findByRole("heading", { level: 2 })).textContent).toBe("Update call: Nurul Huda");
  expect(screen.queryByLabelText(/salary/i)).toBeNull();
  expect(screen.queryByRole("radiogroup", { name: "Notice period" })).toBeNull();
  fireEvent.change(screen.getByLabelText("Interviews and offers elsewhere"), { target: { value: "Final round at a bank on Friday" } });
  fireEvent.change(screen.getByLabelText("Next steps"), { target: { value: "Call back on Monday" } });
  fireEvent.click(screen.getByRole("button", { name: "Save the update call" }));
  await waitFor(() => { expect(post).toHaveBeenCalled(); });
  expect(sentBody(post)).toEqual({ saveKey: A_SAVE_KEY,
    subjectType: "candidate", subjectId: candidate.id, kind: "update_call", sensitive: false,
    body: "Interviews and offers elsewhere: Final round at a bank on Friday\nNext steps: Call back on Monday",
  });
  await waitFor(() => { expect(window.location.hash, "back to the candidate's profile").toBe(`#/candidates/${candidate.id}`); });
});

it("shows the CV beside an update call, as on the screening call (a reference check has none)", async () => {
  const candidate = testCandidate({ fullName: "Nurul Huda" });
  const cv = { id: "doc_1", candidateId: candidate.id, source: "original", fileName: "Nurul Huda CV.docx", contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    sizeBytes: 10, sha256: "0".repeat(64), status: "extracted", pageCount: 1, extractor: "x", errorMessage: null, extractionWarnings: [], parseStatus: null,
    parseError: null, extractedText: "Nurul Huda — Senior Accountant at Contoh Berhad", parsedProfile: null, pdfStatus: null, createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z" };
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/settings/fields" ? testFieldSettings()
      : path === "/v1/candidates/{candidateId}/documents" ? { items: [cv] }
      : path === "/v1/documents/{documentId}" ? cv
      : candidate,
  ))) as never);
  renderWithClient(<CandidateCall candidateId={candidate.id} type="update" permissions={["notes:create", "documents:read"]} />);
  expect(await screen.findByText("Nurul Huda — Senior Accountant at Contoh Berhad")).toBeTruthy();
  expect(document.querySelector(".screening .screening-cv + .screening-side form")).not.toBeNull(); // the CV on the left, the call beside it
  cleanup();

  renderWithClient(<CandidateCall candidateId={candidate.id} type="reference" permissions={["notes:create", "documents:read"]} />);
  await screen.findByRole("heading", { level: 2, name: "Reference check: Nurul Huda" });
  expect(document.querySelector(".screening-cv")).toBeNull();
});

it("writes an internal interview in its own sections, beside the CV, saved on the candidate", async () => {
  const candidate = testCandidate({ fullName: "Nurul Huda" });
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/settings/fields" ? testFieldSettings()
    : path === "/v1/candidates/{candidateId}/documents" ? { items: [] } : candidate))) as never);
  const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "note_1" }));
  renderWithClient(<CandidateCall candidateId={candidate.id} type="interview" permissions={["notes:create", "documents:read"]} />);
  expect((await screen.findByRole("heading", { level: 2 })).textContent).toBe("Internal interview: Nurul Huda");
  expect(document.querySelector(".screening .screening-side form"), "the CV beside it, as on an update call").not.toBeNull();
  expect(screen.queryByLabelText(/salary/i), "salary stays on the screening call").toBeNull();
  fireEvent.change(screen.getByLabelText("Fit for the role and culture"), { target: { value: "Strong fit for a regional role" } });
  fireEvent.click(screen.getByRole("button", { name: "Save the internal interview" }));
  await waitFor(() => { expect(post).toHaveBeenCalled(); });
  expect(sentBody(post)).toEqual({ saveKey: A_SAVE_KEY,
    subjectType: "candidate", subjectId: candidate.id, kind: "internal_interview", sensitive: false,
    body: "Fit for the role and culture: Strong fit for a regional role",
  });
});
