import { cleanup, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Document } from "../../api/client";
import { failure, ok, renderWithClient } from "../../test-utils";
import type { AttachedProfile } from "../clientEmail/AttachedProfiles";
import { Attachments } from "../clientEmail/Attachments";
import { clientCv, cvList } from "./testCvs";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const profile = (n: number, who: string): AttachedProfile => ({
  who, asPdf: false, doc: { id: `doc_${String(n)}`, candidateId: `cand_${String(n)}`, fileName: `${who}.docx`, contentType: "application/pdf", sizeBytes: 1000 } as Document,
});

/** An email to the client with their CVs on it; what the server says each candidate's show. */
function email(others: AttachedProfile[], cvs: { documentId: string }[] = [], refused = false) {
  const get = vi.spyOn(api, "GET").mockImplementation(((path: string, init: { params: { path: { candidateId: string } } }) => Promise.resolve(
    path !== "/v1/candidates/{candidateId}/client-cvs" ? ok({ items: [] })
      : refused ? failure("FORBIDDEN", "Not yours.", undefined, 403)
        : ok(cvList(init.params.path.candidateId === "cand_1"
          ? [clientCv("doc_1", { fileName: "Dana Lim CV.pdf", shows: { name: true, email: true, phone: true } }), clientCv("doc_9", { shows: { name: true } })]
          : [clientCv("doc_2", { shows: { name: true, salary: true } })])))) as never);
  renderWithClient(<Attachments candidateId="cand_1" canSeeCvs={cvs.length > 0} others={others} cvs={cvs} onCvs={vi.fn()} uploads={[]} onUploads={vi.fn()} />);
  return get;
}

describe("a CV with contact details on an email to a client (1.254.14)", () => {
  it("says so of the candidate's own CV chosen, before it goes", async () => {
    email([], [{ documentId: "doc_1" }]);
    expect(await screen.findByText("Dana Lim CV.pdf shows their email and phone: the client could contact them directly.")).toBeTruthy();
  });

  it("says it of each candidate's in an email about several, and nothing of a CV that shows none", async () => {
    const get = email([profile(1, "Dana Lim"), profile(2, "Arif Rahman")]);
    expect(await screen.findByText("Dana Lim's CV shows their email and phone: the client could contact them directly.")).toBeTruthy();
    await waitFor(() => { expect(get).toHaveBeenCalledTimes(2); });
    expect(screen.queryByText(/Arif Rahman's CV/)).toBeNull();
  });

  it("says nothing to someone who may not see what CVs show, and nothing of another CV", async () => {
    const get = email([profile(1, "Dana Lim")], [], true);
    await waitFor(() => { expect(get).toHaveBeenCalled(); });
    cleanup();
    email([], [{ documentId: "doc_9" }]);
    await waitFor(() => { expect(get).toHaveBeenCalled(); });
    expect(screen.queryByRole("status")).toBeNull();
  });
});
