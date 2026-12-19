import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../../api/client";
import { ok, renderWithClient } from "../../test-utils";
import { Attachments, type CvChoice } from "./Attachments";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const WORD = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const doc = (over: Partial<Schemas["Document"]>) => ({
  id: "doc_1", source: "formatted", fileName: "Siti (formatted).docx", contentType: WORD, sizeBytes: 40000,
  pdfStatus: null, createdAt: "2026-12-01T00:00:00Z", ...over,
});

function setup(docs: object[]) {
  vi.spyOn(api, "GET").mockImplementation((() => Promise.resolve(ok({ items: docs }))) as never);
  const post = vi.spyOn(api, "POST").mockImplementation((() => Promise.resolve(ok({}))) as never);
  const onCvs = vi.fn<(v: CvChoice[]) => void>();
  renderWithClient(<Attachments candidateId="cand_1" canSeeCvs cvs={[]} onCvs={onCvs} uploads={[]} onUploads={vi.fn()} />);
  return { post, onCvs };
}

describe("a CV's PDF in the email (1.227.1)", () => {
  it("offers the PDF of a formatted CV that was uploaded, as of one made here", async () => {
    const { onCvs } = setup([doc({ pdfStatus: "ready" })]);
    fireEvent.click(await screen.findByLabelText("as PDF"));
    expect(onCvs).toHaveBeenCalledWith([{ documentId: "doc_1", asPdf: true }]);
  });

  it("offers the PDF of the candidate's own Word CV too, but none of a PDF", async () => {
    setup([doc({ id: "doc_2", source: "original", fileName: "Siti CV.docx", pdfStatus: "ready" }),
      doc({ id: "doc_3", source: "original", fileName: "Siti CV.pdf", contentType: "application/pdf", pdfStatus: null })]);
    await screen.findByText(/Siti CV.pdf/);
    expect(screen.getAllByLabelText("as PDF")).toHaveLength(1);
  });

  it("asks once for the PDF of a Word CV uploaded before copies were made, and says it is being made", async () => {
    const { post } = setup([doc({ pdfStatus: null }), doc({ id: "doc_4", fileName: "Older.docx", pdfStatus: "queued" })]);
    await waitFor(() => { expect(post).toHaveBeenCalledWith("/v1/documents/{documentId}/pdf", { params: { path: { documentId: "doc_1" } } }); });
    expect(post.mock.calls.filter((call: unknown[]) => call[0] === "/v1/documents/{documentId}/pdf")).toHaveLength(1);
    expect(screen.getByText("PDF being made…")).toBeTruthy();
    expect(screen.queryByLabelText("as PDF")).toBeNull();
  });
});
