// Renaming a formatted CV in its editor's bar: the field opens on the name
// without its .docx, Enter saves it, Escape keeps the name it had (and leaves
// the editor open), and the server's refusal says why.
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import { failure, ok, renderWithClient } from "../../test-utils";
import { CvName } from "./CvName";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function show(onRenamed = vi.fn(), onEscape = vi.fn()) {
  renderWithClient(
    <div onKeyDown={(e) => { if (e.key === "Escape") onEscape(); }}>
      <CvName documentId="doc_1" candidateId="cand_1" name="Hyppies CV - Siti Aisyah.docx" blind={false} onRenamed={onRenamed} />
    </div>,
  );
  return { onRenamed, onEscape };
}

describe("renaming a formatted CV", () => {
  it("saves the name typed, kept a Word file by the server", async () => {
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok({ fileName: "Siti for ACME.docx" }));
    const { onRenamed } = show();
    fireEvent.click(screen.getByRole("button", { name: "Rename the CV" }));
    const field = screen.getByRole<HTMLInputElement>("textbox", { name: "The CV's name" });
    expect(field.value).toBe("Hyppies CV - Siti Aisyah"); // its .docx shown beside it, not to retype
    fireEvent.change(field, { target: { value: "Siti for ACME" } });
    fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(() => { expect(onRenamed).toHaveBeenCalledWith("Siti for ACME.docx"); });
    expect(put).toHaveBeenCalledWith("/v1/formatted-cvs/{documentId}/name", { params: { path: { documentId: "doc_1" } }, body: { fileName: "Siti for ACME" } });
    expect(screen.queryByRole("textbox", { name: "The CV's name" })).toBeNull();
  });

  it("keeps the name it had on Escape, without closing the editor around it", () => {
    const put = vi.spyOn(api, "PUT");
    const { onEscape } = show();
    fireEvent.click(screen.getByRole("button", { name: "Rename the CV" }));
    fireEvent.keyDown(screen.getByRole("textbox", { name: "The CV's name" }), { key: "Escape" });
    expect(screen.getByText("Hyppies CV - Siti Aisyah.docx")).toBeTruthy();
    expect(onEscape).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
  });

  it("says why a blind CV's name was refused, and keeps the field open to fix it", async () => {
    vi.spyOn(api, "PUT").mockResolvedValue(failure("CV_NOT_BLIND", "A blind CV's name may not show the candidate's name.", undefined, 422));
    show();
    fireEvent.click(screen.getByRole("button", { name: "Rename the CV" }));
    fireEvent.change(screen.getByRole("textbox", { name: "The CV's name" }), { target: { value: "Siti Aisyah" } });
    fireEvent.click(screen.getByRole("button", { name: "Save the name" }));
    expect(await screen.findByText(/may not show the candidate's name/)).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "The CV's name" })).toBeTruthy();
  });
});
